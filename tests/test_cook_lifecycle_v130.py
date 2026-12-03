"""Time, per-dish isolation, legacy state and environmental alerts, without HA I/O."""

import asyncio
from copy import deepcopy

import pytest
from test_cook_backend import boundary
from test_cook_sessions import MODULE, Engine, device, readings


def setup():
    engine = Engine()
    station = device("station", "int14_bw")
    station["layout"][0]["ambient_entity"] = "sensor.test_head"
    engine.discover([station, device("handheld_a")])
    return engine


def dish(engine, channel="1", *, key="station", now=1000, hours=24, **settings):
    engine.configure(key, channel, {"name": "Costine", "target": 80, "armed": True, **settings}, now, "Cena", hours, new_dish=True)
    return engine.data["devices"][key]["channels"][channel]


def test_three_dishes_independent_with_and_without_alarms():
    e = setup()
    e.configure("station", "4", {"name": "Pre-existing idle settings", "target": 65}, 950)
    idle = deepcopy(e.data["devices"]["station"]["channels"]["4"])
    first = dish(e)
    dish(e, "2", name="Camera", armed=False)
    dish(e, key="handheld_a", name="Filetto")
    d = e.data["devices"]["station"]
    sid = d["session"]
    with pytest.raises(ValueError):
        dish(e, name="Overwrite")
    first["rest"], first["last_notice"] = 2000, "old"
    preserved = deepcopy(e.data["devices"]["handheld_a"])
    second = deepcopy(d["channels"]["2"])
    e.close_dish("station", "1", 1500)
    assert d["session"] == sid and d["channels"]["2"] == second
    assert d["channels"]["1"] == MODULE.channel_defaults("Probe 1", first["generation"] + 1)
    assert e.data["index"][sid]["dishes"][0]["name"] == "Costine"
    assert e.data["devices"]["handheld_a"] == preserved
    reused = dish(e, now=1510, name="Verdure", armed=False)
    assert not reused.get("rest") and not reused.get("last_notice") and not reused["rest_auto"]
    e.finish("station", 1520)
    assert d["channels"]["4"]["target"] == idle["target"] and d["channels"]["4"]["name"] == idle["name"]
    assert e.data["devices"]["handheld_a"] == preserved
    assert [r["name"] for r in e.data["index"][sid]["dishes"]] == ["Costine", "Verdure", "Camera"]
    assert not any(c["reached"] or c["delivery"] for c in e.snapshot({}, 1520)["devices"][0]["channels"].values())


def test_expiry_warns_once_restarts_without_replay_closes_exactly_at_deadline():
    e = setup()
    c = dish(e, hours=1)
    deadline = c["expires"]
    dish(e, "2", hours=2, name="Seconda")
    sid = e.data["devices"]["station"]["session"]
    assert not e.tick({}, deadline - 901)[0]
    assert [n["kind"] for n in e.tick({}, deadline - 900)[0]] == ["expiry"]
    r = Engine(e.data)
    r.histories = deepcopy(e.histories)
    assert not r.tick({}, deadline - 1)[0]
    assert not r.tick({}, deadline + 15)[0]
    assert r.data["index"][sid]["dishes"][0]["ended"] == deadline
    assert r.data["devices"]["station"]["channels"]["2"]["armed"]
    r.tick({}, deadline + 7 * 86400)
    row = r.data["index"][sid]
    assert row["ended"] == deadline + 3600 and row["outcome"] == "expired"
    assert row["sample_count"] == 1
    assert r.data["devices"]["station"]["session"] is None


def test_legacy_active_gets_a_full_grace_period_not_a_retroactive_end():
    e = setup()
    c = dish(e)
    d = e.data["devices"]["station"]
    sid = d["session"]
    c.pop("expires")
    c.pop("started")
    e.data["index"][sid].pop("expires")
    later = 1000 + 30 * 86400
    e.tick({}, later)
    assert d["session"] == sid and c["expires"] == later + 86400 and c["armed"]


def test_rename_does_not_repeat_or_interrupt_pending_target():
    e = setup()
    c = dish(e)
    e.tick(readings(1000), 1000)
    e.configure("station", "1", {"name": "Prima fase"}, 1029)
    assert e.tick(readings(1030), 1030)[0][0]["name"] == "Prima fase"
    generation = c["generation"]
    e.reminder("station", "1", "rest", 5, 1031)
    e.configure("station", "1", {"target": 80, "name": "Seconda fase"}, 1032)
    assert c["rest"] == 1331 and c["generation"] == generation
    assert not e.tick(readings(1070), 1070)[0]


def test_draft_rejected_without_partial_start_and_alert_off_records():
    e = setup()
    before = deepcopy(e.data)
    for hours in [0, 49, "bad"]:
        with pytest.raises(ValueError):
            dish(e, hours=hours)
        assert e.data == before
    with pytest.raises(ValueError):
        dish(e, key="handheld_a", band=dict(low=10, high=40, source="ambient"))
    assert e.data == before
    c = dish(e, armed=False)
    assert c["started"] == 1000 and not c["armed"]
    e.reminder("station", "1", "rest", 1, 1001)
    assert e.tick({}, 1061)[0][0]["kind"] == "rest"


def test_env_uses_correct_sensor_delay_hysteresis_restart_and_missing_data():
    e = setup()
    c = dish(e, target=0, band=dict(low=70, high=100, delay=1, margin=2, source="ambient"))

    def run(now, value, stamp=None):
        data = readings(now, 20)
        data["station"]["1"].update(ambient=value, ambient_epoch=now if stamp is None else stamp)
        return [n["kind"] for n in e.tick(data, now, {"stall": True})[0]]

    assert not run(1000, 120)
    assert not run(1060, 120, 600)
    assert not run(1065, 120)
    assert run(1125, 120) == ["band_high"]
    assert not run(1130, 99) and c["band_state"] == "high"
    assert not run(1140, 101)
    assert not run(1150, 98) and not c.get("band_state")
    assert not run(1160, 69)
    assert run(1220, 69) == ["band_low"]
    assert not c.get("rest") and not c.get("stall_alerted")
    r = Engine(e.data)
    r.histories = deepcopy(e.histories)
    assert r.data["devices"]["station"]["channels"]["1"]["band_state"] == "low"


def test_command_extends_only_selected_activity_and_rejects_stale_finish():
    hass, ns = boundary()
    m = ns["Manager"](hass)
    m.engine = setup()
    m.ready = True
    m.pump = lambda: None

    async def scenario():
        for ch in ("1", "2"):
            await m.command(
                "start_dish",
                {
                    "device_id": "station",
                    "channel": ch,
                    "name": "Pranzo",
                    "settings": {"name": ch, "armed": False, "target": 60},
                    "hours": 1,
                },
            )
        d = m.engine.data["devices"]["station"]
        second = deepcopy(d["channels"]["2"])
        payload = {
            "device_id": "station",
            "channel": "1",
            "expected_session": d["session"],
            "expected_generation": d["channels"]["1"]["generation"],
        }
        await m.command("extend", {**payload, "hours": 2})
        assert d["channels"]["1"]["expires"] > second["expires"] + 3500
        await m.command("finish_dish", payload)
        await m.command("start_dish", {"device_id": "station", "channel": "1", "settings": {"name": "Next"}})
        with pytest.raises(ValueError, match="changed"):
            await m.command("finish_dish", payload)
        assert d["channels"]["2"] == second

    asyncio.run(scenario())
    hass.services.async_call.assert_not_called()
