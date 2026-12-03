"""Execute production BLE lifecycle methods with HA/radio boundary doubles.

These tests do not replace a real station/proxy wake-up test.
"""

from __future__ import annotations

import ast
import asyncio
import importlib.util
import logging
import runpy
import sys
import time
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

COMPONENT = Path(__file__).resolve().parents[1] / "custom_components" / "inkbird_int14"


def _runtime(monkeypatch, model="int12_bw"):
    spec = importlib.util.spec_from_file_location("reconnect_models", COMPONENT / "models.py")
    models = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, spec.name, models)
    spec.loader.exec_module(models)
    bluetooth = ModuleType("homeassistant.components.bluetooth")
    bluetooth.async_ble_device_from_address = Mock(return_value=object())
    components = ModuleType("homeassistant.components")
    components.bluetooth = bluetooth
    for name, module in {
        "homeassistant": ModuleType("homeassistant"),
        "homeassistant.components": components,
        "homeassistant.components.bluetooth": bluetooth,
    }.items():
        monkeypatch.setitem(sys.modules, name, module)

    namespace = runpy.run_path(str(COMPONENT / "const.py"))
    namespace.update(vars(models))
    namespace.update(
        asyncio=asyncio,
        time=time,
        logging=logging,
        HomeAssistantError=RuntimeError,
        BleakClient=Mock(),
        BLEDevice=Mock(return_value=object()),
        establish_connection=AsyncMock(),
    )
    tree = ast.parse((COMPONENT / "runtime.py").read_text(encoding="utf-8"))
    tree.body = [node for node in tree.body if not isinstance(node, (ast.Import, ast.ImportFrom))]
    tree.body.insert(0, ast.ImportFrom(module="__future__", names=[ast.alias(name="annotations")], level=0))
    exec(compile(ast.fix_missing_locations(tree), str(COMPONENT / "runtime.py"), "exec"), namespace)
    runtime = namespace["Int14Runtime"](SimpleNamespace(), "AA:BB:CC:DD:EE:FF", "BLE only", model=model)
    return runtime, namespace, bluetooth


def _client():
    client = SimpleNamespace(is_connected=True)

    async def disconnect():
        client.is_connected = False

    client.disconnect = AsyncMock(side_effect=disconnect)
    return client


def test_int12_connect_refreshes_ha_device_and_limits_timeout_retries(monkeypatch):
    async def scenario():
        runtime, ns, bluetooth = _runtime(monkeypatch)
        devices = [object(), object()]
        bluetooth.async_ble_device_from_address.side_effect = devices
        ns["establish_connection"].side_effect = [TimeoutError("redacted backend failure"), _client()]
        with pytest.raises(TimeoutError):
            await runtime._connect()
        assert runtime.data["ble_connect_failure_count"] == 1
        assert runtime.data["ble_last_connect_error"] == "TimeoutError"
        await runtime._connect()
        assert runtime.data["ble_last_connect_error"] is None
        assert bluetooth.async_ble_device_from_address.call_count == 2
        for call, device in zip(ns["establish_connection"].await_args_list, devices, strict=True):
            assert call.args[1] is device
            assert call.kwargs["max_attempts"] == 1
            assert callable(call.kwargs["disconnected_callback"])

    asyncio.run(scenario())


def test_missing_scanner_device_waits_for_real_ha_discovery(monkeypatch):
    async def scenario():
        runtime, ns, bluetooth = _runtime(monkeypatch)
        bluetooth.async_ble_device_from_address.return_value = None
        with pytest.raises(RuntimeError, match="not visible"):
            await runtime._connect()
        ns["BLEDevice"].assert_not_called()
        ns["establish_connection"].assert_not_awaited()
        assert runtime.data["ble_last_connect_error"] == "device_not_seen"
        assert runtime.data["ble_connect_failure_count"] == 1

    asyncio.run(scenario())


@pytest.mark.parametrize("model", ["int12_bw", "int11s_b"])
def test_disconnect_callback_wakes_long_poll_and_old_session_is_isolated(monkeypatch, model):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, model)
        first, second = _client(), _client()
        ns["establish_connection"].side_effect = [first, second]
        await runtime._connect()
        old_callback = ns["establish_connection"].await_args.kwargs["disconnected_callback"]
        await runtime._connect()
        callback = ns["establish_connection"].await_args.kwargs["disconnected_callback"]
        first.is_connected = False
        old_callback(first)
        assert not runtime._ble_disconnected.is_set()
        callback(second)
        assert not runtime._ble_disconnected.is_set()
        runtime.ble_poll_seconds = 300
        runtime._read_values = AsyncMock()
        task = asyncio.create_task(runtime._listen(second))
        await asyncio.sleep(0)
        second.is_connected = False
        callback(second)
        await asyncio.wait_for(task, 0.5)
        runtime._read_values.assert_not_awaited()

    asyncio.run(scenario())


@pytest.mark.parametrize("model", ["int12_bw", "int11s_b"])
def test_continuous_session_polls_without_twenty_second_cutoff(monkeypatch, model):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, model)
        client = _client()
        intervals = []
        calls = []

        async def wait_for(awaitable, timeout):
            if timeout == runtime.ble_poll_seconds:
                intervals.append(timeout)
                awaitable.close()
                raise TimeoutError
            return await awaitable

        async def read_values(actual, uuids):
            assert actual is client
            calls.append(uuids)
            if len(calls) == 4:
                client.is_connected = False

        runtime.ble_poll_seconds = 7
        runtime._read_values = read_values
        ns["asyncio"] = SimpleNamespace(wait_for=wait_for, TimeoutError=TimeoutError)
        await runtime._listen(client)
        assert intervals == [7, 7, 7, 7]
        expected = (ns["LIVE_UUID"], ns["BATTERY_UUID"])
        if model == "int12_bw":
            expected = (ns["LIVE_UUID"], ns["STATE_UUID"], ns["BATTERY_UUID"])
        assert calls == [expected] * 4
        client.disconnect.assert_not_awaited()

    asyncio.run(scenario())


def test_stalled_fallback_read_exits_session_for_recovery(monkeypatch):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch)
        runtime.ble_poll_seconds = 0.001
        ns["CONTINUOUS_GATT_READ_TIMEOUT_SECONDS"] = 0.01
        cancelled = asyncio.Event()

        async def stalled(*args):
            try:
                await asyncio.Event().wait()
            finally:
                cancelled.set()

        runtime._read_values = stalled
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(runtime._listen(_client()), 0.5)
        assert cancelled.is_set()

    asyncio.run(scenario())


def test_loop_recovers_after_failed_connect_without_snapshot(monkeypatch):
    async def scenario():
        runtime, ns, bluetooth = _runtime(monkeypatch)
        client = _client()
        ns["establish_connection"].side_effect = [TimeoutError, client]
        runtime._subscribe = AsyncMock()
        runtime._listen = AsyncMock()
        runtime._request_init_on_client = AsyncMock()
        waits = []

        async def retry(seconds):
            waits.append(seconds)
            if len(waits) == 2:
                raise asyncio.CancelledError

        runtime._sleep_or_mode_change = retry
        with pytest.raises(asyncio.CancelledError):
            await runtime._run()
        assert waits == [10, 5]
        assert bluetooth.async_ble_device_from_address.call_count == 2
        runtime._subscribe.assert_awaited_once_with(client)
        runtime._listen.assert_awaited_once_with(client)
        runtime._request_init_on_client.assert_not_awaited()
        client.disconnect.assert_awaited_once()
        assert runtime._client is None
        assert not runtime._connection_lock.locked()
        assert runtime.data["ble_connection_count"] == 1
        assert runtime.data["ble_connect_failure_count"] == 1

    asyncio.run(scenario())


def test_docked_missing_device_reappears_without_manual_snapshot(monkeypatch):
    async def scenario():
        runtime, ns, bluetooth = _runtime(monkeypatch)
        bluetooth.async_ble_device_from_address.side_effect = [None, None, object()]
        ns["establish_connection"].return_value = _client()
        runtime._subscribe = AsyncMock()
        runtime._listen = AsyncMock()
        waits = []

        async def retry(seconds):
            waits.append(seconds)
            if len(waits) == 3:
                raise asyncio.CancelledError

        runtime._sleep_or_mode_change = retry
        with pytest.raises(asyncio.CancelledError):
            await runtime._run()
        assert waits == [10, 10, 5]
        assert runtime.data["ble_connection_count"] == 1
        assert runtime.data["ble_connect_failure_count"] == 2
        ns["establish_connection"].assert_awaited_once()

    asyncio.run(scenario())


@pytest.mark.parametrize("stage", ["connect", "subscribe", "listen", "backoff"])
def test_cancellation_stops_loop_and_releases_connection_lock(monkeypatch, stage):
    async def scenario():
        runtime, _, _ = _runtime(monkeypatch)
        client = _client()
        runtime._connect = AsyncMock(return_value=client)
        runtime._subscribe = AsyncMock()
        runtime._listen = AsyncMock()
        runtime._sleep_or_mode_change = AsyncMock()
        methods = {"connect": "_connect", "subscribe": "_subscribe", "listen": "_listen", "backoff": "_sleep_or_mode_change"}
        getattr(runtime, methods[stage]).side_effect = asyncio.CancelledError
        with pytest.raises(asyncio.CancelledError):
            await runtime._run()
        assert runtime._client is None
        assert not runtime._connection_lock.locked()
        assert runtime.data["ble_connected"] is False
        assert runtime._connect.await_count == 1
        assert client.disconnect.await_count == (0 if stage == "connect" else 1)

    asyncio.run(scenario())


@pytest.mark.parametrize("stage", ["subscribe", "disconnect"])
@pytest.mark.parametrize("model", ["int12_bw", "int11s_b"])
def test_stalled_setup_or_cleanup_is_bounded_and_retries(monkeypatch, stage, model):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, model)
        client = _client()
        runtime._connect = AsyncMock(return_value=client)
        runtime._subscribe = AsyncMock()
        runtime._listen = AsyncMock()
        runtime._sleep_or_mode_change = AsyncMock(side_effect=asyncio.CancelledError)
        ns["BLE_SESSION_SETUP_TIMEOUT_SECONDS"] = 0.01
        ns["BLE_DISCONNECT_TIMEOUT_SECONDS"] = 0.01
        cancelled = asyncio.Event()

        async def stalled(*args):
            try:
                await asyncio.Event().wait()
            finally:
                cancelled.set()

        if stage == "subscribe":
            runtime._subscribe = stalled
        else:
            client.disconnect.side_effect = stalled
        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(runtime._run(), 0.5)
        assert cancelled.is_set()
        assert runtime._client is None
        assert not runtime._connection_lock.locked()
        assert runtime.data["ble_connected"] is False
        runtime._sleep_or_mode_change.assert_awaited_once_with(10)

    asyncio.run(scenario())


def test_transport_change_stops_active_wait_without_another_read(monkeypatch):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch)
        client = _client()
        ns["establish_connection"].return_value = client
        await runtime._connect()
        callback = ns["establish_connection"].await_args.kwargs["disconnected_callback"]

        async def disconnect():
            client.is_connected = False
            callback(client)

        client.disconnect.side_effect = disconnect
        runtime._client = client
        runtime.ble_poll_seconds = 300
        runtime._read_values = AsyncMock()
        task = asyncio.create_task(runtime._listen(client))
        await asyncio.sleep(0)
        await runtime.set_transport_mode(ns["TRANSPORT_MODE_WIFI_LAN_ONLY"])
        await asyncio.wait_for(task, 0.5)
        runtime._read_values.assert_not_awaited()
        assert not runtime.ble_enabled

    asyncio.run(scenario())


def test_transport_disabled_during_connect_only_runs_bounded_cleanup(monkeypatch):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch)
        client = _client()

        async def connect():
            runtime.transport_mode = ns["TRANSPORT_MODE_WIFI_LAN_ONLY"]
            return client

        runtime._connect = AsyncMock(side_effect=connect)
        runtime._subscribe = AsyncMock()
        runtime._sleep_or_mode_change = AsyncMock(side_effect=asyncio.CancelledError)
        with pytest.raises(asyncio.CancelledError):
            await runtime._run()
        runtime._subscribe.assert_not_awaited()
        client.disconnect.assert_awaited_once()
        assert not runtime._connection_lock.locked()
        assert runtime._client is None

    asyncio.run(scenario())


def test_connection_metrics_are_transition_based_and_private_error_free(monkeypatch):
    runtime, ns, _ = _runtime(monkeypatch)
    ns["time"] = SimpleNamespace(time=Mock(side_effect=[100, 127]))
    runtime._refresh_transport_state = Mock()
    runtime._set_ble_connected(True)
    runtime._set_ble_connected(True)
    runtime._set_ble_connected(False)
    runtime._set_ble_connected(False)
    assert runtime.data["ble_connection_count"] == 1
    assert runtime.data["ble_last_connected_epoch_s"] == 100
    assert runtime.data["ble_last_disconnected_epoch_s"] == 127
    assert runtime.data["ble_last_session_seconds"] == 27


@pytest.mark.parametrize("model, delay", [("int14_bw", 25), ("int14s_bw", 25), ("int12e_bw", 5), ("int11i_b", 5)])
def test_other_models_keep_existing_connect_policy(monkeypatch, model, delay):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, model)
        await runtime._connect()
        assert runtime._ble_reconnect_delay_seconds == delay
        assert ns["establish_connection"].await_args.kwargs == {"max_attempts": 4, "timeout": 20.0}
        assert "ble_last_connect_attempt_epoch_s" not in runtime.data

    asyncio.run(scenario())


def test_int11i_keeps_polling_past_old_session_limit_without_device_commands(monkeypatch):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, "int11i_b")
        client = _client()
        intervals = []
        reads = []

        async def sleep(seconds):
            intervals.append(seconds)

        async def read_values(actual, uuids):
            assert actual is client
            reads.append(uuids)
            if len(reads) == 4:
                client.is_connected = False

        runtime.ble_poll_seconds = 7
        runtime._read_values = read_values
        ns["asyncio"] = SimpleNamespace(sleep=sleep)
        await runtime._listen(client)
        assert intervals == [7] * 4  # 28 seconds: beyond the former 20-second limit.
        assert reads == [(ns["LIVE_UUID"], ns["BATTERY_UUID"])] * 4
        client.disconnect.assert_not_awaited()
        assert runtime.profile.write_support == "not_supported"
        assert runtime.profile.supports_lan is False
        assert runtime.profile.supports_cloud_history is False

    asyncio.run(scenario())


def test_int11i_remote_drop_and_connect_error_use_separate_retry_pauses(monkeypatch):
    async def scenario():
        runtime, _, _ = _runtime(monkeypatch, "int11i_b")
        client = _client()
        runtime._connect = AsyncMock(side_effect=[TimeoutError("test connection failure"), client])
        runtime._subscribe = AsyncMock()
        runtime.request_init_on_connect = False

        async def remote_drop(actual):
            actual.is_connected = False

        pauses = []

        async def pause(seconds):
            pauses.append(seconds)
            if len(pauses) == 2:
                raise asyncio.CancelledError

        runtime._listen = remote_drop
        runtime._sleep_or_mode_change = pause
        with pytest.raises(asyncio.CancelledError):
            await runtime._run()
        assert pauses == [10, 5]
        assert runtime._connect.await_count == 2
        client.disconnect.assert_not_awaited()
        assert runtime._client is None
        assert not runtime._connection_lock.locked()

    asyncio.run(scenario())


def test_int14_still_has_a_timed_session_and_int12e_keeps_existing_reads(monkeypatch):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, "int14_bw")
        clock = Mock(side_effect=[0, 0, 10, 20])
        sleeper = AsyncMock()
        ns["asyncio"] = SimpleNamespace(get_running_loop=lambda: SimpleNamespace(time=clock), sleep=sleeper)
        await runtime._listen(_client())
        assert [call.args[0] for call in sleeper.await_args_list] == [1, 1]

        runtime, ns, _ = _runtime(monkeypatch, "int12e_bw")
        client = _client()

        async def read(*args):
            client.is_connected = False

        runtime._read_values = AsyncMock(side_effect=read)
        ns["asyncio"] = SimpleNamespace(sleep=AsyncMock())
        await runtime._listen(client)
        runtime._read_values.assert_awaited_once_with(client, (ns["LIVE_UUID"], ns["BATTERY_UUID"]))

    asyncio.run(scenario())


def test_int11s_direct_reads_update_temperatures_in_app_order_and_batteries(monkeypatch):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, "int11s_b")
        protocol = runpy.run_path(str(COMPONENT / "protocol.py"))
        ns["parse_multisensor_temperature_payload"] = protocol["parse_multisensor_temperature_payload"]
        ns["parse_int11s_battery_payload"] = protocol["parse_int11s_battery_payload"]
        client = _client()
        client.read_gatt_char = AsyncMock(
            side_effect=[
                bytes.fromhex("2E25 E727 2E25 0327 A128 2E03 28"),
                bytes.fromhex("6264000000"),
                bytes.fromhex("9623 9126 6824 1426 9623 2E03 27"),
                bytes.fromhex("6158000000"),  # Simulated battery change after the captured sample.
                bytes(15),
                bytes(2),
            ]
        )
        client.write_gatt_char = AsyncMock()
        client.start_notify = AsyncMock()
        channels = runtime.profile.probe_layout[0].live_temperature_channels
        assert [channel.live_entity_key for channel in channels] == ["food_1", "food_2", "food_3", "food_4", "ambient"]

        def readings():
            return [runtime.data[f"probe_1_{channel.data_key}_f_tenths"] for channel in channels]

        await runtime._subscribe(client)
        assert readings() == [1040, 1022, 999, 952, 814]
        assert runtime.data["base_temp_f_tenths"] is None
        assert (runtime.data["base_power"], runtime.data["probe_1_battery"]) == (98, 100)
        assert runtime.data["battery_report_quality"] == "fresh"
        await runtime._request_init_on_client(client)
        assert readings() == [911, 987, 975, 932, 814]
        assert (runtime.data["base_power"], runtime.data["probe_1_battery"]) == (97, 88)
        await runtime._request_init_on_client(client)
        assert readings() == [911, 987, 975, 932, 814]
        assert (runtime.data["base_power"], runtime.data["probe_1_battery"]) == (97, 88)

        assert [call.args for call in client.read_gatt_char.await_args_list] == [(ns["LIVE_UUID"],), (ns["BATTERY_UUID"],)] * 3
        client.start_notify.assert_not_awaited()
        client.write_gatt_char.assert_not_awaited()

    asyncio.run(scenario())


def test_int11s_retries_settings_after_a_handshake_failure(monkeypatch):
    async def scenario():
        runtime, _, _ = _runtime(monkeypatch, "int11s_b")
        runtime._client = client = _client()
        runtime.data["int11s_settings_stage"] = "authentication challenge"
        runtime._init_int11s_settings = AsyncMock(side_effect=[TimeoutError(), None])

        await runtime._try_int11s_settings(client)
        assert runtime._int11s_settings_client is None
        assert runtime.data["int11s_settings_error"] == "authentication challenge: TimeoutError"

        await runtime._try_int11s_settings(client)
        runtime._init_int11s_settings.assert_awaited_once_with(client)

        runtime._int11s_next_settings_attempt = asyncio.get_running_loop().time() - 1
        await runtime._try_int11s_settings(client)
        assert runtime._int11s_settings_client is client
        assert runtime.data["int11s_settings_stage"] == "ready"
        assert runtime.data["int11s_settings_error"] is None

    asyncio.run(scenario())


@pytest.mark.parametrize("confirm_timeout", [False, True])
def test_int11s_settings_read_timeout_recovers_without_replaying_write(monkeypatch, confirm_timeout):
    async def scenario():
        runtime, ns, _ = _runtime(monkeypatch, "int11s_b")
        protocol = runpy.run_path(str(COMPONENT / "protocol.py"))
        ns["build_int11s_settings_command"] = protocol["build_int11s_settings_command"]
        runtime._client = runtime._int11s_settings_client = client = _client()
        client.write_gatt_char = AsyncMock()
        client.services = SimpleNamespace(get_characteristic=Mock(return_value=SimpleNamespace(max_write_without_response_size=50)))
        runtime.int11s_food_target_c, runtime.int11s_pre_alert_c = 67.22, 5
        runtime._int11s_next_settings_attempt = asyncio.get_running_loop().time() + 30
        food = bytes.fromhex("020110c43bc43b0a079bf90a6b")
        ambient = bytes.fromhex("021000000000000a079bf90a6b")
        reads = [(food, ambient, 9)] if confirm_timeout else []
        runtime._read_int11s_settings = AsyncMock(side_effect=[*reads, TimeoutError()])
        assert runtime.int11s_settings_available

        with pytest.raises(RuntimeError, match="Could not confirm"):
            await runtime.write_int11s_settings(target_c=35)
        assert not runtime.int11s_settings_available
        assert runtime.int11s_food_target_c is runtime.int11s_pre_alert_c is None
        assert client.write_gatt_char.await_count == int(confirm_timeout)

        async def authenticate_and_read(_client):
            # The case can already have applied the write even when the reply timed out.
            runtime.int11s_food_target_c = 35 if confirm_timeout else 67.22
            runtime.int11s_pre_alert_c = 5

        runtime._init_int11s_settings = AsyncMock(side_effect=authenticate_and_read)
        async with runtime._int11s_settings_lock:
            await runtime._try_int11s_settings(client)
        assert runtime.int11s_settings_available
        runtime._init_int11s_settings.assert_awaited_once_with(client)
        assert client.write_gatt_char.await_count == int(confirm_timeout)

    asyncio.run(scenario())


def test_int11s_manual_snapshot_waits_for_settings_lock(monkeypatch):
    async def scenario():
        runtime, _, _ = _runtime(monkeypatch, "int11s_b")
        runtime._client = client = _client()
        runtime._read_initial_values = AsyncMock()

        async with runtime._int11s_settings_lock:
            snapshot = asyncio.create_task(runtime.request_init())
            await asyncio.sleep(0)
            assert not snapshot.done()
            runtime._read_initial_values.assert_not_awaited()

        await snapshot
        runtime._read_initial_values.assert_awaited_once_with(client)

    asyncio.run(scenario())
