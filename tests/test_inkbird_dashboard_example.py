"""Contract for the public standalone, read-only Inkbird YAML example."""

import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "docs/examples/inkbird_thermometers_dashboard.yaml"
ENTITY = re.compile(r"(?:binary_)?sensor\.example_(?:int14|iht2pb)_[a-z0-9_]+")


def entities(card):
    if "entity" in card:
        return [card["entity"]]
    return [row["entity"] for row in card["entities"]]


def cards(view):
    return [card for section in view["sections"] for card in section["cards"]]


def test_standalone_dashboard_contains_only_native_read_cards_and_placeholders():
    config = yaml.safe_load(EXAMPLE.read_text(encoding="utf-8"))
    assert set(config) == {"title", "views"}
    assert [v["path"] for v in config["views"]] == ["overview", "int-14-bw", "iht-2pb", "diagnostics"]
    allowed = {
        "tile": {"type", "entity", "name"},
        "entities": {"type", "title", "entities", "state_color", "show_header_toggle"},
        "history-graph": {"type", "title", "hours_to_show", "entities"},
    }
    for view in config["views"]:
        assert view["type"] == "sections"
        assert set(view) == {"type", "title", "path", "icon", "max_columns", "sections"}
        for section in view["sections"]:
            assert section["type"] == "grid"
            assert set(section) == {"type", "cards"}
        for card in cards(view):
            assert card.keys() <= allowed[card["type"]]
            assert all(row.keys() <= {"entity", "name"} for row in card.get("entities", []))
            keys = entities(card)
            assert len(keys) == len(set(keys)) and all(ENTITY.fullmatch(k) for k in keys)
            if card["type"] == "entities":
                assert card["show_header_toggle"] is False
            if card["type"] == "history-graph":
                assert 1 <= len(keys) <= 8 and card["hours_to_show"] >= 1


def test_probe_views_keep_the_food_tip_and_chamber_head_separate():
    views = {v["path"]: v for v in yaml.safe_load(EXAMPLE.read_text(encoding="utf-8"))["views"]}
    station = {c.get("title"): c for c in cards(views["int-14-bw"])}
    for index in range(1, 5):
        prefix = f"sensor.example_int14_probe_{index}_"
        assert entities(station[f"Probe {index}"]) == [prefix + "internal_temperature", prefix + "ambient_temperature", prefix + "battery"]
    assert all(k.endswith("_ambient_temperature") for k in entities(station["Chamber temperatures at the probe heads"]))
    overview = {c.get("title"): c for c in cards(views["overview"])}
    assert all(k.endswith("_internal_temperature") for k in entities(overview["Station food temperatures"]))
    handheld = {c["title"]: c for c in cards(views["iht-2pb"])}
    assert entities(handheld["Probes"]) == [
        "sensor.example_iht2pb_built_in_temperature",
        "sensor.example_iht2pb_external_1_temperature",
        "sensor.example_iht2pb_external_2_temperature",
    ]
