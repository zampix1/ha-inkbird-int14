"""Offline contract between the documented INT profiles, native entities and Cook.

The existing multi-sensor discovery suite checks individual point mappings. Here
the oracle for writable entities is the core driver's own registration code.
No entity setter, HA service, radio, Store, timer or delivery path is invoked.
"""

import ast
import csv
import runpy
from pathlib import Path
from types import SimpleNamespace as NS

import pytest
from test_cook_backend import boundary

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "custom_components/inkbird_int14"
PROFILES = runpy.run_path(str(CORE / "models.py"))["MODEL_PROFILES"]
WRITABLE = ("number.", "select.", "button.", "switch.")


def matrix():
    text = (ROOT / "docs/model_profiles.md").read_text(encoding="utf-8")
    section = text.split("## Exposed Profiles", 1)[1].split("\n## ", 1)[0]
    return {
        fields[0].strip("`"): fields[1:]
        for line in section.splitlines()
        if line.startswith("| `")
        for fields in [[x.strip() for x in next(csv.reader([line], delimiter="|"))[1:-1]]]
    }


def test_published_product_matrix_matches_core_geometry_and_support_tiers():
    rows = matrix()
    assert rows.keys() == PROFILES.keys()
    for key, p in PROFILES.items():
        name, probes, expected, mapped, ble, lan, history, status = rows[key]
        assert name.strip("`") == p.app_model
        assert (int(probes), int(expected), int(mapped)) == (
            p.physical_probe_count,
            p.temperature_channel_count,
            p.live_temperature_channel_count,
        ), key
        assert (ble != "no", lan != "no", history != "no") == (p.supports_ble_snapshot, p.supports_lan, p.supports_cloud_history), key
        assert status.split(",")[0].replace(" ", "_") == p.support_status, key
        if p.support_status == "cataloged":
            assert not p.live_temperature_channel_count and p.write_support == "not_supported"
        if key == "int12_bw":
            assert lan == history == "unvalidated"  # Code paths enabled, not verified support.


@pytest.fixture(scope="module")
def native_numbers():
    # As in the Manager harness, run the real definitions with only HA base types
    # substituted. Constructors expose the real IDs, ranges and registry defaults.
    path = CORE / "number.py"
    tree = ast.parse(path.read_text(encoding="utf-8"))
    tree.body = [n for n in tree.body if not isinstance(n, (ast.Import, ast.ImportFrom)) or getattr(n, "module", None) == "__future__"]
    scope = dict(
        NumberEntity=object,
        NumberMode=NS(BOX="box"),
        EntityCategory=NS(CONFIG="config", DIAGNOSTIC="diagnostic"),
        UnitOfTemperature=NS(CELSIUS="C", FAHRENHEIT="F"),
        callback=lambda f: f,
        DOMAIN="inkbird_int14",
        CONF_NAME="name",
        MODEL_INT11S_B="int11s_b",
        MODEL_INT14S_BW="int14s_bw",
    )
    exec(compile(tree, str(path), "exec"), scope)

    def collect(profile):
        runtime = NS(profile=profile, address="fixture")
        entities = []
        job = scope["async_setup_entry"](
            NS(data={"inkbird_int14": {"entry": runtime}}), NS(entry_id="entry", data={"name": "Fixture"}), entities.extend
        )
        # Registration has no awaits or external dependencies; do not start an I/O loop.
        with pytest.raises(StopIteration):
            job.send(None)
        return entities

    return collect


def registered(profile, numbers=(), extra=(), states=None):
    records = {}

    def add(domain, suffix):
        uid = "fixture_" + suffix
        eid = domain + ".renamed_" + suffix
        records[eid] = NS(entity_id=eid, unique_id=uid, platform="inkbird_int14", device_id="station", disabled_by=None)

    for probe in profile.probe_layout:
        for channel in probe.live_temperature_channels:
            add("sensor", f"probe_{probe.index}_{channel.live_entity_key}_temp")
    for n in numbers:
        # Include even opt-in validation entities: enabling one is not Cook authorization.
        add("number", n._attr_unique_id.removeprefix("fixture_"))
    for domain, suffix in extra:
        add(domain, suffix)
    device = NS(model=profile.display_name, name="Fixture", name_by_user=None)
    hass, ns = boundary(states=states, entities=records, devices={"station": device})
    return device, hass, ns


@pytest.mark.parametrize("key", PROFILES)
def test_actual_native_numbers_do_not_promote_a_profile_to_normal_cook_writes(key, native_numbers):
    p = PROFILES[key]
    numbers = native_numbers(p)
    if key == "int14s_bw":
        assert len(numbers) == 4 * p.physical_probe_count
        assert all("_validate_lan_" in n._attr_unique_id and n._attr_entity_registry_enabled_default is False for n in numbers)
    elif key == "int11s_b":
        assert {n._attr_unique_id for n in numbers} == {"fixture_probe_1_target_high_command", "fixture_probe_1_advance_command"}
    elif p.write_support == "not_supported":
        assert not numbers
    else:
        assert any(n._attr_unique_id.endswith("_advance_command") for n in numbers)

    _, hass, ns = registered(p, numbers, [("sensor", "probe_1_internal_temp"), ("button", "request_snapshot")])
    found = ns["discover"](hass)
    if not p.live_temperature_channel_count:
        assert not found
        return
    (d,) = found
    native_controls = {eid for row in d["layout"] for eid in row["control_entities"]}
    if key == "int14_bw":
        advances = {row["prealarm_entity"] for row in d["layout"]}
        assert len(advances) == 4 and advances <= native_controls
        assert all(eid.endswith("_advance_command") for eid in advances)
    else:
        assert not native_controls
        assert all(not row.get("prealarm_entity") for row in d["layout"])
        assert not any(eid.startswith(WRITABLE) for eid in d["inspection"])
    hass.services.async_call.assert_not_called()


@pytest.mark.parametrize("key", ["int14s_bw", "int12e_bw", "int11i_b", "int11s_b"])
def test_read_only_probe_does_not_inherit_stale_hardware_state_claims(key):
    p = PROFILES[key]
    _, hass, ns = registered(
        p,
        extra=[
            ("sensor", "probe_1_target_high_temp"),
            ("sensor", "base_temp"),
            ("binary_sensor", "sound_enabled"),
            ("sensor", "base_battery"),
            ("binary_sensor", "ble_connected"),
        ],
    )
    (d,) = ns["discover"](hass)
    assert "sensor.renamed_base_battery" in d["inspection"]
    assert "binary_sensor.renamed_ble_connected" in d["inspection"]
    exposed = {k for row in d["layout"] if (k := row.get("target_entity"))}
    exposed.update(set(d["inspection"]) & {"binary_sensor.renamed_sound_enabled"})
    if not p.supports_base_temperature:
        exposed.update(set(d["inspection"]) & {"sensor.renamed_base_temp"})
    assert not exposed, f"{key} presents unsupported/stale hardware fields: {sorted(exposed)}"


def test_loss_of_supported_profile_withdraws_cached_device_controls_even_when_old_states_remain(native_numbers):
    p = PROFILES["int14_bw"]
    state_id = "number.renamed_display_light_command"
    device, hass, ns = registered(
        p, native_numbers(p), [("select", "transport_mode"), ("button", "request_snapshot")], {state_id: ("85", {})}
    )
    m = ns["Manager"](hass)
    m.engine.discover(ns["discover"](hass))
    before = m.snapshot()["devices"][0]
    assert any(eid.startswith(WRITABLE) for eid in before["inspection"])
    device.model = "INT-33-BW"
    assert ns["discover"](hass) == []  # Same registry ID, now catalog-only.
    m.engine.discover(ns["discover"](hass))
    assert hass.states.get(state_id).state == "85"
    for cached in m.snapshot()["devices"]:
        assert not cached["layout"]
        controls = [eid for eid in cached.get("inspection", []) if eid.startswith(WRITABLE)]
        assert not controls, f"Archived identity still advertises native controls: {controls}"
    hass.services.async_call.assert_not_called()
