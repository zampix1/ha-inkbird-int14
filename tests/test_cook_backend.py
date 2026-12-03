"""HA boundary contracts using isolated registries, stores and a service recorder."""

import ast
import asyncio
import importlib.util
import re
import time
from copy import deepcopy
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from test_cook_sessions import MODULE, device

SOURCE = Path(__file__).resolve().parents[1] / "examples/cook_control/custom_components/inkbird_cook_control/__init__.py"
TREE = ast.parse(SOURCE.read_text(encoding="utf-8"))
DELIVERY_SPEC = importlib.util.spec_from_file_location("cook_delivery", SOURCE.with_name("delivery.py"))
DELIVERY = importlib.util.module_from_spec(DELIVERY_SPEC)
DELIVERY_SPEC.loader.exec_module(DELIVERY)


class MemoryStore:
    files = {}

    def __init__(self, _hass, _version, key):
        self.key = key

    async def async_load(self):
        return deepcopy(self.files.get(self.key))

    async def async_save(self, data):
        self.files[self.key] = deepcopy(data)


def boundary(states=None, entities=None, devices=None):
    state_map = {key: SimpleNamespace(state=value[0], attributes=value[1]) for key, value in (states or {}).items()}
    hass = SimpleNamespace(
        states=SimpleNamespace(get=lambda key: state_map.get(key), async_set=lambda *args: None),
        services=SimpleNamespace(async_call=AsyncMock()),
    )
    namespace = {
        "asyncio": asyncio,
        "deepcopy": deepcopy,
        "timedelta": timedelta,
        "re": re,
        "time": time,
        "uuid4": uuid4,
        "callback": lambda func: func,
        "Engine": MODULE.Engine,
        "number": MODULE.number,
        "sensor_limits": MODULE.sensor_limits,
        "within_limits": MODULE.within_limits,
        "BAND_KINDS": MODULE.BAND_KINDS,
        "CHAMBER_KINDS": MODULE.CHAMBER_KINDS,
        **{
            name: getattr(MODULE, name)
            for name in ("FOOD_POLICIES", "MULTI_MODELS", "draft_food_source", "policy_reading", "sensor_groups", "valid_food_source")
        },
        "announcement": MODULE.announcement,
        "plan": DELIVERY.plan,
        "send": DELIVERY.send,
        "Store": MemoryStore,
        "DOMAIN": "inkbird_cook_control",
        "LOGGER": SimpleNamespace(exception=lambda *_: None),
        "er": SimpleNamespace(async_get=lambda _: SimpleNamespace(entities=entities or {})),
        "dr": SimpleNamespace(async_get=lambda _: SimpleNamespace(async_get=lambda key: (devices or {}).get(key))),
        "async_track_time_interval": lambda *_: lambda: None,
    }
    nodes = [
        node
        for node in TREE.body
        if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in {"state_value", "temperature", "discover", "Manager"}
    ]
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), "exec"), namespace)
    return hass, namespace


def test_registry_identity_survives_renamed_entities_and_excludes_other_profiles():
    entities = {}
    for key, platform in [("a", "inkbird_iht2pb"), ("b", "inkbird_iht2pb"), ("unsupported", "inkbird_int14")]:
        for n in range(1, 4):
            entities[f"{key}{n}"] = SimpleNamespace(
                platform=platform,
                device_id=key,
                disabled_by=None,
                entity_id=f"sensor.renamed_{key}_{n}",
                unique_id=f"redacted_probe_{n}_temp",
            )
        entities[f"{key}epoch"] = SimpleNamespace(
            platform=platform,
            device_id=key,
            disabled_by=None,
            entity_id=f"sensor.renamed_epoch_{key}",
            unique_id="redacted_last_update_epoch_s",
        )
    devices = {
        key: SimpleNamespace(model="INT-31-BW" if key == "unsupported" else "IHT-2PB", name="Handheld", name_by_user=None)
        for key in ("a", "b", "unsupported")
    }
    hass, ns = boundary(entities=entities, devices=devices)
    found = ns["discover"](hass)
    assert {item["id"] for item in found} == {"a", "b"}
    assert found[0]["layout"][2]["entity"] == "sensor.renamed_a_3"
    assert found[0]["epochs"] == ["sensor.renamed_epoch_a"]


def test_temperature_conversion_and_invalid_values():
    hass, ns = boundary({"sensor.fahrenheit": ("185", {"unit_of_measurement": "\u00b0F"}), "sensor.missing": ("unknown", {})})
    assert ns["temperature"](hass, "sensor.fahrenheit") == 85
    assert ns["temperature"](hass, "sensor.missing") is None


def test_iht_freshness_uses_each_temperature_epoch_not_other_channels_or_settings():
    descriptor = device("handheld")
    descriptor["epochs"] = ["sensor.device_epoch"]
    hass, ns = boundary(
        {
            "sensor.device_epoch": ("1299", {}),
            "sensor.test_handheld_1": ("25", {"temperature_update_epoch": 1000}),
            "sensor.test_handheld_2": ("30", {"temperature_update_epoch": 1290}),
            "sensor.test_handheld_3": ("28", {"temperature_update_epoch": None}),
        }
    )
    manager = ns["Manager"](hass)
    manager.engine.discover([descriptor])
    manager.read()
    channels = manager.engine.snapshot(manager.readings, 1300)["devices"][0]["channels"]
    assert not channels["1"]["fresh"]
    assert channels["2"]["fresh"]
    assert not channels["3"]["fresh"]
    assert channels["1"]["temperature"] == 25


def test_legacy_driver_epoch_fallback_does_not_change_saved_targets():
    descriptor = device("handheld")
    descriptor["epochs"] = ["sensor.device_epoch"]
    hass, ns = boundary({"sensor.device_epoch": ("1290", {}), "sensor.test_handheld_1": ("25", {})})
    manager = ns["Manager"](hass)
    manager.engine.discover([descriptor])
    manager.engine.configure("handheld", "1", {"target": 75, "name": "Dinner"}, 1000)
    before = deepcopy(manager.engine.data)
    manager.read()
    assert manager.readings["handheld"]["1"]["epoch"] == 1290
    assert manager.engine.data == before


def test_manager_migration_is_once_only_and_keeps_current_values():
    MemoryStore.files = {}
    hass, ns = boundary(
        {
            "input_text.inkbird_sensor_prefix": ("sensor.test_station", {}),
            "input_number.inkbird_target_1": ("85", {}),
            "input_boolean.bbq_probe_1_enabled": ("on", {}),
            "input_text.inkbird_name_1": ("Musetto", {}),
            "input_text.bbq_last_alert_1": ("old-alert", {}),
        }
    )
    descriptor = device("station", "int14_bw")
    ns["discover"] = lambda _: [descriptor]
    manager = ns["Manager"](hass)
    asyncio.run(manager.initialize())
    config = manager.engine.data["devices"]["station"]["channels"]["1"]
    assert config["target"] == 85 and config["armed"] and config["name"] == "Musetto"
    assert config["alerted"] == config["generation"]
    sid = manager.engine.data["devices"]["station"]["session"]
    restored = ns["Manager"](hass)
    asyncio.run(restored.initialize())
    assert restored.engine.data["devices"]["station"]["session"] == sid
    assert len(restored.engine.data["index"]) == 1


def test_notification_is_persisted_before_delivery_and_speech_is_human():
    MemoryStore.files = {}
    hass, ns = boundary({"input_select.bbq_language": ("Italiano", {})})
    manager = ns["Manager"](hass)
    manager.engine.discover([device("station", "int14_bw")])
    manager.engine.configure("station", "1", {"target": 85, "name": "Musetto", "armed": True}, 1000)
    notice = {
        "device_id": "station",
        "channel": "1",
        "name": "Musetto",
        "temperature": 85,
        "session": manager.engine.data["devices"]["station"]["session"],
        "generation": 2,
        "kind": "target",
    }
    identifier = manager.enqueue(notice)
    assert not hass.services.async_call.called
    event = manager.engine.data["outbox"][identifier]
    assert event["outputs"]["ha"]["data"]["message"] == "Station BBQ: Musetto ha raggiunto 85 gradi."
    assert event["outputs"]["ha"]["state"] == "queued"
    assert event["outputs"]["tv"]["state"] == "disabled"


def test_websocket_auth_and_archive_path_guards():
    source = SOURCE.read_text(encoding="utf-8")
    assert source.count("@websocket_api.require_admin") == 2
    hass, ns = boundary()
    manager = ns["Manager"](hass)
    for invalid in ("../private", "", "session/1", "a" * 33):
        with pytest.raises(ValueError):
            manager.archive_store(invalid)
    assert 'async_call("inkbird' not in source


@pytest.mark.parametrize(
    ("cook", "phase", "subject"),
    [
        ("Costine", "Probe 1", "Costine"),
        ("Costine", "Affumicatura", "Costine: Affumicatura"),
        ("Costine", "costine", "costine"),
        ("", "Picanha", "Picanha"),
        ("", "Sonda 1", "Sonda 1, Station BBQ"),
    ],
)
def test_g5_and_alexa_receive_the_same_cook_subject(cook, phase, subject):
    from test_cook_sessions import readings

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
    manager = ns["Manager"](hass)
    manager.engine.discover([device("station", "int14_bw")])
    manager.ready = True
    manager.pump = lambda: None
    asyncio.run(
        manager.command(
            "configure",
            {"device_id": "station", "channel": "1", "cook_name": cook, "settings": {"name": phase, "target": 85, "armed": True}},
        )
    )
    manager.engine.tick(readings(1000), 1000)
    (notice,) = manager.engine.tick(readings(1030), 1030)[0]
    saved = manager.engine.data["outbox"][manager.enqueue(notice)]
    expected = f"{subject} ha raggiunto 85 gradi."
    for key in ("tv", "echo:media_player.echo"):
        assert saved["outputs"][key]["data"]["message"] == expected
    # A retry formats the original event, not the current phase of the cook.
    manager.engine.data["devices"]["station"]["channels"]["1"]["name"] = "Altra fase"
    saved["outputs"]["tv"]["state"] = "error"
    asyncio.run(manager.command("retry", {"notice_id": saved["id"], "output_id": "tv"}))
    assert saved["outputs"]["tv"]["data"]["message"] == expected
    hass.services.async_call.assert_not_called()


def test_named_cook_with_two_generic_probes_is_disambiguated():
    hass, ns = boundary({"input_select.bbq_language": ("Italiano", {})})
    manager = ns["Manager"](hass)
    engine = manager.engine
    engine.discover([device("station", "int14_bw")])
    sid = engine.start("station", 1000, "Costine")
    for channel in ("1", "2"):
        engine.configure("station", channel, {"target": 80, "armed": True}, 1000)
    for channel in ("1", "2"):
        config = engine.data["devices"]["station"]["channels"][channel]
        notice = {
            "device_id": "station",
            "channel": channel,
            "name": config["name"],
            "session": sid,
            "generation": config["generation"],
            "kind": "rest",
            "temperature": None,
        }
        event = engine.data["outbox"][manager.enqueue(notice)]
        assert event["subject"] == "Costine" and event["disambiguate"]
        assert f"Costine, Station BBQ, sonda {channel}" in event["outputs"]["ha"]["data"]["message"]
