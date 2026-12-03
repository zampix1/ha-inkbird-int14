"""Preset migration and lifecycle using the real adapter with an in-memory HA store."""

import asyncio
from copy import deepcopy

import pytest
from test_cook_backend import MemoryStore, boundary
from test_cook_sessions import Engine, device


@pytest.mark.parametrize("old_state", ["helpers", "placeholder", "saved_slot", "migrated"])
def test_initialize_migrates_once_after_helper_import(monkeypatch, old_state):
    stored = {"devices": {}, "index": {}, "migrated": True}
    helpers = {"input_text.bbq_custom_name": ("Tomahawk", {}), "input_number.bbq_custom_target": ("47", {})}
    if old_state == "placeholder":
        stored["preset"] = {"name": "Custom", "target": 60}
    elif old_state in {"saved_slot", "migrated"}:
        stored.update(preset={"name": "Tomahawk", "target": 47}, preset_migrated=old_state == "migrated")
        helpers = {}
    monkeypatch.setattr(MemoryStore, "files", {"inkbird_cook_control": stored})
    hass, ns = boundary(helpers)
    manager = ns["Manager"](hass)
    asyncio.run(manager.initialize())
    (tomahawk,) = [p for p in manager.snapshot()["presets"] if not p["builtin"]]
    assert (tomahawk["name"], tomahawk["target"]) == ("Tomahawk", 47)
    after_delete = asyncio.run(manager.command("preset_delete", {"id": tomahawk["id"]}))
    restored = ns["Manager"](hass)
    asyncio.run(restored.initialize())
    assert after_delete["presets"] == restored.snapshot()["presets"]
    after_restore = asyncio.run(restored.command("preset_restore", {"id": tomahawk["id"]}))
    assert [p["id"] for p in after_restore["presets"] if not p.get("deleted") and not p["builtin"]] == [tomahawk["id"]]
    hass.services.async_call.assert_not_called()


def test_multiple_named_presets_are_independent_and_survive_finish(monkeypatch):
    monkeypatch.setattr(MemoryStore, "files", {})
    hass, ns = boundary()
    ns["discover"] = lambda _: [device("station", "int14_bw")]
    manager = ns["Manager"](hass)
    asyncio.run(manager.initialize())

    def command(action, **payload):
        return asyncio.run(manager.command(action, payload))

    def save(name, target, **extra):
        rows = command("preset_save", name=name, target=target, **extra)["presets"]
        return next(p for p in rows if p["name"] == name)

    a = save("Tomahawk", 47)
    b = save("Another recipe", 63)
    assert a["id"] != b["id"]
    assert save("Renamed", 48, id=a["id"])["id"] == a["id"]
    copy = command("preset_duplicate", id=a["id"], name="Independent copy")["presets"][-1]
    assert copy["id"] not in (a["id"], b["id"]) and copy["target"] == 48
    legacy = command("preset", name="Cached client", target=66)
    assert set(p["name"] for p in legacy["presets"] if not p["builtin"]) == {
        "Renamed",
        "Another recipe",
        "Independent copy",
        "Cached client",
    }
    assert manager.engine.data["index"] == {}
    assert not any(c["armed"] for c in manager.engine.data["devices"]["station"]["channels"].values())
    command("start", device_id="station", name="Trial")
    command("finish", device_id="station")
    restored = ns["Manager"](hass)
    asyncio.run(restored.initialize())
    assert restored.snapshot()["presets"] == legacy["presets"]
    assert not restored.engine.data["devices"]["station"]["session"]
    hass.services.async_call.assert_not_called()


def test_process_templates_and_personal_band_are_detached():
    engine = Engine()
    engine.initialize_presets()
    rows = engine.snapshot({}, 1)["presets"]
    assert len({p["id"] for p in rows}) == len(rows) == 8
    processes = [p for p in rows if "band" in p]
    assert {p["profile"] for p in processes} == {"cold_smoke", "hot_smoke", "chamber"}
    assert all(p["target"] == 0 and p["band"] == dict(source="ambient", low=None, high=None, delay=2, margin=1) for p in processes)
    for template in processes:
        engine.change_preset("preset_duplicate", {"id": template["id"], "name": "Personal"})
        personal = engine.data["presets"][-1]
        assert personal["band"] == template["band"]
        rule = {"source": "temperature", "low": None, "high": 32, "delay": 4, "margin": 1.5}
        engine.change_preset("preset_save", {"id": personal["id"], "name": "Personal", "profile": template["profile"], "band": rule})
        assert engine.data["presets"][-1]["band"] == rule
        rule["low"] = 20
        assert engine.data["presets"][-1]["band"]["low"] is None
        snapshot = engine.snapshot({}, 1)
        snapshot["presets"][-1]["band"]["margin"] = -3
        assert engine.data["presets"][-1]["band"]["margin"] == 1.5
    assert [p for p in engine.data["presets"] if p["builtin"]] == rows


@pytest.mark.parametrize(
    ("action", "payload"),
    [
        ("preset_save", {"id": "missing", "name": "x", "target": 47}),
        ("preset_restore", {}),
        ("preset_duplicate", {"id": "missing"}),
        ("preset_delete", {"id": "food-steak"}),
        ("preset_save", {"id": "food-steak", "name": "overwrite", "target": 70}),
        ("preset_save", {"name": " ", "target": 12}),
        ("preset_save", {"name": "food", "target": float("nan")}),
        ("preset_save", {"name": "food", "target": True}),
        ("preset_save", {"name": "food", "target": 351}),
        ("preset_save", {"name": "process", "profile": "chamber", "band": {"source": "ambient", "high": None}}),
        ("preset_save", {"name": "process", "profile": "cold_smoke", "band": {"source": "ambient", "low": 32, "high": 30}}),
        ("preset_save", {"name": "process", "profile": "hot_smoke", "band": {"source": "invalid", "high": 100}}),
    ],
)
def test_invalid_mutations_are_atomic(action, payload):
    engine = Engine()
    engine.initialize_presets()
    before = deepcopy(engine.data)
    with pytest.raises(ValueError):
        engine.change_preset(action, payload)
    assert engine.data == before
