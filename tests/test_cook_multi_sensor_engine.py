"""Offline grouped-probe contracts: distinct physical readings, alert lanes and archives."""

import json
from copy import deepcopy

import pytest
from test_cook_sessions import MODULE, Engine, device


def descriptor(*ids):
    d = device("multi", "int14s_bw")
    d["name"] = "Workshop Station"
    d["layout"] = [
        {
            **d["layout"][0],
            "name": "Physical A",
            "temperature_sensors": [
                {"id": sid, "group": "ambient" if sid == "ambient" else "food", "entity": f"sensor.{sid}"} for sid in ids
            ],
        }
    ]
    return d


ALL = ("food_1", "food_2", "food_3", "food_4", "ambient")
RANGE = {"source": "ambient", "low": 80, "high": 120, "delay": 0, "margin": 2}


def engine(*ids):
    e = Engine()
    e.discover([descriptor(*(ids or ALL))])
    return e


def cfg(e):
    return e.data["devices"]["multi"]["channels"]["1"]


def dish(e, **settings):
    e.configure("multi", "1", {"name": "Steak", "target": 54, "armed": True, **settings}, 1000, "Dinner", new_dish=True)


def patch(e, now, **settings):
    e.configure("multi", "1", settings, now)


def readings(now, **points):
    def point(v):
        value, epoch = v if isinstance(v, tuple) else (v, now)
        return {"value": value, "epoch": epoch}

    # Flat aliases deliberately contradict the real selected points.
    return {
        "multi": {
            "1": {
                "temperature": 210,
                "epoch": now,
                "ambient": -5,
                "ambient_epoch": now,
                "sensor_readings": {sid: point(v) for sid, v in points.items()},
            }
        }
    }


def tick(e, now, **points):
    return e.tick(readings(now, **points), now)[0]


def kinds(notices):
    return [n["kind"] for n in notices]


def test_sensor_freshness_and_simultaneous_early_chamber_and_target():
    e = engine()
    dish(e, food_sensor="food_3", chamber_band=RANGE, early_delta_c=5)
    assert not tick(e, 1000, food_1=200, food_2=54, food_4=90, ambient=(150, 500))
    (high,) = tick(e, 1001, food_3=(60, 700), ambient=121)
    assert (high["kind"], high["temperature"], high["target"], high["sensor"]) == ("chamber_high", 121, 120, "ambient")
    assert not tick(e, 1002, food_3=47, ambient=119)
    (early,) = tick(e, 1003, food_3=49, ambient=(50, 700))
    assert (early["kind"], early["temperature"], early["food_sensor"]) == ("early", 49, "food_3")
    assert not tick(e, 1004, food_3=54, ambient=100)
    target, low = tick(e, 1034, food_3=54, ambient=79)
    assert (target["kind"], target["temperature"], low["kind"], low["temperature"]) == ("target", 54, "chamber_low", 79)
    assert not tick(e, 1040, food_3=55, ambient=78)
    raw = readings(1041, food_1=200, food_3=(48, 700), ambient=121)
    snap = e.snapshot(raw, 1041)
    c = snap["devices"][0]["channels"]["1"]
    assert snap["capabilities"]["grouped_probe_sensors"] is True
    assert (c["food_sensor"], c["temperature"], c["epoch"], c["fresh"]) == ("food_3", 48, 700, False)
    assert c["ambient"] == 121 and c["ambient_epoch"] == 1041
    assert "camera di cottura" in MODULE.announcement(high, e.data["devices"]["multi"], True)
    assert "chamber below minimum" in MODULE.announcement(low, e.data["devices"]["multi"], False)


def test_chamber_queue_pending_and_latch_are_independent_from_food():
    e = engine()
    dish(e, early_delta_c=5, chamber_band={**RANGE, "delay": 1})
    assert not tick(e, 1000, food_1=45, ambient=125)
    patch(e, 1030, target=55, food_sensor="food_4")
    early, high = tick(e, 1060, food_4=50, ambient=125)
    assert kinds([early, high]) == ["early", "chamber_high"]

    def queue(n):
        eid = e.enqueue(n, {"mobile": {"state": "queued"}, "tv": {"state": "unknown"}}, 1060)
        return e.data["outbox"][eid]

    heart, chamber = queue(early), queue(high)
    assert cfg(e)["last_notice"] == heart["id"] and cfg(e)["chamber_notice_id"] == chamber["id"]
    assert not e.early_deliverable(heart, readings(1061, food_1=52), 1061)
    assert e.early_deliverable(heart, readings(1061, food_4=52), 1061)
    assert not e.chamber_deliverable(chamber, readings(1061, food_1=160, ambient=(125, 800)), 1061)
    patch(e, 1062, target=56)
    assert heart["outputs"]["mobile"]["state"] == "cancelled" and chamber["outputs"]["mobile"]["state"] == "queued"
    assert e.chamber_deliverable(chamber, readings(1062, ambient=125), 1062)
    e.retry(chamber["id"], "tv")  # Core generation changed, chamber rule did not.
    (early2,) = tick(e, 1063, food_4=52, ambient=125)
    heart2 = queue(early2)
    food_generation = cfg(e)["generation"]
    patch(e, 1064, chamber_band={**RANGE, "high": 130})
    assert cfg(e)["generation"] == food_generation and cfg(e)["early_state"] == "sent"
    assert heart2["outputs"]["mobile"]["state"] == "queued" and chamber["outputs"]["mobile"]["state"] == "cancelled"
    with pytest.raises(ValueError):
        e.retry(chamber["id"])
    (newer,) = tick(e, 1065, food_4=52, ambient=135)
    current = queue(newer)
    assert not tick(e, 1066, food_4=52, ambient=100)
    assert not e.chamber_notice_current(current) and current["outputs"]["mobile"]["state"] == "cancelled"
    patch(e, 1067, chamber_band=None)
    assert not tick(e, 1068, food_4=52, ambient=150)
    patch(e, 1069, chamber_band=RANGE, armed=False)
    assert not tick(e, 1070, food_4=80, ambient=175)


def test_sample_all_points_without_mixing_stall_rate_or_graphs_after_selection():
    e = engine()
    dish(e, food_sensor="food_2", target=95, stall={"enabled": True, "min_temp": 40, "minutes": 5, "rate": 1})
    for i in range(24):
        now = 1000 + i * 30
        notices = tick(e, now, food_1=50, food_2=60 + i, food_3=90, food_4=45, ambient=100)
        assert not notices  # A stable sibling cannot generate a stall for a rising food_2.
    snap = e.snapshot(readings(now, food_2=83), now)["devices"][0]
    assert snap["channels"]["1"]["rate"] == pytest.approx(120)
    hist = e.histories[e.data["devices"]["multi"]["session"]]
    point = hist["samples"][0]["channels"]["1"]
    assert point["food_sensor"] == "food_2" and point["temperature"] == 60 and set(point["sensor_readings"]) == set(ALL)
    assert point["sensor_readings"]["food_4"] == {"value": 45, "epoch": 1000}
    patch(e, now, food_sensor="food_4")
    snap = e.snapshot(readings(now, food_4=45), now)["devices"][0]
    assert snap["channels"]["1"]["rate"] == 0
    assert all(s["channels"]["1"]["temperature"] == 45 for s in snap["recent"])
    assert point["temperature"] == 60  # Projection never changes the original archive.
    for i in range(12):
        ns = tick(e, now + i * 30, food_4=45, food_1=70 + i)
        assert kinds(ns) == (["stall"] if i == 10 else [])
    for t in (2200, 2230):
        tick(e, t, food_1=42)  # Only an unselected point is online; still archive it.
        p = hist["samples"][-1]
        assert p["at"] == t and p["channels"]["1"]["temperature"] is None
        assert p["channels"]["1"]["sensor_readings"]["food_1"]["value"] == 42


def test_legacy_named_sensor_stays_pinned_and_never_uses_flat_or_another_sensor():
    e = engine("food_2", "food_1", "ambient")
    dish(e, food_sensor="food_2", early_delta_c=5)
    assert cfg(e)["food_sensor"] == "food_2"
    e.discover([descriptor("food_1", "food_2", "ambient")])
    assert cfg(e)["food_sensor"] == "food_2"
    assert not e.tick({"multi": {"1": {"temperature": 52, "epoch": 1001}}}, 1001)[0]
    e.discover([descriptor("food_1", "ambient")])
    assert not tick(e, 1002, food_1=52, food_2=52, ambient=150)
    e.discover([descriptor("food_1", "food_2", "ambient")])
    assert kinds(tick(e, 1003, food_2=52, ambient=150)) == ["early"]  # Camera was never enabled.


@pytest.mark.parametrize(
    "settings",
    [
        {"food_sensor": "ambient"},
        {"food_sensor": "food_3"},
        {"food_sensor": "temperature"},
        {"food_sensor": []},
        {"chamber_band": {**RANGE, "source": "temperature"}},
        {"band": RANGE, "chamber_band": RANGE},
        {"chamber_band": {**RANGE, "mode": "target", "target": 100, "tolerance": 21}},
        {"chamber_band": {**RANGE, "mode": "target", "target": float("inf"), "tolerance": 20}},
        {"chamber_band": {**RANGE, "mode": "target", "target": 100, "tolerance": True}},
        {"chamber_band": {**RANGE, "mode": "target", "target": 100, "tolerance": 0}},
    ],
)
def test_reject_unsupported_selections_atomically(settings):
    e = engine("food_1", "ambient")
    before = deepcopy(e.data)
    with pytest.raises(ValueError):
        dish(e, **settings)
    assert e.data == before and not e.histories


def test_target_mode_survives_reload_and_archival_no_latch_replay():
    e = engine()
    rule = {**RANGE, "mode": "target", "target": 100.1, "tolerance": 20.1, "high": 120.2}
    dish(e, chamber_band=rule)
    assert kinds(tick(e, 1000, food_1=40, ambient=121)) == ["chamber_high"]
    restored = Engine(json.loads(json.dumps(e.data)))
    restored.histories = deepcopy(e.histories)
    assert cfg(restored)["chamber_band"] == rule
    assert not tick(restored, 1001, food_1=41, ambient=130)
    sid = restored.finish("multi", 1002)
    assert restored.histories[sid]["summary"]["dishes"][0]["chamber_band"] == rule
    assert not cfg(restored).get("chamber_band")


def test_equivalent_chamber_modes_keep_pending_clock_then_latch_and_notice_identity():
    e = engine()
    limits = {**RANGE, "delay": 1}
    target_mode = {**limits, "mode": "target", "target": 100, "tolerance": 20}
    dish(e, chamber_band=limits)
    assert not tick(e, 1000, ambient=130)
    patch(e, 1040, chamber_band=target_mode)
    (notice,) = tick(e, 1060, ambient=130)
    eid = e.enqueue(notice, {"mobile": {"state": "queued"}}, 1060)
    patch(e, 1061, chamber_band=limits)
    assert cfg(e)["chamber_notice_id"] == eid and cfg(e)["chamber_state"] == "high"
    assert e.chamber_deliverable(e.data["outbox"][eid], readings(1062, ambient=130), 1062)
    assert not tick(e, 1130, ambient=130)
    assert not tick(e, 1131, food_1=45, ambient=(130, 800))
    assert e.data["outbox"][eid]["outputs"]["mobile"]["state"] == "cancelled"
    assert cfg(e)["chamber_state"] == "high"


def test_legacy_flat_and_band_only_continue_to_work_and_no_implicit_migration():
    e = Engine()
    flat = device("multi", "int14_bw")
    e.discover([flat])
    dish(e, food_sensor="temperature", early_delta_c=5)
    (n,) = e.tick({"multi": {"1": {"epoch": 1000, "temperature": 49, "ambient": 150}}}, 1000)[0]
    assert n["kind"] == "early"
    assert not cfg(e).get("chamber_band")
    with pytest.raises(ValueError):
        patch(e, 1001, chamber_band=RANGE)  # No declared ambient entity.
    with pytest.raises(ValueError, match="chamber sensor"):
        patch(e, 1002, band=RANGE)
    flat["layout"][0]["ambient_entity"] = "sensor.registered_head"
    e.discover([flat])
    patch(e, 1002, band=RANGE)
    flat_reading = {"epoch": 1002, "temperature": 49, "ambient": 150}
    assert not e.tick({"multi": {"1": flat_reading}}, 1002)[0]  # Food epoch does not timestamp the head.
    assert kinds(e.tick({"multi": {"1": {**flat_reading, "ambient_epoch": 1002}}}, 1002)[0]) == ["band_high"]
    grouped = engine("ambient", "food_4")
    dish(grouped, band=RANGE, target=0)
    assert kinds(tick(grouped, 1000, food_4=200, ambient=75)) == ["band_low"]


def test_upgrading_live_flat_configuration_never_relabels_an_unknown_history_point():
    e = Engine()
    e.discover([device("multi", "int14_bw")])
    dish(e, early_delta_c=5, rest_minutes=12)
    sid = e.data["devices"]["multi"]["session"]
    e.tick({"multi": {"1": {"temperature": 42, "epoch": 1000}}}, 1000)
    e.histories[sid]["samples"][0]["channels"]["1"].pop("food_sensor", None)  # Original flat archive.
    saved = deepcopy(cfg(e))
    restored = Engine(json.loads(json.dumps(e.data)))
    restored.histories = deepcopy(e.histories)
    restored.discover([descriptor(*ALL)])
    assert cfg(restored) == {**saved, "food_sensor": "food_1"}
    assert restored.data["devices"]["multi"]["session"] == sid
    assert restored.histories == e.histories
    live = restored.snapshot(readings(1001, food_1=45, ambient=145), 1001)["devices"][0]
    assert live["recent"][0]["channels"]["1"]["temperature"] is None
    assert restored.histories[sid]["samples"][0]["channels"]["1"]["temperature"] == 42
    assert not tick(restored, 1002, food_1=47, ambient=145)


@pytest.mark.parametrize("label, subject", [("Brisket", "Brisket"), ("Griglia", "Griglia"), ("Sonda 1", "Sabato | Kamado | 05/12")])
def test_announcement_subject_prefers_a_short_dish_or_phase_over_the_archive_title(label, subject):
    e = engine()
    title = "Sabato | Kamado | 05/12"
    e.configure("multi", "1", {"name": label, "target": 93, "armed": True}, 1000, title, new_dish=True)
    d = e.data["devices"]["multi"]
    assert e.notice_subject("multi", "1") == subject
    assert e.data["index"][d["session"]]["name"] == title
    assert cfg(e)["cook_name"] == title


def test_partial_descriptor_missing_probe_can_expire_and_restore_and_alias_is_preserved():
    e = engine()
    d = e.data["devices"]["multi"]
    assert d["alias"] == "Workshop Station"
    d["alias"] = "Saved alias"
    dish(e, food_sensor="food_4", chamber_band=RANGE)
    sid = d["session"]
    old = deepcopy(cfg(e))
    partial = descriptor(*ALL)
    partial["layout"] = []
    e.discover([partial])
    assert d["alias"] == "Saved alias" and cfg(e) == old
    assert e.notice_subject("multi", "1") == "Steak"
    with pytest.raises(ValueError):
        patch(e, 1200, target=63)
    assert not tick(e, 1200, food_4=54, ambient=130)
    e.discover([descriptor(*ALL)])
    assert cfg(e) == old and kinds(tick(e, 1210, food_4=48, ambient=125)) == ["chamber_high"]
    e.discover([partial])
    assert not tick(e, 1000 + 24 * 3600)
    assert not d["session"] and cfg(e)["name"] == "Physical A" and cfg(e)["armed"] is False
    archived = e.histories[sid]["summary"]["dishes"][0]
    assert archived["outcome"] == "expired" and archived["food_sensor"] == "food_4" and archived["chamber_band"] == RANGE
