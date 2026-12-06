"""HA-only per-dish early alerts, including durable latches and delayed delivery."""

import asyncio
import json
from copy import deepcopy
from types import SimpleNamespace

import pytest
from test_cook_backend import MemoryStore, boundary
from test_cook_sessions import Engine, device


def new_engine():
    e = Engine()
    e.discover([device("station", "int14_bw"), device("handheld")])
    return e


def start(e, delta, key="station", channel="1", **overrides):
    settings = {"target": 80, "early_delta_c": delta, "armed": True, **overrides}
    e.configure(key, channel, settings, 1000, "Sunday BBQ", new_dish=True)


def observe(e, now, value, stamp=None, key="station", channel="1", **extra):
    row = {"temperature": value, "epoch": now if stamp is None else stamp, **extra}
    return e.tick({key: {channel: row}}, now)[0]


@pytest.mark.parametrize("delta", [0, 0.1, 1, 2.5, 10, 15, 20, 30, 39.9, 40])
def test_boundary_once_per_dish_on_every_food_probe(delta):
    e = new_engine()
    for key, d in e.data["devices"].items():
        for channel in d["channels"]:
            start(e, delta, key, channel)

    def frame(t, val):
        readings = {k: {n: {"epoch": t, "temperature": val, "ambient": 210} for n in d["channels"]} for k, d in e.data["devices"].items()}
        return e.tick(readings, t)[0]

    assert not frame(1001, 80 - delta - 0.1)
    alerts = frame(1002, 80 - delta)
    assert {(n["kind"], n["device_id"], n["channel"], n["early_delta_c"]) for n in alerts} == (
        {("early", key, c, delta) for key, d in e.data["devices"].items() for c in d["channels"]} if delta else set()
    )
    assert not frame(1003, 35)
    assert not frame(1004, 79)
    assert not frame(1005, 80)
    assert [n["kind"] for n in frame(1035, 81)] == ["target"] * 7
    assert not frame(1036, 79)


@pytest.mark.parametrize(
    "invalid", [False, True, None, "20", "2.5", -10, -0.0000001, 40.0000001, 50, float("nan"), float("inf"), -float("inf"), [], {}]
)
def test_invalid_values_do_not_partially_start_or_edit(invalid):
    e = new_engine()
    before = deepcopy(e.data)
    with pytest.raises(ValueError, match="Early alert"):
        start(e, invalid)
    assert e.data == before and not e.histories
    start(e, 20)
    before = deepcopy(e.data)
    with pytest.raises(ValueError, match="Early alert"):
        e.configure("station", "1", {"early_delta_c": invalid, "name": "wrong"}, 1001)
    assert e.data == before


@pytest.mark.parametrize(("target", "delta", "threshold"), [(54, 6, 48), (54, 5, 49), (57, 2, 55), (57.1, 0.3, 56.8)])
def test_custom_early_boundary_and_separate_final_target(target, delta, threshold):
    e = new_engine()
    start(e, delta, target=target)
    assert not observe(e, 1001, threshold - 0.000001)
    (notice,) = observe(e, 1002, threshold)
    assert (notice["kind"], notice["temperature"], notice["early_delta_c"]) == ("early", threshold, delta)
    eid = e.enqueue(notice, {"mobile": {"state": "queued"}}, 1002)
    assert e.early_deliverable(e.data["outbox"][eid], {"station": {"1": {"epoch": 1002, "temperature": threshold}}}, 1002)
    assert not observe(e, 1003, threshold)
    assert not observe(e, 1004, target - 0.1)
    assert not observe(e, 1005, target)
    (final,) = observe(e, 1035, target)
    assert (final["kind"], final["temperature"]) == ("target", target)
    assert not observe(e, 1036, target)


def test_fahrenheit_delta_is_canonical_and_round_trips_without_rearming():
    e = new_engine()
    start(e, 0, target=57)
    e.configure("station", "1", {"early_delta_c": 2.5 * 5 / 9}, 1001)
    canonical = 1.388889
    c = e.data["devices"]["station"]["channels"]["1"]
    assert c["early_delta_c"] == canonical
    assert round(canonical * 9 / 5, 1) == 2.5
    assert not observe(e, 1002, 55.611110)
    (notice,) = observe(e, 1003, 55.611111)
    assert notice["kind"] == "early" and notice["early_delta_c"] == canonical
    restored = Engine(json.loads(json.dumps(e.data)))
    restored.histories = json.loads(json.dumps(e.histories))
    snap = restored.snapshot({}, 1004)
    station = next(d for d in snap["devices"] if d["id"] == "station")
    assert station["channels"]["1"]["early_delta_c"] == canonical
    restored.configure("station", "1", {"early_delta_c": canonical}, 1005)
    assert not observe(restored, 1006, 56)


def test_only_shipped_steak_descriptor_changes_when_loading_an_existing_library():
    e = new_engine()
    e.initialize_presets()
    steak = next(p for p in e.data["presets"] if p["id"] == "food-steak")
    assert steak["builtin"] and (steak["target"], steak["early_delta_c"]) == (54, 5)
    steak.update(target=57)
    del steak["early_delta_c"]  # Previously shipped descriptor.
    e.change_preset("preset_duplicate", {"id": "food-steak", "name": "Medium Steak"})
    e.change_preset("preset_save", {"name": "Medium Steak", "target": 63})
    start(e, 2, name="Medium Steak", target=57)
    e.finish("station", 1100)
    e.configure("station", "1", {"name": "Medium Steak", "target": 57, "early_delta_c": 2, "armed": True}, 2000, new_dish=True)
    (notice,) = observe(e, 2001, 55)
    e.enqueue(notice, {"mobile": {"state": "queued"}}, 2001)
    before = deepcopy(e.data)
    restored = Engine(e.data)
    restored.histories = deepcopy(e.histories)
    restored.initialize_presets()
    expected = deepcopy(before)
    next(p for p in expected["presets"] if p["id"] == "food-steak").update(target=54, early_delta_c=5)
    assert e.data == before and restored.data == expected
    assert restored.histories == e.histories and not observe(restored, 2002, 55)


@pytest.mark.parametrize("first, expected", [(55, []), (60, ["early"]), (79.9, ["early"]), (80, []), (95, [])])
def test_first_fresh_sample_after_outage(first, expected):
    e = new_engine()
    start(e, 20)
    assert not observe(e, 1001, 78, stamp=999)  # Previous dish: recent, but predates this configuration.
    assert not observe(e, 1001, None, ambient=75)
    assert not observe(e, 5000, 77, stamp=1100)
    assert not observe(e, 5000, 78, stamp=5100)
    assert [n["kind"] for n in observe(e, 5001, first)] == expected
    if first >= 80:
        assert not observe(e, 5002, 75)  # No late prealert on the way down, even before target debounce.
        assert not observe(e, 5003, 81)
        assert [n["kind"] for n in observe(e, 5033, 81)] == ["target"]


def test_restart_edit_rearm_finish_and_presets_are_independent():
    e = new_engine()
    e.initialize_presets()
    e.change_preset("preset_save", {"name": "Tomahawk", "target": 47})
    presets = deepcopy(e.data["presets"])
    start(e, 10)
    start(e, 30, "station", "2")
    assert [n["kind"] for n in observe(e, 1002, 70)] == ["early"]
    e.configure("station", "1", {"name": "Renamed"}, 1003)
    resumed = Engine(e.data)
    resumed.histories = deepcopy(e.histories)
    assert not observe(resumed, 1004, 72)
    resumed.configure("station", "1", {"armed": False}, 1005)
    assert not observe(resumed, 1006, 77)
    resumed.configure("station", "1", {"armed": True}, 1007)
    assert not observe(resumed, 1008, 77)
    c = resumed.data["devices"]["station"]["channels"]["1"]
    gen = c["generation"]
    resumed.configure("station", "1", {"early_delta_c": 20}, 1009)
    assert c["generation"] == gen
    assert not observe(resumed, 1010, 75, stamp=1008)
    assert [n["kind"] for n in observe(resumed, 1011, 65)] == ["early"]
    resumed.configure("station", "1", {"target": 90}, 1012)
    assert [n["kind"] for n in observe(resumed, 1013, 74)] == ["early"]
    resumed.close_dish("station", "1", 1015)
    c = resumed.data["devices"]["station"]["channels"]["1"]
    assert c["early_delta_c"] == 0 and "early_state" not in c
    assert [n["kind"] for n in observe(resumed, 1016, 55, channel="2")] == ["early"]
    resumed.finish("station", 1017)
    assert not observe(resumed, 1018, 70)
    assert resumed.data["presets"] == presets
    assert [dish["early_delta_c"] for row in resumed.data["index"].values() for dish in row["dishes"]] == [20, 30]


def test_band_legacy_and_delta_edit_do_not_rearm_final_alert_or_rest():
    e = new_engine()
    legacy = deepcopy(e.data)
    for d in legacy["devices"].values():
        for c in d["channels"].values():
            del c["early_delta_c"]
    e = Engine(legacy)
    assert all(c["early_delta_c"] == 0 for d in e.snapshot({}, 1000)["devices"] for c in d["channels"].values())
    station = device("station", "int14_bw")
    station["layout"][0]["ambient_entity"] = "sensor.registered_head"
    e.discover([station, device("handheld")])
    snap = e.snapshot({}, 1000)
    assert snap["capabilities"]["ha_early_alert"] is True
    assert snap["capabilities"]["ha_early_alert_custom"] is True
    assert all(c["early_delta_c"] == 0 for d in snap["devices"] for c in d["channels"].values())
    band = {"source": "ambient", "low": 50, "high": 90}
    with pytest.raises(ValueError, match="food targets"):
        start(e, 20, band=band)
    start(e, 10, rest_auto=True, rest_minutes=5)
    observe(e, 1010, 80)
    assert [n["kind"] for n in observe(e, 1040, 80)] == ["target"]
    c = e.data["devices"]["station"]["channels"]["1"]
    old = c["generation"], c["alerted"], c["rest"]
    e.configure("station", "1", {"early_delta_c": 20}, 1041)
    assert (c["generation"], c["alerted"], c["rest"]) == old and old[2] == 1340
    assert not observe(e, 1042, 70)
    e.configure("station", "1", {"band": band}, 1043)
    assert c["early_delta_c"] == 0 and not observe(e, 1044, 75)
    e.configure("station", "1", {"band": None}, 1045)
    assert not observe(e, 1046, 75)


@pytest.mark.parametrize(
    "lang, unit, expected",
    [
        ("Italiano", "C", "preavviso, 70 gradi. Obiettivo: 80 gradi"),
        ("English", "F", "early alert, 158 degrees Fahrenheit. Target: 176 degrees Fahrenheit"),
    ],
)
def test_ha_commands_and_actual_delivery_plan(monkeypatch, lang, unit, expected):
    monkeypatch.setattr(MemoryStore, "files", {})
    states = {
        "input_select.bbq_language": (lang, {}),
        "input_select.inkbird_unit": (unit, {}),
        "input_text.bbq_notify_service": ("mobile_app_test", {}),
        "input_boolean.bbq_tts_alerts": ("on", {}),
        "input_select.bbq_tts_engine": ("Alexa (native)", {}),
        "input_select.bbq_tts_speaker": ("media_player.test", {}),
        "input_boolean.bbq_tv_alerts": ("on", {}),
        "input_text.bbq_tv_notify_service": ("test_tv", {}),
        "input_text.bbq_tv_entity": ("media_player.tv", {}),
        "media_player.test": ("idle", {}),
        "media_player.tv": ("on", {}),
    }
    hass, ns = boundary(states, entities={"echo": SimpleNamespace(entity_id="media_player.test", platform="alexa_media")})
    ns["time"] = SimpleNamespace(time=lambda: 1000)
    m = ns["Manager"](hass)
    m.engine = new_engine()
    m.ready = True
    m.pump = lambda: None
    for action, channel in [("start_dish", "1"), ("start", "2")]:
        snap = asyncio.run(
            m.command(
                action,
                {
                    "device_id": "handheld",
                    "channel": channel,
                    "name": "Dinner",
                    "settings": {"target": 80, "armed": True, "name": "Tomahawk", "early_delta_c": 10},
                },
            )
        )
        assert snap["capabilities"]["ha_early_alert"]
    asyncio.run(m.command("configure", {"device_id": "handheld", "channel": "1", "settings": {"early_delta_c": 20}}))
    (notice,) = observe(m.engine, 1001, 70, key="handheld")
    eid = m.enqueue(notice)
    event = m.engine.data["outbox"][eid]
    outputs = event["outputs"]
    assert set(outputs) == {"ha", "mobile", "tv", "echo:media_player.test"}
    for output in outputs.values():
        assert output["state"] == "queued"
        message = output["data"]["message"]
        assert "Tomahawk" in message and "Dinner" not in message and expected in message
        assert (", sonda 1" if lang == "Italiano" else ", probe 1") in message
    assert outputs["mobile"]["data"]["data"]["actions"] == []
    assert event["disambiguate"] and event["early_delta_c"] == 20
    hass.services.async_call.assert_not_called()
    # Even a properly enqueued event cannot be sent once the last measurement has expired.
    m.readings = {"handheld": {"1": {"temperature": 70, "epoch": 700}}}
    asyncio.run(m.deliver("notify.mobile_app_test"))
    assert outputs["mobile"]["state"] == "cancelled"
    hass.services.async_call.assert_not_called()
    m.readings["handheld"]["1"]["epoch"] = 1000
    asyncio.run(m.deliver("persistent_notification.create"))
    assert outputs["ha"]["state"] == "accepted"
    hass.services.async_call.assert_awaited_once_with("persistent_notification", "create", outputs["ha"]["data"], blocking=True)


def test_disabling_mid_dish_cancels_only_early_delivery_and_expiry_resets_setting():
    e = new_engine()
    start(e, 10)
    (n,) = observe(e, 1002, 73)
    eid = e.enqueue(n, {"mobile": {"state": "queued"}}, 1002)
    unrelated = e.enqueue({**n, "kind": "battery"}, {"mobile": {"state": "queued"}}, 1002)
    e.configure("station", "1", {"early_delta_c": 0}, 1003)
    assert e.data["outbox"][eid]["outputs"]["mobile"]["state"] == "cancelled"
    assert e.data["outbox"][unrelated]["outputs"]["mobile"]["state"] == "queued"
    assert not observe(e, 1004, 79)
    e.configure("station", "1", {"early_delta_c": 20}, 1005)
    assert [n["kind"] for n in observe(e, 1006, 79)] == ["early"]
    assert not observe(e, 1000 + 24 * 3600, 78)
    c = e.data["devices"]["station"]["channels"]["1"]
    assert not c["armed"] and c["early_delta_c"] == 0 and "early_state" not in c


def test_queued_and_unknown_notices_cannot_outlive_the_configuration_or_target():
    e = new_engine()
    start(e, 10)
    (n,) = observe(e, 1001, 72)
    first = e.enqueue(n, {"a": {"state": "error"}, "b": {"state": "unknown"}}, 1001)
    old = e.data["outbox"][first]
    assert e.early_deliverable(old, {"station": {"1": {"epoch": 1001, "temperature": 72}}}, 1001)
    e.configure("station", "1", {"early_delta_c": 20}, 1002)
    assert old["outputs"]["a"]["state"] == "cancelled"
    with pytest.raises(ValueError):
        e.retry(first)
    (n,) = observe(e, 1003, 72)
    second = e.enqueue(n, {"a": {"state": "queued"}}, 1003)
    assert not observe(e, 1004, 83)
    assert e.data["outbox"][second]["outputs"]["a"]["state"] == "cancelled"
    assert not e.early_notice_current(e.data["outbox"][second])
    assert [n["kind"] for n in observe(e, 1034, 83)] == ["target"]
