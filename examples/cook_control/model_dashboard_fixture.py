"""Offline browser QA input; only the real registry mapper, reader and in-memory engine run."""

import json
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))
from test_cook_backend import boundary  # noqa: E402

NOW = 1800000000
CORE = ("internal",)
PAIR = ("internal", "ambient")
MULTI = ("food_1", "food_2", "food_3", "food_4", "ambient")
MODELS = {
    "INT-14-BW": [PAIR] * 4,
    "INT-14S-BW": [MULTI] * 4,
    "INT-12E-BW": [MULTI] * 2,
    "INT-11I-B": [CORE],
    "IHT-2PB": [("temperature",)] * 3,
    "INT-14-BW_WH": [PAIR] * 4,
    "ING14": [PAIR] * 4,
    "INT-14P-BW": [PAIR] * 4,
    "INT-12-BW": [PAIR, CORE],
    "INT-12I-BW": [PAIR] * 2,
    "INT-14": [PAIR] * 4,
}
# Plausible entities must not make an unmapped thermometer appear supported.
NEGATIVE = ("INT-11P-B", "INT-11S-B", "INT-31-BW", "INT-33-BW", "INT-22", "INT-54", "ING22", "GB22", "Unknown")


def build(offline=False, stale_fourth=False, oven=False, policy="first_to_target"):
    states, entities, devices = {}, {}, {}
    for model, layout in {**MODELS, **dict.fromkeys(NEGATIVE, [PAIR])}.items():
        key = model.lower().replace("-", "_")
        devices[key] = SimpleNamespace(model=model, name=model, name_by_user=None)

        def add(suffix, val, domain="sensor", **attrs):
            entity = f"{domain}.fixture_{key}_{suffix}"
            entities[entity] = SimpleNamespace(
                entity_id=entity,
                device_id=key,
                unique_id=f"fixture_{suffix}",
                disabled_by=None,
                platform="inkbird_iht2pb" if model == "IHT-2PB" else "inkbird_int14",
            )
            states[entity] = (str(val), attrs)

        for i, points in enumerate(layout, 1):
            for j, point in enumerate(points):
                tag = "temp" if model == "IHT-2PB" else f"{point}_temp"
                temperature = 109 + i if point == "ambient" else 24 + i * 2 + j
                if model == "IHT-2PB" and i == 2:
                    temperature = 200
                add(
                    f"probe_{i}_{tag}",
                    "unavailable" if offline else temperature,
                    temperature_update_epoch=NOW - (700 if offline or stale_fourth and point == "food_4" else 2),
                    unit_of_measurement="\u00b0C",
                )
            add(f"probe_{i}_battery", 75 + i, unit_of_measurement="%")
            # Include leftover numeric controls even for other models to test the discovery boundary.
            add(f"probe_{i}_advance_command", "unavailable" if offline else 18, "number")
            add(
                f"probe_{i}_target_high_command",
                "unavailable" if offline else 55,
                "number",
                unit_of_measurement="\u00b0C",
            )
            if model in {"INT-14", "INT-14-BW"}:
                add(f"probe_{i}_target_high_temp", 55, unit_of_measurement="\u00b0C")
                add(f"probe_{i}_connect", "off" if offline else "on", "binary_sensor")
        add("last_update_epoch_s" if model == "IHT-2PB" else "last_ble_update_epoch_s", NOW - (700 if offline else 2))
        add("base_battery", 86, unit_of_measurement="%")
        add("display_light_command", "unavailable" if offline else 80, "number")
        add("request_snapshot", "unknown", "button")
    hass, ns = boundary(states, entities, devices)
    manager = ns["Manager"](hass)
    mapped = ns["discover"](hass)
    assert {d["name"] for d in mapped} == set(MODELS)
    manager.engine.discover(mapped)
    manager.read()
    free = manager.engine.snapshot(manager.readings, NOW)
    for d in mapped:
        settings = {"target": 56, "armed": False, "name": "Cena QA"}
        if len(MODELS[d["name"]][0]) == 5:
            settings["food_sensor"] = policy
        wired = oven and d["name"] == "IHT-2PB"
        if wired:
            settings.update(target=0, band={"source": "temperature", "low": 175, "high": 215, "delay": 2, "margin": 1})
        manager.engine.configure(d["id"], "2" if wired else "1", settings, NOW - 60, "Evento QA", new_dish=True)
    manager.read()
    active = manager.engine.snapshot(manager.readings, NOW)
    return {
        "states": {k: {"state": v[0], "attributes": v[1]} for k, v in states.items()},
        "free": free,
        "active": active,
    }


if __name__ == "__main__":
    print(
        json.dumps(
            {
                "now": NOW,
                "models": MODELS,
                "negative": NEGATIVE,
                "online": build(),
                "mean": build(policy="food_mean"),
                "legacy": build(policy="food_3"),
                "offline": build(offline=True),
                "partial": build(stale_fourth=True),
                "partial_mean": build(stale_fourth=True, policy="food_mean"),
                "oven": build(oven=True),
            }
        )
    )
