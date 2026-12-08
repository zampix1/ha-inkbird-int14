"""Multi-thermometer cook transactions, explicit probe position and durable timers."""

import asyncio
import json
from copy import deepcopy
from types import SimpleNamespace

import pytest
from test_cook_backend import boundary
from test_cook_sessions import MODULE, Engine, device

START = 1000
PHASE = {
    "name": "Smoke",
    "target": 77,
    "early_delta_c": 7,
    "band": {"mode": "target", "target": 120, "tolerance": 10, "low": 110, "high": 130, "delay": 5, "margin": 2},
}
ROLES = [
    ("station", "1", "reference", "Thick"),
    ("station", "4", "food", "Thin"),
    ("handheld", "3", "food", "Comparison"),
    ("handheld", "2", "chamber", "Grate"),
]


def new_engine():
    e = Engine()
    e.discover([device("station", "int14_bw"), device("handheld"), device("unrelated")])
    return e


def draft(e):
    return {
        "name": "Weekend cook",
        "phase": deepcopy(PHASE),
        "members": [
            {
                "device_id": key,
                "channel": ch,
                "role": role,
                "name": label,
                "expected_session": e.data["devices"][key]["session"],
                "expected_generation": e.data["devices"][key]["channels"][ch]["generation"],
            }
            for key, ch, role, label in ROLES
        ],
    }


def group(e):
    return next(iter(e.groups().values()))


def no_check(*args, **kwargs):
    pass


def start(e):
    e.start_group(draft(e), START, no_check)
    return group(e)


def readings(now, core=60, grate=120, *, core_epoch=None):
    return {
        "station": {"1": {"temperature": core, "epoch": core_epoch or now}, "4": {"temperature": 62, "epoch": now}},
        "handheld": {"2": {"temperature": grate, "epoch": now}, "3": {"temperature": 61, "epoch": now}},
    }


def kinds(e, now, **kwargs):
    return [n["kind"] for n in e.tick(readings(now, **kwargs), now)[0]]


def test_group_start_validates_every_member_without_partially_claiming_devices():
    e = new_engine()
    invalid = draft(e)
    invalid["members"][-1]["channel"] = "1"  # Built-in tip is not an oven source.
    before = deepcopy(e.data)
    with pytest.raises(ValueError):
        e.start_group(invalid, START, no_check)
    assert e.data == before and not e.histories
    g = start(e)
    assert len({m["session"] for m in g["members"]}) == 2
    assert [e.group_probe(m)[1]["armed"] for m in g["members"]] == [True, False, False, True]
    assert all(m["started"] == START for m in g["members"])
    assert len(e.snapshot(readings(START), START)["cook_groups"]) == 1


def test_phase_change_is_all_or_nothing_and_does_not_restart_the_cook():
    e = new_engine()
    g = start(e)
    assert not kinds(e, START)
    ids = list(e.histories)
    rows = {sid: deepcopy(h["samples"]) for sid, h in e.histories.items()}
    before = deepcopy(e.data)
    next_phase = {
        **PHASE,
        "name": "Wrap",
        "target": 95,
        "early_delta_c": 3,
        "band": {**PHASE["band"], "target": 145, "low": 135, "high": 156},
    }
    with pytest.raises(ValueError):
        e.change_group_phase(g, {"phase": next_phase}, START + 60, no_check)
    assert e.data == before and all(e.histories[sid]["samples"] == rows[sid] for sid in ids)
    next_phase["band"]["high"] = 155
    e.change_group_phase(g, {"phase": next_phase}, START + 60, no_check)
    assert list(e.histories) == ids and all(e.histories[sid]["samples"] == rows[sid] for sid in ids)
    assert g["phases"][-1]["name"] == "Wrap"
    assert e.group_probe(g["members"][0])[1]["target"] == 95
    assert e.group_probe(g["members"][-1])[1]["band"]["target"] == 145
    with pytest.raises(ValueError, match="changed"):
        e.checked_group({"group_id": g["id"], "expected_revision": 0})


def test_removed_probe_records_ambient_data_but_does_not_announce_a_false_target():
    e = new_engine()
    g = start(e)
    m = g["members"][0]
    e.mark_probe_position("station", "1", True, START + 5)
    assert not kinds(e, START + 10, core=1.5)
    assert not kinds(e, START + 40, core=90)
    saved = e.histories[m["session"]]["samples"]
    assert [(r["channels"]["1"]["temperature"], r["channels"]["1"]["outside_food"]) for r in saved] == [(1.5, True), (90, True)]
    assert MODULE.sampled_temperature(saved[-1], "1", "temperature") is None
    e.mark_probe_position("station", "1", False, START + 45)
    assert not kinds(e, START + 80, core=90, core_epoch=START + 40)
    assert not kinds(e, START + 85, core=77)
    assert kinds(e, START + 115, core=77) == ["target"]


def test_chamber_loss_warns_once_rearms_on_new_data_and_skips_outdated_delivery():
    e = new_engine()
    start(e)
    assert not kinds(e, START + 10, grate=None)
    assert not kinds(e, START + 99, grate=None)
    notices, _ = e.tick(readings(START + 100, grate=None), START + 100)
    (n,) = notices
    assert n["kind"] == "chamber_offline" and n["channel"] == "2"
    assert e.group_notice_current(n, readings(START + 105, grate=None), START + 105)
    assert "sonda non aggiornata" in MODULE.announcement(n, e.data["devices"]["handheld"], True)
    assert not kinds(e, START + 125, grate=None)
    assert not e.group_notice_current(n, readings(START + 130), START + 130)
    assert not kinds(e, START + 130)
    assert not kinds(e, START + 140, grate=None)
    assert kinds(e, START + 230, grate=None) == ["chamber_offline"]


def test_timers_survive_restart_and_archive_only_assigned_channels():
    e = new_engine()
    g = start(e)
    e.configure("unrelated", "1", {"target": 80, "armed": True}, START)
    e.schedule_group_task(g, {"kind": "check", "minutes": 1, "message": "Check the bark"}, START)
    e.schedule_group_task(g, {"kind": "finish", "minutes": 2}, START)
    assert not kinds(e, START)
    restarted = Engine(json.loads(json.dumps(e.data)))
    restarted.histories = deepcopy(e.histories)
    restored = group(restarted)
    notices, _ = restarted.tick(readings(START + 60), START + 60)
    (notice,) = notices
    assert MODULE.announcement(notice, restarted.data["devices"]["station"], False) == "Check the bark"
    assert not kinds(restarted, START + 65)
    assert not kinds(restarted, START + 120)
    assert restored["ended"] == START + 120 and not restored["tasks"]
    assert len(restored["checkpoints"]) == 1
    assert restarted.data["devices"]["unrelated"]["session"]
    assert all(restarted.data["index"][m["session"]]["ended"] == START + 120 for m in restored["members"])


def test_manager_uses_existing_outputs_and_records_the_phase_action_text():
    hass, ns = boundary()
    ns["time"] = SimpleNamespace(time=lambda: START)
    manager = ns["Manager"](hass)
    manager.engine = new_engine()
    manager.ready = True
    manager.pump = lambda: None
    manager.check_dish_readings = no_check
    manager.read = lambda: readings(START)
    payload = draft(manager.engine)
    payload["phase"]["early_message"] = "Check the bark."
    snap = asyncio.run(manager.command("group_start", payload))
    assert snap["cook_groups"][0]["phases"][0]["early_message"] == "Check the bark."
    (n,) = manager.engine.tick(readings(START + 10, core=70), START + 10)[0]
    identifier = manager.enqueue(n)
    event = manager.engine.data["outbox"][identifier]
    assert event["outputs"]["ha"]["data"]["message"].endswith("Check the bark.")
    hass.services.async_call.assert_not_called()


def poultry_payload(e):
    p = {
        "name": "Faraona e coniglio",
        "dishes": {"1": "Faraona", "2": "Coniglio"},
        "phase": {
            "name": "Cottura",
            "dishes": {"1": {"target": 75, "early_delta_c": 5}, "2": {"target": 75, "early_delta_c": 5}},
            "band": {"low": 105, "high": 190, "delay": 5, "margin": 3},
        },
        "members": [],
    }
    for key, channel, dish_id in (("station", "1", "1"), ("station", "3", "1"), ("station", "4", "2"), ("handheld", "2", None)):
        d = e.data["devices"][key]
        p["members"].append(
            {
                "device_id": key,
                "channel": channel,
                "role": "food" if dish_id else "chamber",
                "name": "Probe " + channel,
                "expected_session": d["session"],
                "expected_generation": d["channels"][channel]["generation"],
                **({"dish_id": dish_id} if dish_id else {}),
            }
        )
    return p


def poultry_readings(at, main, second, rabbit, second_epoch=None):
    return {
        "station": {
            ch: {"temperature": value, "epoch": second_epoch if ch == "3" and second_epoch is not None else at}
            for ch, value in (("1", main), ("3", second), ("4", rabbit))
        },
        "handheld": {"2": {"temperature": 178, "epoch": at}},
    }


def test_shared_chamber_and_minimum_for_each_preparation():
    e = new_engine()
    e.start_group(poultry_payload(e), START, no_check)
    g = group(e)

    def frame(offset, p1, p3, p4, second_epoch=None):
        at = START + offset
        current = poultry_readings(at, p1, p3, p4, second_epoch)
        return e.tick(current, at)[0], e.snapshot(current, at)["cook_groups"][0]["dishes"]

    assert not frame(0, 70, 68, 66)[0]
    alerts, _ = frame(10, 70, 70, 66)
    assert [(n["kind"], n["dish_id"], n["temperature"]) for n in alerts] == [("preparation_early", "1", 70)]
    alerts, dishes = frame(20, 75, 74, 70)
    assert [(n["kind"], n["dish_id"]) for n in alerts] == [("preparation_early", "2")]
    assert dishes["1"]["minimum"] == 74 and dishes["1"]["status"] == "tracking"
    alerts, dishes = frame(30, 75, 90, 74, second_epoch=START - 130)
    assert not alerts and dishes["1"]["status"] == "waiting" and dishes["1"]["fresh_count"] == 1
    assert not frame(40, 75, 75, 74)[0]
    assert frame(55, 75, 75, 74)[1]["1"]["status"] == "confirming"
    alerts, dishes = frame(70, 76, 75, 74)
    (n,) = alerts
    assert (n["kind"], n["dish_id"], n["channel"], n["temperature"], n["probe_count"]) == ("preparation_target", "1", "3", 75, 2)
    assert "tutte le sonde assegnate" in MODULE.announcement(n, e.data["devices"]["station"], True)
    assert dishes["1"]["status"] == "reached" and dishes["2"]["status"] == "tracking"
    assert not frame(80, 77, 75, 75)[0]
    assert not e.group_notice_current(n, poultry_readings(START + 81, 77, None, 75), START + 81)
    assert frame(85, 77, None, 75)[1]["1"]["status"] == "waiting"
    assert [(n["kind"], n["dish_id"]) for n in frame(110, 77, 76, 76)[0]] == [("preparation_target", "2")]
    assert not frame(115, 77, 76, 76)[0]
    assert len({m["session"] for m in g["members"]}) == 2
    assert all(not e.group_probe(m)[1]["armed"] for m in g["members"] if m["role"] == "food")


def test_preparation_close_on_same_station_keeps_other_meat_and_grate_open():
    e = new_engine()
    e.start_group(poultry_payload(e), START, no_check)
    g = group(e)
    station_sid = e.data["devices"]["station"]["session"]
    chamber_sid = e.data["devices"]["handheld"]["session"]
    e.tick(poultry_readings(START + 1, 69, 68, 68), START + 1)
    e.finish_preparation(g, "1", START + 60)
    assert g["dishes"]["1"]["ended"] == START + 60 and g["dishes"]["2"]["ended"] is None
    assert e.data["devices"]["station"]["session"] == station_sid and e.data["devices"]["handheld"]["session"] == chamber_sid
    assert {d["channel"] for d in e.data["index"][station_sid]["dishes"]} == {"1", "3"}
    assert e.group_probe(g["members"][2])[1]["started"] == START
    assert e.group_probe(g["members"][3])[1]["armed"]
    phase = {"name": "Rabbit only", "dishes": {"2": {"target": 78}}, "band": {"low": 135, "high": 180, "delay": 5, "margin": 3}}
    e.change_group_phase(g, {"phase": phase}, START + 70, no_check)
    assert e.group_probe(g["members"][2])[1]["target"] == 78
    assert {d["target"] for d in e.data["index"][station_sid]["dishes"]} == {75}
    e.finish_preparation(g, "2", START + 120)
    assert e.data["index"][station_sid]["ended"] == START + 120 and e.data["index"][chamber_sid]["ended"] is None
    assert g["ended"] is None
    e.finish_group(g, START + 125)
    assert g["ended"] == START + 125 and e.data["index"][chamber_sid]["ended"] == START + 125
    assert len(e.histories[station_sid]["samples"]) == 1


def test_bad_preparation_targets_do_not_partly_change_others_or_the_chamber():
    e = new_engine()
    p = poultry_payload(e)
    p["phase"]["dishes"]["2"]["target"] = 101
    before = deepcopy(e.data)
    with pytest.raises(ValueError):
        e.start_group(p, START, no_check)
    assert e.data == before and not e.histories
    e.start_group(poultry_payload(e), START, no_check)
    g = group(e)
    p["phase"]["band"]["high"] = 200
    before = deepcopy(e.data)
    with pytest.raises(ValueError):
        e.change_group_phase(g, p, START + 60, no_check)
    assert e.data == before


def test_removed_probe_requires_a_measurement_after_reinsertion_for_the_group():
    e = new_engine()
    e.start_group(poultry_payload(e), START, no_check)
    g = group(e)
    e.mark_probe_position("station", "3", True, START + 1)
    assert not e.tick(poultry_readings(START + 5, 76, 76, 66), START + 5)[0]
    e.mark_probe_position("station", "3", False, START + 10)
    n, _ = e.tick(poultry_readings(START + 20, 76, 76, 66, second_epoch=START + 5), START + 20)
    assert not n and not g["dishes"]["1"].get("reached")
    assert not e.tick(poultry_readings(START + 35, 76, 76, 66), START + 35)[0]
    assert [n["kind"] for n in e.tick(poultry_readings(START + 65, 76, 76, 66), START + 65)[0]] == ["preparation_target"]


def test_preparation_alert_is_routed_once_using_the_dish_name_and_not_the_probe_name():
    states = {
        "input_select.bbq_language": ("Italiano", {}),
        "input_boolean.bbq_tts_alerts": ("on", {}),
        "input_boolean.bbq_tv_alerts": ("on", {}),
        "input_select.bbq_tts_engine": ("Alexa (native)", {}),
        "input_select.bbq_tts_speaker": ("media_player.echo", {}),
        "input_text.bbq_tv_notify_service": ("g5_test", {}),
        "input_text.bbq_tv_entity": ("media_player.g5", {}),
    }
    echo = SimpleNamespace(entity_id="media_player.echo", platform="alexa_media")
    hass, ns = boundary(states, {"echo": echo})
    ns["time"] = SimpleNamespace(time=lambda: START)
    m = ns["Manager"](hass)
    m.engine = new_engine()
    m.ready = True
    m.pump = lambda: None
    m.check_dish_readings = no_check
    m.read = lambda: poultry_readings(START, 69, 68, 66)
    asyncio.run(m.command("group_start", poultry_payload(m.engine)))
    (early,) = m.engine.tick(poultry_readings(START, 75, 74, 66), START)[0]
    assert early["kind"] == "preparation_early" and early["temperature"] == 74
    assert not m.engine.tick(poultry_readings(START + 30, 75, 75, 66), START + 30)[0]
    (notice,) = m.engine.tick(poultry_readings(START + 60, 75, 75, 66), START + 60)[0]
    event = m.engine.data["outbox"][m.enqueue(notice)]
    assert set(event["outputs"]) == {"ha", "tv", "echo:media_player.echo"}
    for key in ("tv", "echo:media_player.echo"):
        assert event["outputs"][key]["data"]["message"] == (
            "Faraona: obiettivo di 75 gradi rilevato su tutte le sonde assegnate. Verifica la cottura."
        )
    hass.services.async_call.assert_not_called()


def test_optional_probe_alerts_are_distinct_and_coincident_group_alerts_win():
    e = new_engine()
    payload = poultry_payload(e)
    for rule in payload["phase"]["dishes"].values():
        rule["probe_alerts"] = True
    e.start_group(payload, START, no_check)
    assert not e.data["devices"]["station"]["channels"]["4"]["armed"]  # The rabbit has just one probe.

    def frame(t, p1, p3, p4=66):
        return e.tick(poultry_readings(START + t, p1, p3, p4), START + t)[0]

    (early,) = frame(0, 70, 68)
    assert early["kind"] == "early" and early["channel"] == "1"
    assert MODULE.announcement(early, e.data["devices"]["station"], True).startswith("Faraona, sonda 1:")
    assert [n["kind"] for n in frame(5, 70, 70)] == ["preparation_early"]
    assert not frame(10, 75, 74)
    (target,) = frame(40, 75, 74)
    assert target["kind"] == "target" and target["channel"] == "1"
    assert "Faraona, sonda 1 ha raggiunto 75 gradi" in MODULE.announcement(target, e.data["devices"]["station"], True)
    assert not frame(45, 76, 75)
    assert [n["kind"] for n in frame(75, 77, 75)] == ["preparation_target"]
    assert [n["kind"] for n in frame(80, 77, 75, 70)] == ["preparation_early"]
    assert not frame(85, 77, 75, 75)
    assert [n["kind"] for n in frame(115, 77, 75, 75)] == ["preparation_target"]
