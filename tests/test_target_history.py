"""Replay INT-14-BW target reports against the actual runtime and entity methods."""

import ast
import asyncio
import json
import runpy
from dataclasses import dataclass
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from test_entry_lifecycle import _load_definitions
from test_int12_reconnect import COMPONENT
from test_startup_settings import OLD_P4, P4, TARGETS, ready

T14 = bytes.fromhex("d200d200" * 4 + "0203")


def sensors(r, ns):
    cleanup = runpy.run_path(str(COMPONENT / "entity_cleanup.py"))
    path = COMPONENT / "sensor.py"
    tree = ast.parse(path.read_text(encoding="utf-8"))
    tree.body = [node for node in tree.body if not isinstance(node, ast.ImportFrom) or node.module == "__future__"]
    env = dict(
        ns,
        SensorEntity=object,
        callback=lambda f: f,
        dataclass=dataclass,
        SensorDeviceClass=Mock(),
        SensorStateClass=Mock(),
        UnitOfTemperature=Mock(),
        EntityCategory=Mock(),
        PERCENTAGE="%",
        supported_diagnostic_sensor_keys=cleanup["supported_diagnostic_sensor_keys"],
    )
    exec(compile(tree, str(path), "exec"), env)
    entities = []
    hass = SimpleNamespace(data={ns["DOMAIN"]: {"entry": r}})
    asyncio.run(env["async_setup_entry"](hass, SimpleNamespace(entry_id="entry", data={ns["CONF_NAME"]: "Local"}), entities.extend))
    by_id = {s._attr_unique_id.removeprefix(r.address + "_"): s for s in entities}
    assert len(entities) == len(by_id)
    obsolete = cleanup["obsolete_profile_unique_ids"](r.address, r.profile)
    assert not {s._attr_unique_id for s in entities} & obsolete
    return by_id


class StoreDouble:
    """Keep JSON and delayed saves across simulated runtime restarts."""

    def __init__(self, data=None):
        self.data = data
        self.pending = None
        self.saves = 0

    async def async_load(self):
        return self.data

    def async_delay_save(self, callback, delay):
        assert self.pending is None
        self.pending = callback

    async def async_save(self, data):
        self.saves += 1
        self.pending = None
        self.data = json.loads(json.dumps(data))


def command(runtime, ns):
    env = dict(
        ns,
        NumberEntity=object,
        NumberMode=Mock(),
        NumberDeviceClass=Mock(),
        UnitOfTemperature=Mock(),
        callback=lambda f: f,
        DEGREE_CODE_TO_INDEX={"0a": 5},
    )
    module = _load_definitions("number.py", {"Int14NumberBase", "Int14TargetHighNumber"}, env)
    return module.Int14TargetHighNumber(runtime, "Test", 4)


def test_restart_replays_neither_live_targets_nor_alarms(monkeypatch):
    r, ns, client = ready(monkeypatch)
    store = StoreDouble()
    now = ns["time"].time()
    asyncio.run(r.target_history.async_load(store, now))
    r._notification(ns["WRITE_UUID"], TARGETS + OLD_P4)
    e = sensors(r, ns)
    for i, value in enumerate((194, 201, 199, 194), 1):
        assert e[f"probe_{i}_target_high_temp"].native_value == value
        assert e[f"probe_{i}_last_valid_high"].native_value == value
    c = command(r, ns)
    assert c.native_value == 194 and c.extra_state_attributes["target_status"] == "station"
    assert store.pending and store.saves == 0
    asyncio.run(r.stop())
    assert store.saves == 1
    client.write_gatt_char.assert_not_awaited()

    r, ns, client = ready(monkeypatch)
    asyncio.run(r.target_history.async_load(store, now + 60))
    e = sensors(r, ns)
    c = command(r, ns)
    assert not any("_target_" in key or "_alarm" in key for key in r.data)
    assert not r._settings_seen
    assert c.native_value is None
    assert c.extra_state_attributes["target_status"] == "not_read"
    for i, value in enumerate((194, 201, 199, 194), 1):
        assert e[f"probe_{i}_target_high_temp"].native_value is None
        assert e[f"probe_{i}_last_valid_high"].native_value == value
    ns["time"].time = lambda: now + 120
    r._notification(ns["WRITE_UUID"], TARGETS + P4)
    r._notification(ns["LIVE_UUID"], T14)
    assert e["probe_4_target_high_temp"].native_value is None
    assert e["probe_3_target_high_temp"].native_value == 199
    assert c.native_value is None
    assert c.extra_state_attributes == {
        "target_status": "invalid",
        "target_source": "ble_ff02",
        "target_observed_at": datetime.fromtimestamp(now + 120, timezone.utc).isoformat(),
        "last_valid_mode": "high",
        "last_valid_source": "ble_ff02",
        "last_valid_c": 90,
        "last_valid_f": 194,
        "last_valid_at": datetime.fromtimestamp(now, timezone.utc).isoformat(),
    }
    assert e["probe_4_last_valid_high"].extra_state_attributes["historical"] is True
    assert e["probe_4_last_valid_high"].native_value == 194
    assert "target_4" in r._settings_seen
    client.write_gatt_char.assert_not_awaited()
    r._notification(ns["WRITE_UUID"], OLD_P4)
    assert c.native_value == 194
    assert c.extra_state_attributes["target_observed_at"] == c.extra_state_attributes["last_valid_at"]


def test_empty_p4_not_inferred_from_another_probe_or_a_write(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    r._notification(ns["WRITE_UUID"], TARGETS + P4)
    e = sensors(r, ns)
    assert e["probe_4_last_valid_high"].native_value is None
    r.write_target_high = AsyncMock()
    c = command(r, ns)
    asyncio.run(c.async_set_native_value(194))
    r.write_target_high.assert_awaited_once_with(probe=4, high_tenths=1940, degree_index=0, food_index=-1)
    assert c.native_value is None
    assert "last_valid_f" not in c.extra_state_attributes


@pytest.mark.parametrize(
    "record",
    [
        "090208d7940700000a21",  # unknown mode, plausible temperature
        "09020810940700000a22",  # food index 33
        "09020810fe7f00000a01",  # sentinel
        "090208103f0100000a01",  # below 32 F
        "09020810591600000a01",  # above 572 F
        "090208119407da070a01",  # inverted range
        "090208119407fe7f0a01",  # only one usable bound
    ],
)
def test_corrupt_target_never_drives_controls(monkeypatch, record):
    r, ns, _ = ready(monkeypatch)
    r._notification(ns["WRITE_UUID"], OLD_P4)
    r._notification(ns["WRITE_UUID"], bytes.fromhex(record))
    e = sensors(r, ns)
    assert e["probe_4_last_valid_high"].native_value == 194
    assert e["probe_4_target_high_temp"].native_value is None
    assert command(r, ns).native_value is None


def test_only_exact_reports_and_correct_probe(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    r._notification(ns["LIVE_UUID"], OLD_P4)
    for packet in ("09020910940700000a21", "09020010940700000a21", "0a020810940700000a2100"):
        r._notification(ns["WRITE_UUID"], bytes.fromhex(packet))
    for bad in ("10940700000a2", "10940700000a21ff", "10940700000a21!!", None):
        r.apply_lan_dps({"125": bad})
    assert r.target_history.value(4, "high") is None
    assert not r._settings_seen


def test_lan_range_is_atomic_and_low_only_replaces_both(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    e = sensors(r, ns)
    r.apply_lan_dps({"125": "11581640010000"})
    assert command(r, ns).native_value == 572
    assert e["probe_4_last_valid_high"].native_value == 572
    assert e["probe_4_last_valid_low"].native_value == 32
    assert e["probe_4_last_valid_low"].extra_state_attributes["last_valid_source"] == "lan_dp125"
    r._notification(ns["WRITE_UUID"], P4)
    assert e["probe_4_last_valid_low"].native_value == 32
    assert e["probe_4_last_valid_high"].native_value == 572
    r.apply_lan_dps({"125": "019407c6070000"})
    assert e["probe_4_last_valid_low"].native_value == 199
    assert e["probe_4_last_valid_high"].native_value is None
    assert command(r, ns).native_value is None


def test_cloud_never_becomes_a_station_report_and_does_not_refresh_on_replay(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    now = ns["time"].time()
    e = sensors(r, ns)
    c = command(r, ns)
    for stamp in (None, 0, "bad", now + 1):
        r.apply_cloud_dps({"125": "10940700000a21"}, dateline=stamp)
    assert "last_valid_at" not in c.extra_state_attributes
    r.apply_cloud_dps({"125": "10940700000a21"}, dateline=(now - 100) * 1000)
    assert c.native_value is None and e["probe_4_target_high_temp"].native_value is None
    assert c.extra_state_attributes["last_valid_source"] == "cloud_dp125"
    assert c.extra_state_attributes["last_valid_at"] == datetime.fromtimestamp(now - 100, timezone.utc).isoformat()
    r.apply_lan_dps({"125": "10c60700000a06"})
    for stamp in (now - 100, now):
        r.apply_cloud_dps({"125": "10940700000a21"}, dateline=stamp)
    assert c.native_value == e["probe_4_last_valid_high"].native_value == 199
    assert c.extra_state_attributes["last_valid_source"] == "lan_dp125"


def test_lan_acceptance_is_not_readback(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    r._notification(ns["WRITE_UUID"], OLD_P4)
    r.transport_mode = ns["TRANSPORT_MODE_WIFI_LAN_ONLY"]
    r.lan_config = SimpleNamespace(is_complete=True)
    ns.update(set_lan_dps=Mock(), fetch_lan_dps=Mock())
    r.hass.async_add_executor_job = AsyncMock(side_effect=[{"ok": True}, ({"109": T14.hex()}, {})])
    assert asyncio.run(r.write_target_high(probe=4, high_tenths=2100))
    c = command(r, ns)
    assert c.native_value is None
    assert c.extra_state_attributes["target_status"] == "unconfirmed"
    assert c.extra_state_attributes["last_valid_f"] == 194
    r.apply_lan_dps({"125": "10c60700000a06"})
    assert c.native_value == c.extra_state_attributes["last_valid_f"] == 199
    assert c.extra_state_attributes["target_source"] == "lan_dp125"


@pytest.mark.parametrize("with_report", [False, True])
def test_ble_ack_does_not_update_history_or_hide_actual_readback(monkeypatch, with_report):
    r, ns, client = ready(monkeypatch)
    r._notification(ns["WRITE_UUID"], OLD_P4)

    async def send(payload):
        assert payload[1:3] == bytes((1, 8))
        if with_report:
            r._notification(ns["WRITE_UUID"], bytes.fromhex("09020810c60700000a06"))
        return True

    r._write_command = AsyncMock(side_effect=send)
    if with_report:
        ns["asyncio"] = SimpleNamespace(sleep=AsyncMock())
        r._read_initial_values = AsyncMock()
        assert asyncio.run(r.write_target_high(probe=4, high_tenths=2100))
    else:
        payload = ns["build_target_command"](probe=4, mode="10", high_tenths=2100)
        assert asyncio.run(r.write_ble_command(payload, request_readback=False))
    c = command(r, ns)
    assert c.native_value == (199 if with_report else None)
    assert c.extra_state_attributes["last_valid_f"] == (199 if with_report else 194)
    r._write_command.assert_awaited_once()
    client.write_gatt_char.assert_not_awaited()


def test_delayed_save_and_per_station_isolation(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    store = StoreDouble()
    now = ns["time"].time()
    asyncio.run(r.target_history.async_load(store, now))
    r.apply_lan_dps({"125": "10940700000a21"})
    r._notification(ns["WRITE_UUID"], TARGETS)
    asyncio.run(store.async_save(store.pending()))
    assert set(store.data["probes"]) == {"1", "2", "3", "4"}
    assert store.data["probes"]["4"] == {"epoch": now, "source": "lan_dp125", "mode": "high", "high": 1940}
    r._notification(ns["WRITE_UUID"], P4)
    asyncio.run(r.stop())
    assert store.saves == 1
    other = ns["TargetHistory"]("AA:BB:CC:DD:EE:00")
    asyncio.run(other.async_load(store, now))
    assert other.value(4, "high") is None


@pytest.mark.parametrize(
    "bad",
    [
        {"mode": "invalid"},
        {"mode": "range"},
        {"high": True},
        {"high": 32767},
        {"high": "1940"},
        {"source": "lan_dp122"},
        {"epoch": 9999999999},
        {"epoch": -1},
        {"unrelated": "data"},
    ],
)
def test_bad_entry_does_not_hide_other_probes(monkeypatch, bad):
    r, ns, _ = ready(monkeypatch)
    now = ns["time"].time()
    good = {"mode": "high", "high": 1940, "source": "ble_ff02", "epoch": now}
    store = StoreDouble({"address": r.address, "probes": {"1": good, "4": {**good, **bad}}})
    asyncio.run(r.target_history.async_load(store, now))
    assert r.target_history.value(1, "high") == 194
    assert r.target_history.value(4, "high") is None
    assert r.target_history.confirmed(1) is False
    assert not store.pending


def test_unreadable_store_preserved_live_settings_still_work(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    store = StoreDouble()
    store.async_load = AsyncMock(side_effect=OSError)
    asyncio.run(r.target_history.async_load(store, ns["time"].time()))
    r._notification(ns["WRITE_UUID"], OLD_P4)
    assert command(r, ns).native_value == 194
    asyncio.run(r.stop())
    assert store.saves == 0 and not store.pending


def test_store_key_is_per_config_entry_and_removal_is_scoped():
    store = SimpleNamespace(async_remove=AsyncMock())
    factory = Mock(return_value=store)
    module = _load_definitions("__init__.py", {"_target_store", "async_remove_entry"}, {"Store": factory, "DOMAIN": "inkbird_int14"})
    hass = object()
    asyncio.run(module.async_remove_entry(hass, SimpleNamespace(entry_id="alpha")))
    factory.assert_called_once_with(hass, 1, "inkbird_int14.int14_targets.alpha", atomic_writes=True)
    store.async_remove.assert_awaited_once()


def test_setup_restores_before_platforms_without_suppressing_settings_queries(monkeypatch):
    r, ns, client = ready(monkeypatch)
    r.start = Mock()
    store = StoreDouble(
        {
            "address": r.address,
            "probes": {
                "4": {
                    "epoch": ns["time"].time() - 10,
                    "source": "lan_dp125",
                    "mode": "high",
                    "high": 1940,
                }
            },
        }
    )
    entry = SimpleNamespace(
        entry_id="local",
        data={ns["CONF_ADDRESS"]: r.address, ns["CONF_MODEL"]: "int14_bw"},
        options={ns["CONF_REQUEST_INIT_ON_CONNECT"]: False},
        async_on_unload=Mock(),
        add_update_listener=Mock(),
    )
    hass = SimpleNamespace(data={}, config_entries=SimpleNamespace())

    async def forward(entry, platforms):
        live = hass.data[ns["DOMAIN"]][entry.entry_id]
        assert live.target_history.value(4, "high") == 194
        assert not live.target_history.confirmed(4)
        assert not live._settings_seen
        r.start.assert_not_called()

    hass.config_entries.async_forward_entry_setups = forward
    env = dict(
        ns,
        PLATFORMS=["sensor", "number"],
        Int14Runtime=Mock(return_value=r),
        async_reload_entry=Mock(),
        build_cloud_history_config_from_sources=Mock(),
        build_lan_config_from_sources=Mock(),
        Store=Mock(return_value=store),
        obsolete_profile_unique_ids=Mock(return_value=set()),
        er=SimpleNamespace(async_get=Mock(), async_entries_for_config_entry=Mock(return_value=[])),
        BASE_DIAGNOSTIC_DESCRIPTIONS=[],
    )
    setup = _load_definitions("__init__.py", {"async_setup_entry", "_target_store"}, env)
    assert asyncio.run(setup.async_setup_entry(hass, entry))
    r.start.assert_called_once_with()
    assert not r.request_init_on_connect
    client.write_gatt_char.assert_not_awaited()


def test_store_flush_error_does_not_block_unloading(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    store = StoreDouble()
    asyncio.run(r.target_history.async_load(store, ns["time"].time()))
    store.async_save = AsyncMock(side_effect=OSError)
    r._notification(ns["WRITE_UUID"], OLD_P4)
    asyncio.run(r.stop())
    store.async_save.assert_awaited_once()


def test_history_is_limited_to_the_confirmed_profile(monkeypatch):
    r, ns, _ = ready(monkeypatch)
    r._notification(ns["WRITE_UUID"], OLD_P4)
    r.set_model("int14s_bw")
    assert r.target_history is None
    assert not any("last_valid" in name for name in sensors(r, ns))
    r.set_model("int14_bw")
    assert r.target_history.value(4, "high") is None
