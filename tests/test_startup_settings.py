"""Replay INT-14-BW settings, without opening a radio or invoking setting commands."""

import asyncio
import runpy
import sys
from types import ModuleType, SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from test_int12_reconnect import COMPONENT, _client, _runtime

TARGETS = bytes.fromhex("02044309020110940700000a0609020210da0700000a0609020410c60700000a06")
P4 = bytes.fromhex("090208d74f38d37d34d3")
OLD_P4 = bytes.fromhex("09020810940700000a21")
SETTINGS = bytes.fromhex("020650020c1106240f00121212")
TIMERS = [bytes((10, 0x26, mask)) + bytes(8) for mask in (1, 2, 4, 8)]
READS = [bytes.fromhex("0104020201020202020204020208"), bytes.fromhex("0106010c0124022601022602022604022608")]


def setup(monkeypatch, model):
    r, ns, bt = _runtime(monkeypatch, model)
    for name in ("protocol", "auth"):
        ns.update({k: v for k, v in runpy.run_path(str(COMPONENT / f"{name}.py")).items() if not k.startswith("__")})
    clock = SimpleNamespace(now=1000)
    ns["time"] = SimpleNamespace(time=lambda: 1700000000 + clock.now, monotonic=lambda: clock.now)
    core = ModuleType("homeassistant.core")
    core.callback = lambda f: f
    monkeypatch.setitem(sys.modules, "homeassistant.core", core)
    return r, ns, bt, clock


def confirmed(r, client):
    r._client = client
    r._auth_ack_event.set()
    r.data["ble_auth_ok"] = True


def ready(monkeypatch):
    r, ns, _, _ = setup(monkeypatch, "int14_bw")
    client = _client()
    client.write_gatt_char = AsyncMock()
    confirmed(r, client)
    return r, ns, client


def test_replay_settings_and_invalid_probe_is_not_a_missing_reply(monkeypatch):
    r, ns, c = ready(monkeypatch)
    ff02 = ns["WRITE_UUID"]
    sent = []

    async def send(uuid, chunk, *, response):
        assert uuid == ff02 and response is True
        sent.append(chunk)
        assert r._settings_lock.locked()
        if len(sent) == 1:
            r._notification(ff02, TARGETS + P4)
        else:
            r._notification(ff02, SETTINGS + b"".join(TIMERS))

    c.write_gatt_char.side_effect = send

    async def run():
        await r._recover_int14_settings(c)
        await r._recover_int14_settings(c)
        assert sent == READS
        assert all(len(chunk) <= 18 for chunk in sent)
        assert r.data["int14_startup_settings"] == {
            "attempts": 1,
            "missing_replies": [],
            "unrecognized_target_modes": {"4": "d7"},
        }
        assert r.data["probe_3_target_high_f_tenths"] == 1990
        assert r.data["probe_4_target_mode"] == "unknown"
        assert r.data["probe_4_target_high_f_tenths"] == 14415
        assert r.data["probe_4_advance_value"] == 18
        assert "probe_4_internal_update_epoch" not in r.data
        r._notification(ff02, OLD_P4)
        assert r.data["probe_4_target_mode"] == "high"
        assert r.data["probe_4_target_high_f_tenths"] == 1940
        assert r.data["int14_startup_settings"]["unrecognized_target_modes"] == {}

    asyncio.run(run())


def test_retry_missing_queries_only_and_timer_is_not_a_state_packet(monkeypatch):
    r, ns, c = ready(monkeypatch)
    ff02 = ns["WRITE_UUID"]
    r._notification(ff02, TARGETS + SETTINGS + b"".join(TIMERS[:-1]))
    r._notification(ff02, P4[:-1])  # Incomplete.
    r.data["probe_1_connect"] = True

    async def run():
        await r._recover_int14_settings(c)
        assert [x.args[1] for x in c.write_gatt_char.await_args_list] == [bytes.fromhex("020208"), bytes.fromhex("022608")]
        r._notification(ff02, TIMERS[-1])
        assert r.data["probe_1_connect"] is True
        assert r.data["int14_startup_settings"]["missing_replies"] == ["target_4"]
        r._notification(ff02, P4)
        await r._recover_int14_settings(c)
        assert c.write_gatt_char.await_count == 2

    asyncio.run(run())


def test_timeout_limited_and_stale_clients_cannot_query(monkeypatch):
    r, _, c = ready(monkeypatch)
    r._write_command = AsyncMock(side_effect=TimeoutError)

    async def run():
        await r._recover_int14_settings(_client())
        r.data["ble_auth_ok"] = False
        await r._recover_int14_settings(c)
        r._write_command.assert_not_awaited()
        confirmed(r, c)
        for _ in range(5):
            await r._recover_int14_settings(c)
        assert r._write_command.await_count == 3
        assert not r._settings_lock.locked()

    asyncio.run(run())


def test_transport_change_during_recovery_stops_next_query(monkeypatch):
    r, ns, c = ready(monkeypatch)

    async def send(chunk):
        r.transport_mode = ns["TRANSPORT_MODE_WIFI_LAN_ONLY"]
        return True

    r._write_command = AsyncMock(side_effect=send)
    asyncio.run(r._recover_int14_settings(c))
    r._write_command.assert_awaited_once_with(READS[0])


def test_manual_snapshot_finishes_first_and_startup_does_not_duplicate(monkeypatch):
    r, ns, c = ready(monkeypatch)

    async def run():
        async with r._settings_lock:
            recovery = asyncio.create_task(r._recover_int14_settings(c))
            await asyncio.sleep(0)
            assert not recovery.done()
            r._notification(ns["WRITE_UUID"], TARGETS + OLD_P4 + SETTINGS + b"".join(TIMERS))
        await recovery
        c.write_gatt_char.assert_not_awaited()

    asyncio.run(run())


@pytest.mark.parametrize("model,always,auto", [("int14_bw", False, True), ("int14_bw", True, False), ("int14s_bw", False, False)])
def test_polling_entry_point_and_existing_option(monkeypatch, model, always, auto):
    r, _, _, _ = setup(monkeypatch, model)
    c = _client()
    confirmed(r, c)
    r.request_init_on_connect = always
    r._connect = AsyncMock(return_value=c)
    r._subscribe = AsyncMock()
    r._listen = AsyncMock()
    r._request_init_on_client = AsyncMock()
    r._recover_int14_settings = AsyncMock()
    r._sleep_or_mode_change = AsyncMock(side_effect=asyncio.CancelledError)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(r._run())
    assert r._recover_int14_settings.await_count == int(auto)
    assert r._request_init_on_client.await_count == int(always)
    r._listen.assert_awaited_once_with(c)
