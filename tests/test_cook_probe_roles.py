"""Probe-specific command, restart and delivery contracts, with no live services."""

import asyncio
from copy import deepcopy

import pytest
from test_cook_multi_sensor_discovery import entry, sensor_entries, setup
from test_cook_sessions import Engine, device


def probes(model, channel="1", *, head=False):
    desc = device("therm", model)
    if model == "int11s_b":
        desc["layout"] = desc["layout"][:1]
    if model in {"int14s_bw", "int12e_bw", "int11s_b"}:
        keys = [f"food_{i}" for i in range(1, 5)]
    else:
        keys = ["temperature"]
    row = desc["layout"][int(channel) - 1]
    row["temperature_sensors"] = [
        {"id": sid, "group": "ambient" if sid == "ambient" else "food", "entity": f"sensor.test_{sid}"}
        for sid in keys + (["ambient"] if head else [])
    ]
    engine = Engine()
    engine.discover([desc])
    return engine, desc


def band(source, low=10, high=80):
    return dict(source=source, low=low, high=high, margin=1, delay=0)


@pytest.mark.parametrize(
    ("model", "channel", "head", "source"),
    [
        ("int14_bw", "1", True, "ambient"),
        ("int14_bw", "1", False, None),
        ("int14s_bw", "1", True, "ambient"),
        ("int12e_bw", "1", False, None),
        ("int11i_b", "1", False, None),
        ("int12_bw", "2", False, None),
        ("iht2pb", "1", False, None),
        ("iht2pb", "2", False, "temperature"),
        ("iht2pb", "3", False, "temperature"),
    ],
)
def test_standalone_roles_enforced_even_with_fresh_food(model, channel, head, source):
    engine, _ = probes(model, channel, head=head)
    cfg = engine.snapshot({}, 1000)["devices"][0]["channels"][channel]
    assert cfg["chamber_source"] == source
    for candidate in ("ambient", "temperature", "food_1"):
        settings = {"band": band(candidate), "armed": True}
        if candidate != source:
            before = deepcopy(engine.data)
            with pytest.raises(ValueError, match="compatible chamber sensor"):
                engine.configure("therm", channel, settings, 1000, new_dish=True)
            assert engine.data == before
    if source:
        engine.configure("therm", channel, {"band": band(source), "armed": True}, 1000, new_dish=True)
        p = {"value": 90, "epoch": 1000}
        notices, _ = engine.tick({"therm": {channel: {"sensor_readings": {source: p}}}}, 1000)
        assert [(n["kind"], n["sensor"]) for n in notices] == [("band_high", source)]


@pytest.mark.parametrize(
    ("model", "channel", "food", "head"),
    [
        ("int14_bw", "1", (-10, 100), (0, 300)),
        ("int14s_bw", "1", (-10, 100), (0, 300)),
        ("int12e_bw", "1", (-10, 100), (0, 300)),
        ("int11s_b", "1", (-10, 100), (0, 300)),
        ("int11i_b", "1", (-10, 100), None),
        ("int12_bw", "1", (-10, 100), (0, 300)),
        ("int12_bw", "2", (-10, 100), None),
        ("iht2pb", "1", (-50, 300), None),
        ("iht2pb", "2", (-50, 300), (-50, 300)),
        ("iht2pb", "3", (-50, 300), (-50, 300)),
    ],
)
def test_exact_bounds_on_settings_readings_and_both_chamber_modes(model, channel, food, head):
    engine, desc = probes(model, channel, head=head is not None and model != "iht2pb")
    snap = engine.snapshot({}, 1000)["devices"][0]["channels"][channel]
    assert snap["food_limits_c"] == food and snap["chamber_limits_c"] == head
    entities = desc["layout"][int(channel) - 1]["temperature_sensors"]
    for s in entities:
        sid = s["id"]
        lo, hi = head if sid == "ambient" else food
        for value in (lo - 0.1, lo, hi, hi + 0.1):
            point = {sid: {"value": value, "epoch": 1000}}
            row = engine.snapshot({"therm": {channel: {"sensor_readings": point}}}, 1000)["devices"][0]["channels"][channel]
            assert row["sensor_readings"][sid] == ({"value": value, "epoch": 1000} if lo <= value <= hi else {"value": None, "epoch": None})
    engine.configure("therm", channel, {"target": food[1]}, 1000)
    with pytest.raises(ValueError, match="sensor range"):
        engine.configure("therm", channel, {"target": food[1] + 0.1}, 1000)
    if food[0] == -10:
        engine.configure("therm", channel, {"target": 10, "early_delta_c": 20}, 1000)
        with pytest.raises(ValueError, match="Absolute early"):
            engine.configure("therm", channel, {"early_delta_c": 20.1}, 1000)
    if head:
        for field in ["band", "chamber_band"] if snap["chamber_source"] == "ambient" else ["band"]:
            limits = band(snap["chamber_source"], *head)
            for mode in ({}, {"mode": "target", "target": sum(head) / 2, "tolerance": (head[1] - head[0]) / 2}):
                engine.configure("therm", channel, {field: {**limits, **mode}}, 1000)
            for lo, hi in ((head[0] - 0.1, head[1]), (head[0], head[1] + 0.1)):
                with pytest.raises(ValueError, match="sensor range|temperature limits"):
                    engine.configure("therm", channel, {field: dict(limits, low=lo, high=hi)}, 1000)
            engine.configure("therm", channel, {field: None}, 1000)


@pytest.mark.parametrize("reason", ["legacy_notice", "illegal_source", "head_removed", "device_removed", "outside_range", "bad_sample"])
def test_persisted_standalone_cannot_retry_or_call_service(reason):
    items = sensor_entries(1, "internal", "ambient")
    hass, manager, descriptors = setup("INT-14-BW", items, {e.entity_id: ("91", {"temperature_update_epoch": 1000}) for e in items})
    engine = manager.engine
    cfg = engine.data["devices"]["therm"]["channels"]["1"]
    engine.configure("therm", "1", {"armed": True, "band": band("ambient")}, 1000)
    notices, _ = engine.tick(manager.read(), 1000)
    notice = notices[0]
    eid = manager.enqueue(notice)
    data = deepcopy(engine.data)
    data["presets"] = [{"id": "personal", "target": 310, "name": "Saved recipe", "builtin": False}]
    if reason == "legacy_notice":
        del data["outbox"][eid]["sensor"], data["outbox"][eid]["band"]
    elif reason == "bad_sample":
        data["outbox"][eid]["temperature"] = 301
    elif reason == "illegal_source":
        data["devices"]["therm"]["channels"]["1"]["band"]["source"] = "temperature"
    elif reason == "head_removed":
        descriptors[0]["layout"][0]["temperature_sensors"].pop()
    elif reason == "device_removed":
        descriptors = []
    else:
        data["devices"]["therm"]["channels"]["1"]["band"]["high"] = 310
    manager.engine = Engine(data)
    manager.engine.histories = deepcopy(engine.histories)
    manager.engine.discover(descriptors)
    event = manager.engine.data["outbox"][eid]
    output = event["outputs"]["ha"]
    output.update(state="error", attempts=1)
    with pytest.raises(ValueError):
        manager.engine.retry(eid, "ha")
    with pytest.raises(ValueError):
        asyncio.run(manager.command("retry", {"notice_id": eid, "output_id": "ha"}))
    asyncio.run(manager.deliver(f"{output['domain']}.{output['service']}"))
    assert output["state"] == "cancelled"
    assert manager.engine.data["presets"] == data["presets"] and cfg["band"]["source"] == "ambient"
    assert not manager.engine.tick(manager.read(), 1001)[0]
    hass.services.async_call.assert_not_called()


def test_invalid_readings_are_unavailable_not_clipped_and_other_lane_keeps_working():
    items = sensor_entries(1, "internal", "ambient")
    hass, m, _ = setup("INT-14-BW", items, {e.entity_id: ("301", {"temperature_update_epoch": 1000}) for e in items})
    e = m.engine
    e.configure("therm", "1", {"target": 54, "early_delta_c": 5, "chamber_band": band("ambient"), "armed": True}, 1000)
    bad = m.read()
    row = e.snapshot(bad, 1000)["devices"][0]["channels"]["1"]
    assert not row["fresh"] and row["status"] == "unavailable"
    assert row["temperature"] is row["ambient"] is row["epoch"] is row["ambient_epoch"] is None
    assert set(row["sensor_freshness_sources"].values()) == {"outside_sensor_range"}
    assert not e.tick(bad, 1000)[0] and not e.tick(bad, 1030)[0]
    hass.states.get(items[0].entity_id).state = "49"
    assert [n["kind"] for n in e.tick(m.read(), 1040)[0]] == ["early"]
    hass.services.async_call.assert_not_called()


@pytest.mark.parametrize("channel", ["1", "2", "3"])
def test_iht_standalone_write_and_delivery_require_external_still_in_registry(channel):
    p = entry(f"_probe_{channel}_temp", platform="inkbird_iht2pb")
    hass, m, _ = setup("IHT-2PB", [p], {p.entity_id: ("110", {"temperature_update_epoch": 1000})})
    payload = {"device_id": "therm", "channel": channel, "settings": {"band": band("temperature"), "armed": True}}
    if channel == "1":
        with pytest.raises(ValueError, match="compatible chamber sensor"):
            asyncio.run(m.command("start_dish", payload))
        hass.services.async_call.assert_not_called()
        return
    asyncio.run(m.command("start_dish", payload))
    (notice,) = m.engine.tick(m.read(), 1000)[0]
    eid = m.enqueue(notice)
    event = m.engine.data["outbox"][eid]
    assert m.chamber_deliverable(event, 1000)
    p.disabled_by = "user"  # HA still holds the old state and the last discovered layout.
    assert not m.chamber_deliverable(event, 1000)
    with pytest.raises(ValueError, match="no longer registered"):
        asyncio.run(m.command("configure", payload))
    asyncio.run(m.deliver("persistent_notification.create"))
    assert event["outputs"]["ha"]["state"] == "cancelled"
    hass.services.async_call.assert_not_called()


@pytest.mark.parametrize("model", ["int14_bw_wh", "ing14", "int14p_bw", "int12i_bw"])
def test_no_unverified_limits_on_other_variants(model):
    e, _ = probes(model, head=True)
    c = e.snapshot({}, 1000)["devices"][0]["channels"]["1"]
    assert c["chamber_source"] == "ambient" and c["food_limits_c"] is c["chamber_limits_c"] is None
    e.configure("therm", "1", {"target": 105, "chamber_band": band("ambient", -2, 310)}, 1000)


def test_restored_combined_dish_without_head_keeps_only_the_valid_food_lane():
    e, desc = probes("int12_bw", head=True)
    e.configure("therm", "1", {"target": 54, "early_delta_c": 5, "chamber_band": band("ambient"), "armed": True}, 1000)
    restored = Engine(e.data)
    restored.histories = deepcopy(e.histories)
    desc["layout"][0]["temperature_sensors"].pop()
    restored.discover([desc])
    raw = {"therm": {"1": {"sensor_readings": {"temperature": {"value": 49, "epoch": 1001}, "ambient": {"value": 99, "epoch": 1001}}}}}
    assert [n["kind"] for n in restored.tick(raw, 1001)[0]] == ["early"]
    c = restored.snapshot(raw, 1001)["devices"][0]["channels"]["1"]
    assert c["armed"] and c["target"] == 54 and c["chamber_source"] is c["chamber_limits_c"] is c["ambient"] is None


def test_chamber_only_tip_in_potato_is_not_a_food_target():
    core, head = sensor_entries(1, "internal", "ambient")
    hass, m, _ = setup(
        "INT-14-BW",
        [core, head],
        {
            core.entity_id: ("unavailable", {}),
            head.entity_id: ("110", {"temperature_update_epoch": 1000}),
        },
    )
    # A potato holds the tip; the operator only wants the head's 105..115 C band.
    settings = {"armed": True, "band": band("ambient", 105, 115)}
    asyncio.run(m.command("start_dish", {"device_id": "therm", "channel": "1", "settings": settings}))
    cfg = m.engine.data["devices"]["therm"]["channels"]["1"]
    assert cfg["target"] == cfg["early_delta_c"] == 0 and not cfg.get("chamber_band")
    for now, food, air, expected in (
        (1000, 49, 110, []),
        (1030, 54, 110, []),
        (1060, 99, 110, []),
        (1090, 99, 116, ["band_high"]),
        (1120, 99, 110, []),
        (1150, 99, 104, ["band_low"]),
    ):
        for entity, value in ((core.entity_id, food), (head.entity_id, air)):
            state = hass.states.get(entity)
            state.state, state.attributes["temperature_update_epoch"] = str(value), now
        notices, _ = m.engine.tick(m.read(), now, {"stall": True, "rest_minutes": 5})
        assert [n["kind"] for n in notices] == expected
        assert all(n["sensor"] == "ambient" and n["temperature"] == air for n in notices)
    assert cfg["rest"] is None and cfg["alerted"] is None
    hass.services.async_call.assert_not_called()
