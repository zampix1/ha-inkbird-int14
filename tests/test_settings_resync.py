"""Replay a missed app change across ordinary, disconnected INT-14-BW sessions."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from test_int12_reconnect import _client
from test_startup_settings import OLD_P4, P4, READS, SETTINGS, TARGETS, TIMERS, confirmed, setup
from test_target_history import StoreDouble, command, sensors

P4_40 = bytes.fromhex("09020810100400000a21")
P4_90 = OLD_P4
OTHER = SETTINGS + b"".join(TIMERS)
P4_QUERY = bytes.fromhex("020208")


def test_app_changes_p4_while_ha_is_disconnected(monkeypatch):
    r, ns, _, clock = setup(monkeypatch, "int14_bw")
    ns.update(
        AUTH_CHALLENGE_REQUEST=b"open",
        auth_challenge_from_frame=lambda data: data if data == b"prompt" else None,
        build_auth_response=lambda _: b"answer",
        auth_ack_ok=lambda data: True if data == b"ok" else None,
    )
    r.hass.async_create_task = asyncio.create_task
    store = StoreDouble()
    entities = sensors(r, ns)
    control = command(r, ns)
    station = SimpleNamespace(p4=P4_40, settings=OTHER)
    ff02 = ns["WRITE_UUID"]
    sessions = []
    observed = []
    period = ns["INT14_REFRESH_SECONDS"]
    start = clock.now

    async def connect():
        c = _client()
        char = SimpleNamespace(uuid=ff02, properties=["notify", "write"])
        c.services = [SimpleNamespace(uuid=ns["SERVICE_UUID"], characteristics=[char])]
        sessions.append(c)

        async def subscribe(_, callback):
            c.emit = lambda raw: callback(char, bytearray(raw))

        async def write(uuid, data, *, response):
            if data == b"open":
                c.emit(b"prompt")
            elif data == b"answer":
                c.emit(b"ok")
            elif data == READS[0]:
                c.emit(TARGETS + station.p4)
            elif data == READS[1]:
                c.emit(station.settings)

        c.start_notify = subscribe
        # A cached value on the command characteristic must not substitute for a reply.
        c.read_gatt_char = AsyncMock(side_effect=lambda uuid: P4_40 if uuid == ff02 else None)
        c.write_gatt_char = AsyncMock(side_effect=write)
        return c

    async def between_sessions(_delay):
        assert r._client is None and not sessions[-1].is_connected
        await r.target_history.async_flush()
        observed.append((control.native_value, control.extra_state_attributes, r.data["display_light"]))
        if len(sessions) == 1:
            # Only the simulated station changes. HA receives no notification.
            station.p4 = P4_90
            station.settings = bytes.fromhex("020628") + OTHER[3:]
            clock.now = start + period - 1
        elif len(sessions) == 2:
            clock.now = start + period + 35
        elif len(sessions) == 3:
            await r._recover_int14_settings(sessions[0])  # A previous connection cannot query.
            clock.now += 45
        else:
            raise asyncio.CancelledError

    async def run():
        await r.target_history.async_load(store, ns["time"].time())
        r._connect = connect
        r._listen = AsyncMock()
        r._sleep_or_mode_change = between_sessions
        with pytest.raises(asyncio.CancelledError):
            await r._run()

    asyncio.run(run())
    assert len(sessions) == r._listen.await_count == 4
    for i, client in enumerate(sessions):
        payloads = [call.args[1] for call in client.write_gatt_char.await_args_list]
        assert payloads == [b"open", b"answer"] + (READS if i in (0, 2) else [])
        assert all(call.args[0] == ff02 for call in client.write_gatt_char.await_args_list)
    assert [row[0] for row in observed] == [104, 104, 194, 194]
    assert [row[1]["last_valid_c"] for row in observed] == [40, 40, 90, 90]
    assert [row[2] for row in observed] == [80, 80, 40, 40]
    assert observed[0] == observed[1] and observed[2] == observed[3]
    assert observed[2][1]["target_observed_at"] > observed[0][1]["target_observed_at"]
    assert observed[2][1]["target_status"] == "station"
    assert [entities[f"probe_{i}_target_high_temp"].native_value for i in range(1, 5)] == [194, 201, 199, 194]
    assert store.data["probes"]["4"] == {
        "mode": "high",
        "high": 1940,
        "source": "ble_ff02",
        "epoch": 1700000000 + start + period + 35,
    }
    assert r.data["int14_startup_settings"]["attempts"] == 1
    assert r.data["int14_settings_refresh"] == {
        "round": 1,
        "attempts": 1,
        "last_attempt_epoch_s": store.data["probes"]["4"]["epoch"],
        "missing_replies": [],
        "unrecognized_target_modes": {},
    }


def primed(monkeypatch):
    r, ns, _, clock = setup(monkeypatch, "int14_bw")
    c = _client()
    confirmed(r, c)
    c.write_gatt_char = AsyncMock()
    r._notification(ns["WRITE_UUID"], TARGETS + P4_40 + OTHER)
    asyncio.run(r._recover_int14_settings(c))
    c.write_gatt_char.assert_not_awaited()
    clock.now += ns["INT14_REFRESH_SECONDS"]
    return r, ns, clock, c


def test_missing_reply_only_one_retry_then_next_round(monkeypatch):
    r, ns, clock, c = primed(monkeypatch)
    ff02 = ns["WRITE_UUID"]
    control = command(r, ns)
    initial = control.extra_state_attributes

    async def run():
        await r._recover_int14_settings(c)
        r._notification(ff02, TARGETS + P4_90[:-1])
        assert len(r.data["int14_settings_refresh"]["missing_replies"]) == 12
        r._notification(ff02, TARGETS + OTHER)
        r._notification(ff02, P4_90[:-1])
        assert r.data["int14_settings_refresh"]["missing_replies"] == ["target_4"]
        for _ in range(3):
            clock.now += 45
            await r._recover_int14_settings(c)
        assert [x.args[1] for x in c.write_gatt_char.await_args_list] == [*READS, P4_QUERY]
        assert control.extra_state_attributes == initial
        clock.now += 3600
        await r._recover_int14_settings(c)
        r._notification(ff02, TARGETS + P4_90 + OTHER)
        await r._recover_int14_settings(c)
        assert [x.args[1] for x in c.write_gatt_char.await_args_list] == [*READS, P4_QUERY, *READS]
        assert r.data["int14_settings_refresh"]["round"] == 2
        assert control.native_value == 194

    asyncio.run(run())


def test_exhausted_startup_and_refresh_timeouts_are_not_permanent(monkeypatch):
    r, ns, _, clock = setup(monkeypatch, "int14_bw")
    c = _client()
    confirmed(r, c)
    r._write_command = AsyncMock(side_effect=TimeoutError)

    async def run():
        for expected in (3, 2):
            for _ in range(5):
                await r._recover_int14_settings(c)
            assert [x.args[0] for x in r._write_command.await_args_list] == [READS[0]] * expected
            assert not r._settings_lock.locked()
            r._write_command.reset_mock()
            clock.now += ns["INT14_REFRESH_SECONDS"]
        r._write_command = AsyncMock(return_value=True)
        await r._recover_int14_settings(c)
        r._notification(ns["WRITE_UUID"], TARGETS + P4_90 + OTHER)
        assert [x.args[0] for x in r._write_command.await_args_list] == READS
        assert r.data["int14_startup_settings"]["attempts"] == 3
        assert r.data["int14_settings_refresh"]["missing_replies"] == []
        assert r.data["probe_4_target_high_f_tenths"] == 1940

    asyncio.run(run())


def test_invalid_mode_is_not_a_timeout_or_a_valid_replacement(monkeypatch):
    r, ns, clock, c = primed(monkeypatch)
    control = command(r, ns)
    previous = control.extra_state_attributes["last_valid_at"]

    async def run():
        await r._recover_int14_settings(c)
        r._notification(ns["WRITE_UUID"], TARGETS + P4 + OTHER)
        clock.now += 45
        await r._recover_int14_settings(c)
        assert [x.args[1] for x in c.write_gatt_char.await_args_list] == READS
        assert control.native_value is None
        assert control.extra_state_attributes["last_valid_at"] == previous
        assert control.extra_state_attributes["last_valid_c"] == 40
        assert r.data["int14_settings_refresh"]["unrecognized_target_modes"] == {"4": "d7"}
        assert r.data["int14_startup_settings"]["unrecognized_target_modes"] == {}

    asyncio.run(run())


@pytest.mark.parametrize("event", ["snapshot", "disconnect", "transport", "unconfirmed", "rejected", "timeout", "replaced"])
def test_due_refresh_rechecks_session_and_replies_under_lock(monkeypatch, event):
    r, ns, _, c = primed(monkeypatch)

    async def run():
        async with r._settings_lock:
            task = asyncio.create_task(r._recover_int14_settings(c))
            await asyncio.sleep(0)
            assert not task.done()
            if event == "snapshot":
                r._notification(ns["WRITE_UUID"], TARGETS + P4_90 + OTHER)
            elif event == "disconnect":
                c.is_connected = False
            elif event == "transport":
                r.transport_mode = ns["TRANSPORT_MODE_WIFI_LAN_ONLY"]
            elif event == "unconfirmed":
                r._auth_ack_event.clear()
            elif event == "rejected":
                r.data["ble_auth_ok"] = False
            elif event == "timeout":
                r.data["last_ble_auth_error"] = "auth_ack_timeout"
            else:
                r._client = _client()
        await task
        c.write_gatt_char.assert_not_awaited()
        if event == "snapshot":
            assert r.data["int14_settings_refresh"]["attempts"] == 0
        else:
            assert "int14_settings_refresh" not in r.data

    asyncio.run(run())
