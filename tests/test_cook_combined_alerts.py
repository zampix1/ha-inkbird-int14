"""Registry -> Cook Manager -> history, fake HA notification services and Store.

All values and timestamps below are synthetic. No thermometer driver is loaded.
"""

import asyncio
from collections import Counter
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from test_cook_backend import MemoryStore, boundary

CHAMBER = {"mode": "target", "target": 110, "tolerance": 5, "source": "ambient", "low": 105, "high": 115, "delay": 0.5, "margin": 1}
BASE = 1000


class CookHA:
    def __init__(self, model, loop):
        self.loop = loop
        self.now = BASE
        food = ("internal",) if model == "INT-14-BW" else ("food_1", "food_2", "food_3", "food_4")
        self.selected = "temperature" if model == "INT-14-BW" else "food_3"
        registry, states, self.points = {}, {}, {}
        for ch in ("1", "2"):
            for native in (*food, "ambient"):
                point = "temperature" if native == "internal" else native
                entity = f"sensor.fixture_{ch}_{point}"
                registry[entity] = SimpleNamespace(
                    platform="inkbird_int14",
                    device_id="station",
                    disabled_by=None,
                    entity_id=entity,
                    unique_id=f"fixture_probe_{ch}_{native}_temp",
                )
                self.points[ch, point] = entity
                states[entity] = ("110" if point == "ambient" else "30", {"temperature_update_epoch": BASE})
        control = "number.fixture_native_target"
        registry[control] = SimpleNamespace(
            platform="inkbird_int14",
            device_id="station",
            disabled_by=None,
            entity_id=control,
            unique_id="fixture_probe_1_target_high_command",
        )
        states[control] = ("87", {})
        states["input_text.bbq_notify_service"] = ("mobile_app_fixture", {})
        device = SimpleNamespace(model=model, name="Synthetic station", name_by_user=None)
        self.hass, self.ns = boundary(states, registry, {"station": device})
        self.ns["time"] = SimpleNamespace(time=lambda: self.now)
        self.hass.states.async_set = Mock()
        self.sid = None
        self.boot()

    def run(self, awaitable):
        async def drained():
            result = await awaitable
            # Keep the real notification pump: assert service payloads after its fake sends finish.
            await asyncio.gather(*self.manager.delivery_tasks.values())
            return result

        return self.loop.run(drained())

    def boot(self):
        self.manager = self.ns["Manager"](self.hass)
        self.run(self.manager.initialize())

    def command(self, action, **payload):
        return self.run(self.manager.command(action, payload))

    def start(self, ch="1", *, chamber=True, name="Medium Steak"):
        settings = {"armed": True, "food_sensor": self.selected, "target": 54, "early_delta_c": 6, "name": name}
        if chamber:
            settings["chamber_band"] = deepcopy(CHAMBER)
        snap = self.command("start_dish", device_id="station", channel=ch, cook_name="Fixture cook", settings=settings)
        self.sid = snap["devices"][0]["session"]
        return snap

    def frame(self, t, core, chamber, *, ch="1", core_epoch=None, chamber_epoch=None):
        self.now = BASE + t
        for (channel, point), entity in self.points.items():
            if channel != ch:
                continue
            if point == self.selected:
                value, epoch = core, core_epoch
            elif point == "ambient":
                value, epoch = chamber, chamber_epoch
            else:
                # The default and other tips disagree with the chosen tip on a multipoint probe.
                value, epoch = 90, None
            state = self.hass.states.get(entity)
            state.state = str(value)
            state.attributes["temperature_update_epoch"] = self.now if epoch is None else epoch
        self.run(self.manager.tick())
        events = self.command("history", session_id=self.sid, mode="events")["events"]
        return [e["notice"] for e in events if e["kind"] == "alert" and e["at"] == self.now]

    def assert_no_hardware_writes(self):
        assert self.hass.states.get("number.fixture_native_target").state == "87"
        assert {c.args[0] for c in self.hass.states.async_set.call_args_list} <= {"sensor.inkbird_cook_control"}
        assert {c.args[:2] for c in self.hass.services.async_call.call_args_list} <= {
            ("persistent_notification", "create"),
            ("notify", "mobile_app_fixture"),
        }


@pytest.fixture
def station(monkeypatch, request):
    monkeypatch.setattr(MemoryStore, "files", {})
    with asyncio.Runner() as loop:
        ha = CookHA(getattr(request, "param", "INT-14S-BW"), loop)
        yield ha
        ha.run(ha.manager.shutdown())
        ha.assert_no_hardware_writes()


def kinds(notices):
    return Counter(n["kind"] for n in notices)


def test_one_dish_simultaneous_crossings_reach_history_and_distinct_ha_outputs(station):
    ha = station
    snap = ha.start()
    assert snap["capabilities"]["grouped_probe_sensors"] is True
    device = snap["devices"][0]
    layout = next(p for p in device["layout"] if p["id"] == "1")
    assert sorted((p["id"], p["group"], p["entity"]) for p in layout["temperature_sensors"]) == sorted(
        (point, "ambient" if point == "ambient" else "food", entity) for (ch, point), entity in ha.points.items() if ch == "1"
    )
    channel = device["channels"]["1"]
    assert (channel["food_sensor"], channel["target"], channel["early_delta_c"], channel["chamber_band"]) == ("food_3", 54, 6, CHAMBER)
    assert channel["armed"] and not device["channels"]["2"]["armed"]
    assert not ha.frame(1, 47.9, 115)
    assert not ha.frame(10, 47.9, 116)
    assert not ha.frame(39, 47.9, 116)
    first = ha.frame(40, 48, 116)
    assert kinds(first) == {"early": 1, "chamber_high": 1}
    assert not ha.frame(41, 49, 110)  # Return to the band and clear the chamber latch only.
    assert not ha.frame(50, 54, 104)
    assert not ha.frame(79, 54, 104)
    final = ha.frame(80, 54, 104)
    assert kinds(final) == {"target": 1, "chamber_low": 1}
    assert not ha.frame(81, 55, 104)

    expected = {"early": (48, 54), "target": (54, 54), "chamber_high": (116, 115), "chamber_low": (104, 105)}
    for n in first + final:
        assert (n["session"], n["device_id"], n["channel"]) == (ha.sid, "station", "1")
        assert (n["temperature"], n["target"]) == expected[n["kind"]]
        if n["kind"].startswith("chamber_"):
            assert n["sensor"] == "ambient" and n["chamber_band"] == CHAMBER
        else:
            assert n["food_sensor"] == "food_3"

    calls = ha.hass.services.async_call.await_args_list
    mobile = [c.args[2] for c in calls if c.args[:2] == ("notify", "mobile_app_fixture")]
    persistent = [c.args[2] for c in calls if c.args[:2] == ("persistent_notification", "create")]
    tags = {p["data"]["tag"] for p in mobile}
    assert len(mobile) == len(persistent) == len(tags) == 4
    assert tags == {p["notification_id"] for p in persistent}
    for kind, (value, _) in expected.items():
        (payload,) = [p for p in mobile if f"_{kind}_" in p["data"]["tag"]]
        assert str(value) in payload["message"]
        assert ("chamber" in payload["message"].lower()) == kind.startswith("chamber_")
        assert bool(payload["data"]["actions"]) == (kind == "target")


@pytest.mark.parametrize("station", ["INT-14-BW"], indirect=True)
@pytest.mark.parametrize("stale", ["food", "ambient"])
def test_stale_group_does_not_mask_fresh_group_or_borrow_its_epoch(station, stale):
    ha = station
    ha.start()
    times = {"core_epoch": BASE - 300} if stale == "food" else {"chamber_epoch": BASE - 300}
    first = ha.frame(1, 48, 116, **times)
    assert kinds(first) == ({} if stale == "food" else {"early": 1})
    assert not ha.frame(2, 54, 116, **times)
    elapsed = ha.frame(32, 54, 116, **times)
    assert kinds(elapsed) == ({"chamber_high": 1} if stale == "food" else {"target": 1})
    c = ha.command("snapshot")["devices"][0]["channels"]["1"]
    assert c["sensor_readings"] == {
        "temperature": {"value": 54, "epoch": times.get("core_epoch", ha.now)},
        "ambient": {"value": 116, "epoch": times.get("chamber_epoch", ha.now)},
    }
    mobile = [c.args[2] for c in ha.hass.services.async_call.await_args_list if c.args[:2] == ("notify", "mobile_app_fixture")]
    expected = ["chamber_high"] if stale == "food" else ["early", "target"]
    assert len(mobile) == len(expected)
    for payload, kind in zip(mobile, expected, strict=True):
        assert f"_{kind}_" in payload["data"]["tag"]


def test_store_restart_preserves_both_latches_and_finishing_one_probe_preserves_other_and_presets(station):
    ha = station
    for target in (61, 67):
        ha.command("preset_save", name="Medium Steak", target=target)
    presets = deepcopy(ha.command("snapshot")["presets"])
    personal = [p for p in presets if p["name"] == "Medium Steak" and not p["builtin"]]
    assert sorted(p["target"] for p in personal) == [61, 67] and len({p["id"] for p in personal}) == 2
    ha.start()
    sid = ha.sid
    ha.start("2", chamber=False)
    assert ha.sid == sid
    assert not ha.frame(1, 47, 116)
    assert kinds(ha.frame(31, 48, 116)) == {"early": 1, "chamber_high": 1}
    sends = ha.hass.services.async_call.await_count
    ha.run(ha.manager.shutdown())
    ha.boot()  # New Manager and Engine; only MemoryStore and fake HA entity states survive.
    device = ha.command("snapshot")["devices"][0]
    assert device["session"] == sid
    assert device["channels"]["1"]["chamber_band"] == CHAMBER
    assert device["channels"]["1"]["food_sensor"] == "food_3"
    assert device["channels"]["2"]["armed"] and not device["channels"]["2"].get("chamber_band")
    assert not ha.frame(32, 48, 116)
    assert not ha.frame(62, 49, 116)
    assert ha.hass.services.async_call.await_count == sends
    closed = ha.command("finish_dish", device_id="station", channel="1")["devices"][0]
    assert closed["session"] == sid and not closed["channels"]["1"]["armed"] and closed["channels"]["2"]["armed"]
    assert not ha.frame(63, 54, 104)
    second = ha.frame(64, 48, 116, ch="2")
    assert [(n["channel"], n["kind"]) for n in second] == [("2", "early")]
    assert not ha.frame(65, 54, 116, ch="2")
    second = ha.frame(95, 54, 116, ch="2")
    assert [(n["channel"], n["kind"]) for n in second] == [("2", "target")]
    archived = ha.command("history", session_id=sid, mode="events")["summary"]["dishes"]
    assert len(archived) == 1
    assert (archived[0]["channel"], archived[0]["food_sensor"], archived[0]["chamber_band"]) == ("1", "food_3", CHAMBER)
    assert ha.command("snapshot")["presets"] == presets
