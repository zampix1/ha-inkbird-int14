"""Registry-to-Manager contracts; no driver, HA instance, radio or network calls."""

import asyncio
import runpy
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace as NS

import pytest
from test_cook_backend import MemoryStore, boundary


def entry(suffix, domain="sensor", platform="inkbird_int14", disabled=None):
    return NS(
        platform=platform,
        device_id="therm",
        disabled_by=disabled,
        entity_id=f"{domain}.renamed{suffix}",
        unique_id=f"stable-address{suffix}",
    )


def setup(model, entries, states=None):
    dev = NS(model=model, name="Thermometer", name_by_user="User alias")
    hass, ns = boundary(states, {str(i): v for i, v in enumerate(entries)}, {"therm": dev})
    found = ns["discover"](hass)
    ns["time"] = NS(time=lambda: 1000)
    m = ns["Manager"](hass)
    m.engine.discover(found)
    m.ready = True
    m.pump = lambda: None
    return hass, m, found


def sensor_entries(n, *keys):
    return [entry(f"_probe_{n}_{k}_temp") for k in keys]


def layout_map(row):
    return [(s["id"], s["group"], s["entity"]) for s in row["temperature_sensors"]]


profiles = runpy.run_path(str(Path(__file__).resolve().parents[1] / "custom_components/inkbird_int14/models.py"))["MODEL_PROFILES"]


@pytest.mark.parametrize("profile", profiles.values(), ids=profiles)
def test_registry_matches_only_native_live_point_keys(profile):
    # Include wrong-model, out-of-range, assumed and synthetic average entities.
    items = [
        e
        for n in range(1, 6)
        for e in sensor_entries(n, "food_1", "food_2", "food_3", "food_4", "food_5", "average", "internal", "ambient")
    ]
    items += [entry("_probe_1_advance_command", "number"), entry("_display_light_command", "number"), entry("_request_snapshot", "button")]
    _, _, found = setup(profile.display_name, items)
    if not profile.live_temperature_channel_count:
        assert found == []
        return
    (descriptor,) = found
    assert descriptor["model"] == profile.key
    assert [r["id"] for r in descriptor["layout"]] == [str(p.index) for p in profile.probe_layout]
    for row, probe in zip(descriptor["layout"], profile.probe_layout, strict=True):
        expected = [
            (
                "temperature" if c.key == "food" else c.key,
                "ambient" if c.key == "ambient" else "food",
                f"sensor.renamed_probe_{probe.index}_{c.live_entity_key}_temp",
            )
            for c in probe.live_temperature_channels
        ]
        assert layout_map(row) == expected
        assert row["entity"] == expected[0][2]
        assert row["ambient_entity"] == next((s[2] for s in expected if s[1] == "ambient"), None)
        if profile.key != "int14_bw":
            assert not row["control_entities"] and not row.get("prealarm_entity")
            assert not any(e.startswith(("number.", "select.", "button.")) for e in descriptor["inspection"])


def test_partial_registry_duplicates_disabled_domains_and_renames():
    items = [*sensor_entries(3, "food_2", "food_3", "ambient"), *sensor_entries(4, "ambient")]
    items += [
        entry("_probe_3_food_1_temp", domain="number"),
        entry("_probe_3_food_4_temp", disabled="user"),
        entry("_probe_3_food_3_temp"),
        entry("_probe_3_internal_temp"),
        entry("_probe_9_food_1_temp"),
    ]
    items[0].entity_id = "sensor.custom_kitchen_point"
    _, _, (d,) = setup("Inkbird INT-14S-BW", items)
    third, fourth = d["layout"]
    assert third["id"] == "3" and fourth["id"] == "4"
    assert third["entity"] == "sensor.custom_kitchen_point"
    assert [s["id"] for s in third["temperature_sensors"]] == ["food_2", "ambient"]
    assert fourth["entity"] is None and layout_map(fourth) == [("ambient", "ambient", "sensor.renamed_probe_4_ambient_temp")]
    assert not setup("Unknown model", items)[2]
    assert not setup("INT-12E-BW", [entry("_probe_1_food_1_temp", disabled="user")])[2]


def test_iht_wired_probes_stay_separate_food_only_even_with_stray_registry_rows():
    items = [entry(f"_probe_{n}_temp", platform="inkbird_iht2pb") for n in (1, 2, 3, 4)]
    items += [entry("_probe_2_ambient_temp", platform="inkbird_iht2pb"), entry("_probe_1_advance_command", "number", "inkbird_iht2pb")]
    _, _, (d,) = setup("IHT-2PB", items)
    assert [r["name"] for r in d["layout"]] == ["Built-in tip", "External 1", "External 2"]
    for row in d["layout"]:
        assert layout_map(row) == [("temperature", "food", row["entity"])]
        assert row["ambient_entity"] is None and not row["control_entities"]


def test_prealarm_identity_not_object_id_and_partial_vector_is_not_a_generic_control():
    items = [entry(f"_probe_{n}_internal_temp") for n in range(1, 5)]
    controls = [entry(f"_probe_{n}_advance_command", "number") for n in range(1, 5)]
    for i, e in enumerate(controls):
        e.entity_id = f"number.my_own_name_{i}"
    _, _, (d,) = setup("INT-14-BW", [*items, *controls])
    assert [r["prealarm_entity"] for r in d["layout"]] == [e.entity_id for e in controls]
    for entries in [[*items[:3], *controls], [*items, *controls[:-1]], [*items, *controls, entry("_probe_2_advance_command", "number")]]:
        _, _, (partial,) = setup("INT-14-BW", entries)
        assert not any(r["control_entities"] for r in partial["layout"])
    assert partial["layout"][1]["prealarm_entity"] is None


def test_legacy_iht_fallback_expires_on_rediscovery_and_never_overrides_an_explicit_epoch():
    probe = entry("_probe_1_temp", platform="inkbird_iht2pb")
    packet = entry("_last_update_epoch_s", platform="inkbird_iht2pb")
    hass, m, modern = setup("IHT-2PB", [probe, packet], {probe.entity_id: ("25", {}), packet.entity_id: ("999", {})})
    layout = m.engine.data["devices"]["therm"]["layout"][0]
    del layout["temperature_sensors"]  # Stored descriptor before the new schema existed.
    row = m.read()["therm"]["1"]
    assert (row["epoch"], row["sensor_freshness_sources"]["temperature"]) == (999, "legacy_device_packet_estimate")
    point = hass.states.get(probe.entity_id)
    point.attributes["temperature_update_epoch"] = None
    assert m.read()["therm"]["1"]["epoch"] is None
    point.attributes.clear()
    m.engine.discover(modern)
    row = m.read()["therm"]["1"]
    assert row["temperature"] == 25 and row["epoch"] is None
    assert row["sensor_freshness_sources"]["temperature"] == "point_epoch_unknown"
    point.state = "unavailable"
    assert m.read()["therm"]["1"]["sensor_readings"]["temperature"] == {"value": None, "epoch": None}


@pytest.fixture
def multi(monkeypatch):
    monkeypatch.setattr(MemoryStore, "files", {})
    items = sensor_entries(1, "food_1", "food_2", "food_3", "ambient")
    states = {
        e.entity_id: (str(v), {"temperature_update_epoch": stamp})
        for e, v, stamp in zip(items, [35, 122, 59, 120], [702, 995, None, 996], strict=True)
    }
    states[items[1].entity_id][1]["unit_of_measurement"] = "\u00b0F"
    transport = entry("_last_ble_update_epoch_s")
    states[transport.entity_id] = ("999", {})
    return setup("INT-12E-BW", [*items, transport], states)[:2]


def test_read_selected_point_no_average_or_epoch_borrow(multi):
    hass, m = multi
    config = m.engine.data["devices"]["therm"]["channels"]["1"]
    config["food_sensor"] = "food_2"
    row = m.read()["therm"]["1"]
    assert row["sensor_readings"] == {
        "food_1": {"value": 35, "epoch": 702},
        "food_2": {"value": 50, "epoch": 995},
        "food_3": {"value": 59, "epoch": None},
        "ambient": {"value": 120, "epoch": 996},
    }
    assert (row["temperature"], row["epoch"], row["ambient"], row["ambient_epoch"]) == (50, 995, 120, 996)
    point = hass.states.get("sensor.renamed_probe_1_food_2_temp")
    point.attributes.pop("temperature_update_epoch")
    point.last_changed = datetime.fromtimestamp(730, timezone.utc)
    point.last_reported = datetime.fromtimestamp(999, timezone.utc)
    row = m.read()["therm"]["1"]
    assert row["epoch"] == 730 and row["sensor_freshness_sources"]["food_2"] == "value_change_only"
    config["food_sensor"] = "food_4"  # Stored point currently absent from the registry.
    row = m.read()["therm"]["1"]
    assert row["temperature"] is row["epoch"] is None
    hass.services.async_call.assert_not_called()


def command(m, action, settings):
    return asyncio.run(m.command(action, {"device_id": "therm", "channel": "1", "settings": settings}))


BAND = {"low": 80, "high": 110, "source": "ambient", "margin": 1, "delay": 0}


@pytest.mark.parametrize("action", ["start_dish", "start", "configure"])
def test_stale_selected_food_rejected_before_mutation(multi, action):
    _, m = multi
    before = deepcopy(m.engine.data)
    with pytest.raises(ValueError, match="fresh.*food_1"):
        command(m, action, {"food_sensor": "food_1", "target": 75, "armed": True})
    assert m.engine.data == before


def test_guard_uses_both_selected_points_and_allows_rename_offline(multi):
    hass, m = multi
    chamber = hass.states.get("sensor.renamed_probe_1_ambient_temp")
    chamber.attributes["temperature_update_epoch"] = 700
    settings = {"food_sensor": "food_2", "chamber_band": BAND, "target": 75, "armed": False}
    with pytest.raises(ValueError, match="fresh.*ambient"):
        command(m, "start_dish", settings)
    assert m.engine.data["devices"]["therm"]["session"] is None
    chamber.attributes["temperature_update_epoch"] = 996
    command(m, "start_dish", settings)
    assert m.readings["therm"]["1"]["temperature"] == 50
    chamber.state = "unavailable"
    command(m, "configure", {"name": "Roast"})
    with pytest.raises(ValueError, match="fresh.*food_1"):
        command(m, "configure", {"food_sensor": "food_1"})
    assert m.engine.data["devices"]["therm"]["channels"]["1"]["food_sensor"] == "food_2"
    hass.services.async_call.assert_not_called()


def test_standalone_band_validates_its_actual_source(multi):
    _, m = multi
    with pytest.raises(ValueError, match="compatible chamber sensor"):
        command(m, "start_dish", {"band": {**BAND, "source": "temperature"}, "food_sensor": "food_2"})
    command(m, "start_dish", {"band": BAND, "armed": True})
    assert m.engine.data["devices"]["therm"]["channels"]["1"]["band"]["source"] == "ambient"


def test_station_steady_eight_readings_are_packet_estimates_not_measurement_times():
    items = [e for n in range(1, 5) for e in sensor_entries(n, "internal", "ambient")]
    transport, link = entry("_last_lan_update_epoch_s"), entry("_probe_1_connect", "binary_sensor")
    states = {e.entity_id: ("55" if "internal" in e.unique_id else "95", {}) for e in items}
    states.update({transport.entity_id: ("1000", {}), link.entity_id: ("on", {})})
    hass, m, _ = setup("INT-14-BW", [*items, transport, link], states)
    for e in items:
        hass.states.get(e.entity_id).last_changed = datetime.fromtimestamp(990, timezone.utc)
    m.engine.configure("therm", "1", {"band": {**BAND, "high": 90, "delay": 3}, "armed": True}, 1000, new_dish=True)
    m.engine.configure("therm", "2", {"target": 80, "armed": True, "stall": {"enabled": True, "minutes": 5}}, 1000, new_dish=True)
    # Six minutes at constant core and chamber temperatures; only the packet time advances.
    notices = []
    for now in range(1000, 1361, 30):
        hass.states.get(transport.entity_id).state = str(now)
        readings = m.read()
        notices.extend((now, n["channel"], n["kind"]) for n in m.engine.tick(readings, now)[0])
        snap = m.engine.snapshot(readings, now)["devices"][0]
        for c in snap["channels"].values():
            assert c["fresh"] and (c["temperature"], c["ambient"]) == (55, 95)
            assert c["sensor_freshness_sources"] == {"temperature": "station_packet_estimate", "ambient": "station_packet_estimate"}
            assert all(p["epoch"] == now for p in c["sensor_readings"].values())
    assert (1180, "1", "band_high") in notices and (1300, "2", "stall") in notices
    assert not m.engine.snapshot(m.read(), 1500)["devices"][0]["channels"]["1"]["fresh"]
    point = hass.states.get(items[0].entity_id)
    for epoch in [990, None]:
        point.attributes["temperature_update_epoch"] = epoch
        r = m.read()["therm"]["1"]
        assert r["epoch"] == epoch and r["ambient_epoch"] == 1360
        # Core is stale while the separately monitored ambient remains eligible.
        with pytest.raises(ValueError, match="fresh.*temperature"):
            m.check_dish_readings(
                m.engine.data["devices"]["therm"], "1", {"band": None, "armed": True}, starting=False, guarded=True, now=1360
            )
    del point.attributes["temperature_update_epoch"]
    point.state = "unknown"
    assert m.read()["therm"]["1"]["sensor_readings"]["temperature"] == {"value": None, "epoch": None}
    point.state = "55"
    hass.states.get(link.entity_id).state = "off"
    assert m.read()["therm"]["1"]["sensor_freshness_sources"]["ambient"] == "probe_disconnected"
    hass.states.get(link.entity_id).state = "unavailable"
    r = m.read()["therm"]["1"]
    assert r["ambient_epoch"] is None and r["sensor_freshness_sources"]["ambient"] == "probe_connection_unknown"


@pytest.mark.parametrize(("side", "outside"), [("high", 120), ("low", 70)])
@pytest.mark.parametrize("invalid", ["expired", "recovered", "unavailable"])
def test_chamber_retry_and_delivery_revalidate_ambient_before_any_service(multi, side, outside, invalid):
    hass, m = multi
    chamber = hass.states.get("sensor.renamed_probe_1_ambient_temp")
    chamber.state = str(outside)
    command(m, "start_dish", {"food_sensor": "food_2", "chamber_band": BAND, "target": 75, "armed": True})
    notices, _ = m.engine.tick(m.read(), 1000)
    notice = next(n for n in notices if n["kind"] == f"chamber_{side}")
    identifier = m.enqueue(notice)
    event = m.engine.data["outbox"][identifier]
    output = event["outputs"]["ha"]
    output.update(state="error", attempts=1)
    # A legitimate API retry is accepted while the same excursion is fresh.
    retry = {"notice_id": identifier, "output_id": "ha"}
    asyncio.run(m.command("retry", retry))
    output = event["outputs"]["ha"]
    assert output["state"] == "queued"
    if invalid == "expired":
        chamber.attributes["temperature_update_epoch"] = 700
    elif invalid == "recovered":
        chamber.state = "95"
    else:
        chamber.state = "unavailable"
    output.update(state="error", attempts=1)
    before = deepcopy(event)
    with pytest.raises(ValueError, match="no longer current"):
        asyncio.run(m.command("retry", retry))
    assert event == before
    asyncio.run(m.deliver("persistent_notification.create"))
    assert output["state"] == "cancelled" and output["attempts"] == 1
    hass.services.async_call.assert_not_called()
