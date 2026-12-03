"""Archive contracts against the isolated HA storage and registry boundary."""

import asyncio
from copy import deepcopy

import pytest
from test_cook_backend import MemoryStore, boundary
from test_cook_sessions import device

SID = "a" * 32


def fixture(monkeypatch, count=56183, events=315):
    hass, ns = boundary()
    reads = []
    summary = {
        "id": SID,
        "name": "Old title",
        "device_id": "unit",
        "device_name": "Unit",
        "started": 0,
        "ended": count * 30,
        "layout": [],
        "sample_count": count,
    }
    meta = {"format": 2, "summary": deepcopy(summary), "samples": count, "events": events}

    class Store(MemoryStore):
        async def async_load(self):
            reads.append(self.key)
            if self.key.endswith(SID):
                return deepcopy(meta)
            _, field, index = self.key.rsplit(".", 2)
            size, total = (120, count) if field == "samples" else (100, events)
            return [{"at": i} for i in range(int(index) * size, min(total, (int(index) + 1) * size))]

    monkeypatch.setattr(MemoryStore, "files", {})
    ns["Store"] = Store
    manager = ns["Manager"](hass)
    manager.ready = True
    manager.engine.data["index"][SID] = deepcopy(summary)
    return manager, reads, meta


def test_segment_page_boundaries_and_tail_events(monkeypatch):
    manager, reads, _ = fixture(monkeypatch)

    async def scenario():
        page = await manager.command("history", {"session_id": SID, "mode": "samples", "offset": 239, "limit": 241})
        assert page["samples"] == [{"at": 239}, {"at": 240}]
        assert page["events"] == [] and page["next_offset"] is None
        assert [p.split(SID)[1] for p in reads] == ["", ".samples.1", ".samples.2"]
        reads.clear()
        page = await manager.command("history", {"session_id": SID, "mode": "events", "offset": 299})
        assert page["events"] == [{"at": i} for i in range(299, 315)]
        assert page["samples"] == [] and page["next_offset"] is None
        assert [p.split(SID)[1] for p in reads] == ["", ".events.2", ".events.3"]
        reads.clear()
        page = await manager.command("history", {"session_id": SID, "mode": "samples", "offset": 60000})
        assert page["samples"] == [] and len(reads) == 1
        for invalid in [{"offset": -1}, {"limit": -2}, {"event_limit": -1}, {"mode": "other"}]:
            with pytest.raises(ValueError):
                await manager.command("history", {"session_id": SID, **invalid})

    asyncio.run(scenario())


def test_overview_reads_bounded_windows_not_entire_recording(monkeypatch):
    manager, reads, _ = fixture(monkeypatch)
    page = asyncio.run(manager.command("history", {"session_id": SID, "mode": "overview"}))
    indices = [p["at"] for p in page["samples"]]
    assert len(indices) == 384 and sorted(set(indices)) == indices
    assert (indices[0], indices[-1]) == (0, 56182)
    assert page["overview_breaks"] == list(range(16, 384, 16))
    assert page["events"] == [{"at": i} for i in range(235, 315)]
    assert page["total_samples"] == 56183 and page["total_events"] == 315
    assert sum(".samples." in key for key in reads) <= 48
    assert sum(".events." in key for key in reads) == 2


def test_waiting_on_segment_does_not_skip_realtime_tick(monkeypatch):
    manager, _, _ = fixture(monkeypatch)

    async def scenario():
        stalled, release = asyncio.Event(), asyncio.Event()
        original = manager.archive_store

        def delayed(sid, part=""):
            store = original(sid, part)
            read = store.async_load

            async def block():
                if part:
                    stalled.set()
                    await release.wait()
                return await read()

            store.async_load = block
            return store

        manager.archive_store = delayed
        published = []
        manager.publish = lambda: published.append(True)
        task = asyncio.create_task(manager.command("history", {"session_id": SID, "limit": 1}))
        await asyncio.wait_for(stalled.wait(), 1)
        try:
            await asyncio.wait_for(manager.tick(), 1)
            assert published == [True] and not manager.lock.locked()
        finally:
            release.set()
            await task

    asyncio.run(scenario())


def test_legacy_rows_accept_metadata_only_rename_and_restore(monkeypatch):
    manager, _, meta = fixture(monkeypatch, count=3, events=1)
    old_summary = meta["summary"]
    old_summary["archive_only"] = "retained"
    meta.clear()
    meta.update(summary=old_summary, samples=[{"at": i} for i in range(3)], events=[{"kind": "finished"}])
    original = deepcopy(meta)

    async def scenario():
        before = deepcopy(manager.engine.data)
        for bad in [" ", None, "a" * 101]:
            with pytest.raises(ValueError):
                await manager.command("history_rename", {"session_id": SID, "name": bad})
        assert manager.engine.data == before
        renamed = await manager.command("history_rename", {"session_id": SID, "name": " New "})
        assert renamed["name"] == "New" and meta == original
        manager.engine = type(manager.engine)(MemoryStore.files["inkbird_cook_control"])
        page = await manager.command("history", {"session_id": SID, "offset": 1})
        assert page["samples"] == original["samples"][1:] and page["summary"]["name"] == "New"
        assert page["summary"]["archive_only"] == "retained"
        assert await manager.load_archive(SID) == {**original, "summary": {**old_summary, **renamed}}
        manager.engine.data["index"][SID]["ended"] = None
        with pytest.raises(ValueError, match="archived"):
            await manager.command("history_rename", {"session_id": SID, "name": "No"})

    asyncio.run(scenario())


def test_missing_or_short_segment_is_not_silently_exported(monkeypatch):
    manager, _, _ = fixture(monkeypatch, count=130)
    store = manager.archive_store

    def broken(sid, part=""):
        result = store(sid, part)
        if part == "samples.1":

            async def short():
                return [{"at": 120}]

            result.async_load = short
        return result

    manager.archive_store = broken
    with pytest.raises(ValueError, match="incomplete"):
        asyncio.run(manager.command("history", {"session_id": SID, "mode": "samples"}))


def test_closed_dish_in_open_event_is_immediately_visible_without_touching_sibling(monkeypatch):
    manager, reads, _ = fixture(monkeypatch)
    eng = manager.engine
    eng.discover([device("station", "int14_bw")])
    for channel, food in [("1", "Brisket"), ("2", "Sibling")]:
        eng.configure("station", channel, {"name": food, "target": 65, "armed": True}, 1000, "Dinner")
    sid = eng.data["devices"]["station"]["session"]
    eng.close_dish("station", "1", 1300)
    before = deepcopy(eng.data)
    summary = next(r for r in manager.snapshot()["history"] if r["id"] == sid)
    assert summary["ended"] is None
    assert [(d["name"], d["ended"], d["outcome"]) for d in summary["dishes"]] == [("Brisket", 1300, "finished")]
    assert asyncio.run(manager.command("history", {"session_id": sid, "mode": "overview"}))["summary"] == summary
    with pytest.raises(ValueError, match="archived"):
        asyncio.run(manager.command("history_rename", {"session_id": sid, "name": "No"}))
    assert eng.data == before and not reads
    assert eng.data["devices"]["station"]["channels"]["2"]["armed"]
