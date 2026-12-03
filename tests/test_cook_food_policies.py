"""HA multipoint food policies use measured, fresh numbered points only."""

import asyncio
from copy import deepcopy

import pytest
from test_cook_multi_sensor_discovery import sensor_entries, setup
from test_cook_multi_sensor_engine import ALL, MODULE, RANGE, cfg, descriptor, dish, engine, readings, tick
from test_cook_sessions import Engine, device


def frame(now, values, **extra):
    return readings(now, **{f"food_{i}": value for i, value in enumerate(values, 1)}, **extra)


def view(e, raw, now):
    return e.snapshot(raw, now)["devices"][0]["channels"]["1"]


@pytest.mark.parametrize("model", ["int14s_bw", "int12e_bw"])
@pytest.mark.parametrize("policy", ["first_to_target", "food_mean"])
def test_target_crossing_rest_latch_and_history(model, policy):
    desc = descriptor(*ALL)
    desc["model"] = model
    e = Engine()
    e.discover([desc])
    dish(e, **({"food_sensor": policy} if policy == "food_mean" else {}), early_delta_c=5, rest_auto=True, rest_minutes=2)
    sid = e.data["devices"]["multi"]["session"]
    raw = frame(1000, [54, 53, 50, 48], ambient=200)
    alerts = e.tick(raw, 1000)[0]
    c = view(e, raw, 1000)
    assert c["food_sensor"] == policy and c["food_limits_c"] == (-10, 100)
    assert c["food_stats"] == {"min": 48, "max": 54, "fresh_count": 4, "total_count": 4}
    if policy == "first_to_target":
        assert c["temperature"] == 54 and [n["kind"] for n in alerts] == ["target"]
        event = alerts[0]
        assert c["rest"] == 1120
    else:
        assert c["temperature"] == 51.25 and [n["kind"] for n in alerts] == ["early"] and c["rest"] is None
        assert not e.tick(frame(1001, [54, 54, 54, 53.9996]), 1001)[0]  # 53.9999, not 54.
        (event,) = e.tick(frame(1002, [60, 55, 53, 48]), 1002)[0]
        assert event["kind"] == "target" and event["temperature"] == 54 and event["food_stats"]["min"] == 48
        assert cfg(e)["rest"] == 1122
    assert event["food_sensor"] == policy and event["food_stats"]["max"] == (54 if policy == "first_to_target" else 60)
    assert e.data["devices"]["multi"]["session"] == sid
    frozen = deepcopy(event)
    eid = e.enqueue(event, {"mock": {"state": "error"}}, 1002)
    restored = Engine(e.data)
    restored.histories = deepcopy(e.histories)
    restored.discover([desc])
    restored.retry(eid, "mock")
    assert not restored.tick(frame(1031, [60] * 4), 1031)[0]  # Other points cross; no second target or early alert.
    saved = restored.data["outbox"][eid]
    assert saved["food_stats"] == frozen["food_stats"] and saved["temperature"] == frozen["temperature"]
    for italian, unit, cold, hot in (
        (True, "C", "48", str(int(frozen["food_stats"]["max"]))),
        (False, "F", "118.4", "129.2" if policy == "first_to_target" else "140"),
    ):
        text = MODULE.announcement(saved, restored.data["devices"]["multi"], italian, unit)
        assert "Steak" in text and cold in text and hot in text
        assert (
            ("media al cuore" if italian else "mean core temperature") in text
            if policy == "food_mean"
            else ("un punto" if italian else "one food point") in text
        )
        assert "4 di 4" not in text and "4 of 4" not in text
    history = restored.histories[sid]
    assert history["samples"][0]["channels"]["1"]["food_stats"] == c["food_stats"]
    assert (
        next(e["notice"]["food_stats"] for e in history["events"] if e["kind"] == "alert" and e["notice"]["kind"] == "target")
        == frozen["food_stats"]
    )
    restored.close_dish("multi", "1", 1032)
    assert history["summary"]["dishes"][0]["food_sensor"] == policy


@pytest.mark.parametrize("policy", ["first_to_target", "food_mean"])
def test_partial_registry_stale_and_unknown_never_use_flat_or_remaining_mean(policy):
    e = engine("food_1", "food_2", "food_4", "ambient")
    dish(e, food_sensor=policy)
    raw = frame(1000, [54, (88, 700), 90, 48], ambient=223, base=200, food_5=160)
    row = view(e, raw, 1000)
    assert row["food_stats"] == {"min": 48, "max": 54, "fresh_count": 2, "total_count": 4}
    alerts, _ = e.tick(raw, 1000)
    if policy == "food_mean":
        assert row["temperature"] is row["epoch"] is None and not row["fresh"] and not alerts
    else:
        assert row["temperature"] == 54 and row["fresh"]
        (n,) = alerts
        assert "2 di 4" in MODULE.announcement(n, e.data["devices"]["multi"], True)
        assert "2 of 4" in MODULE.announcement(n, e.data["devices"]["multi"], False, "F")
        assert cfg(e)["rest"] is None
    # Even a plausible flat alias and a valid hot ambient are not food points.
    for missing in (frame(1001, [None, (48, 700), 90, 100.01], ambient=180), {"multi": {"1": {"temperature": 54, "epoch": 1001}}}):
        gap = view(e, missing, 1001)
        assert gap["food_stats"] == {"min": None, "max": None, "fresh_count": 0, "total_count": 4}
        assert gap["temperature"] is gap["epoch"] is None and gap["status"] == "unavailable"
        assert not e.tick(missing, 1001)[0]


def test_commands_validate_actual_points_on_start_or_arm_without_partial_mutation():
    points = sensor_entries(1, *ALL)
    hass, m, _ = setup("INT-12E-BW", points, {p.entity_id: ("50", {"temperature_update_epoch": 700}) for p in points})

    def command(action, **settings):
        return asyncio.run(m.command(action, {"device_id": "therm", "channel": "1", "settings": settings}))

    cold = deepcopy(m.engine.data)
    for action in ("start_dish", "configure"):
        with pytest.raises(ValueError, match="one fresh"):
            command(action, target=54, armed=True)
    assert m.engine.data == cold
    hass.states.get(points[2].entity_id).attributes["temperature_update_epoch"] = 1000
    with pytest.raises(ValueError, match="all four fresh"):
        command("start_dish", target=54, food_sensor="food_mean", armed=True)
    command("configure", target=54, armed=True)
    c = m.read()["therm"]["1"]
    assert c["food_sensor"] == "first_to_target" and c["temperature"] == 50 and c["food_stats"]["fresh_count"] == 1
    for p in points:
        hass.states.get(p.entity_id).attributes["temperature_update_epoch"] = 1000
    command("configure", food_sensor="food_mean")
    assert m.read()["therm"]["1"]["food_stats"]["fresh_count"] == 4
    hass.services.async_call.assert_not_called()


def test_legacy_active_explicit_survives_reload_and_next_dish_defaults_to_first():
    e = engine()
    dish(e, food_sensor="food_4")
    restored = Engine(e.data)
    restored.histories = deepcopy(e.histories)
    restored.discover([descriptor(*ALL)])
    assert not restored.tick(frame(1001, [99, 99, 99, 54]), 1001)[0]
    (n,) = restored.tick(frame(1031, [99, 99, 99, 54]), 1031)[0]
    assert n["food_sensor"] == "food_4" and n["kind"] == "target" and "food_stats" not in n
    restored.close_dish("multi", "1", 1032)
    dish(restored)
    assert cfg(restored)["food_sensor"] == "first_to_target"


def test_chamber_only_multipoint_and_unsupported_layouts():
    e = engine()
    dish(e, band=RANGE, target=0)
    assert not tick(e, 1000, food_1=95, ambient=100)
    (n,) = tick(e, 1030, food_1=99, ambient=123)
    assert n["kind"] == "band_high" and "food_stats" not in n
    for d in (device("multi", "iht2pb"), device("multi", "int14_bw"), descriptor("ambient"), descriptor("temperature")):
        e = Engine()
        e.discover([d])
        for policy in ("food_mean", "first_to_target"):
            with pytest.raises(ValueError, match="available food sensor"):
                dish(e, food_sensor=policy)


@pytest.mark.parametrize("policy", ["first_to_target", "food_mean"])
def test_early_comparison_keeps_precision_and_only_fires_once(policy):
    e = engine()
    dish(e, food_sensor=policy, target=54.0000001, early_delta_c=5)
    assert not e.tick(frame(1000, [49] * 4), 1000)[0]
    (n,) = e.tick(frame(1001, [49.0000001] * 4), 1001)[0]
    assert n["kind"] == "early"
    assert not e.tick(frame(1002, [54] * 4), 1002)[0]
    (n,) = e.tick(frame(1003, [54.0000001] * 4), 1003)[0]
    assert n["kind"] == "target"
