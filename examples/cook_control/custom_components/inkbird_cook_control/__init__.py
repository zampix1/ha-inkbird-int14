"""Optional Cook Control backend. Reads thermometer entities, never their drivers."""

import asyncio
import logging
import re
import time
from copy import deepcopy
from datetime import timedelta
from uuid import uuid4

try:
    import probatio as vol
except ImportError:
    import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from .delivery import plan, send
from .engine import (
    BAND_KINDS,
    CHAMBER_KINDS,
    FOOD_POLICIES,
    MULTI_MODELS,
    Engine,
    announcement,
    draft_food_source,
    number,
    policy_reading,
    sensor_groups,
    sensor_limits,
    valid_food_source,
    within_limits,
)

DOMAIN = "inkbird_cook_control"
CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)
LOGGER = logging.getLogger(__name__)


def state_value(hass, entity_id):
    state = hass.states.get(entity_id or "")
    return state.state if state else None


def temperature(hass, entity_id):
    state = hass.states.get(entity_id or "")
    value = number(state.state) if state else None
    if value is not None and state.attributes.get("unit_of_measurement") == "\u00b0F":
        value = (value - 32) * 5 / 9
    return value


def discover(hass):
    """Registry identities and unique-id suffixes survive entity renaming."""
    # Mirror only live_temperature_channels in inkbird_int14/models.py. The optional
    # dashboard can be installed with IHT alone; don't import a thermometer driver.
    core = ("internal",)
    pair = ("internal", "ambient")
    multi = ("food_1", "food_2", "food_3", "food_4", "ambient")
    layouts = {
        "INT-14-BW": ("int14_bw", (pair,) * 4),
        "INT-14": ("int14_bw", (pair,) * 4),  # legacy registry model
        "INT-14-BW-WH": ("int14_bw_wh", (pair,) * 4),
        "ING14": ("ing14", (pair,) * 4),
        "INT-14P-BW": ("int14p_bw", (pair,) * 4),
        "INT-14S-BW": ("int14s_bw", (multi,) * 4),
        "INT-12-BW": ("int12_bw", (pair, core)),
        "INT-12I-BW": ("int12i_bw", (pair,) * 2),
        "INT-12E-BW": ("int12e_bw", (multi,) * 2),
        "INT-11I-B": ("int11i_b", (core,)),
    }
    groups = {}
    registry = er.async_get(hass)
    devices = dr.async_get(hass)
    for entity in registry.entities.values():
        if entity.platform not in {"inkbird_int14", "inkbird_iht2pb"} or not entity.device_id or entity.disabled_by:
            continue
        groups.setdefault(entity.device_id, []).append(entity)
    result = []
    for device_id, entities in groups.items():
        device = devices.async_get(device_id)
        if not device:
            continue
        platforms = {e.platform for e in entities}
        if len(platforms) != 1:
            continue
        iht = "inkbird_iht2pb" in platforms
        native_model = (device.model or "").strip().upper().removeprefix("INKBIRD ").strip().replace("_", "-").replace(" ", "-")
        if iht:
            model, schema = "iht2pb", (("temperature",),) * 3
        elif native_model in layouts:
            model, schema = layouts[native_model]
        else:
            continue

        def find(suffix, domain="sensor"):
            matches = [e.entity_id for e in entities if (e.unique_id or "").endswith(suffix) and e.entity_id.startswith(domain + ".")]
            return matches[0] if len(matches) == 1 else None

        read_only_int = model in {"int14s_bw", "int12e_bw", "int11i_b"}
        layout = []
        for index, keys in enumerate(schema, 1):
            sensors = []
            for key in keys:
                entity = find(f"_probe_{index}_temp" if iht else f"_probe_{index}_{key}_temp")
                if entity:
                    sensors.append(
                        {
                            "id": "temperature" if key == "internal" else key,
                            "group": "ambient" if key == "ambient" else "food",
                            "entity": entity,
                        }
                    )
            if not sensors:
                continue
            layout.append(
                {
                    "id": str(index),
                    "name": ["Built-in tip", "External 1", "External 2"][index - 1] if iht else f"Probe {index}",
                    "temperature_sensors": sensors,
                    "entity": next((s["entity"] for s in sensors if s["group"] == "food"), None),
                    "ambient_entity": next((s["entity"] for s in sensors if s["group"] == "ambient"), None),
                    "battery_entity": None if iht else find(f"_probe_{index}_battery"),
                    "connected_entity": find(f"_probe_{index}_connect", "binary_sensor") if model == "int14_bw" else None,
                    "target_entity": None if read_only_int else find(f"_probe_{index}_target_high_temp"),
                    **({"prealarm_entity": find(f"_probe_{index}_advance_command", "number")} if model == "int14_bw" else {}),
                    "control_entities": [
                        entity
                        for suffix in (
                            f"_probe_{index}_target_high_command",
                            f"_probe_{index}_advance_command",
                            f"_probe_{index}_calibration_command",
                        )
                        if model == "int14_bw" and (entity := find(suffix, "number"))
                    ],
                }
            )
        if not layout:
            continue
        if model == "int14_bw" and (len(layout) != 4 or not all(row["prealarm_entity"] for row in layout)):
            # The native advance command writes a vector of four values. Keep
            # the identities for display, but not as unguarded numeric controls.
            for row in layout:
                row["control_entities"] = [control for control in row["control_entities"] if control != row["prealarm_entity"]]
        result.append(
            {
                "id": device_id,
                "name": device.name_by_user or device.name or ("IHT-2PB" if iht else device.model),
                "model": model,
                "layout": layout,
                "epochs": [
                    e
                    for suffix in (["_last_update_epoch_s"] if iht else ["_last_ble_update_epoch_s", "_last_lan_update_epoch_s"])
                    if (e := find(suffix))
                ],
                "battery_quality_entity": find("_battery_quality"),
                "battery_raw_entity": find("_battery_raw_level"),
                "battery_low_entity": find("_battery_low_candidate", "binary_sensor") if iht else None,
                "inspection": [
                    entity
                    for suffix, domain in (
                        ("_base_battery", "sensor"),
                        ("_base_temp", "sensor"),
                        ("_active_transport", "sensor"),
                        ("_ble_connected", "binary_sensor"),
                        ("_wi_fi_connected", "binary_sensor"),
                        ("_sound_enabled", "binary_sensor"),
                        ("_muted", "binary_sensor"),
                        ("_temperature_unit", "sensor"),
                        ("_transport_mode", "select"),
                        ("_display_light_command", "number"),
                        ("_request_snapshot", "button"),
                        ("_battery_raw_level", "sensor"),
                        ("_battery_low_candidate", "binary_sensor"),
                    )
                    if model == "int14_bw" or domain in {"sensor", "binary_sensor"}
                    if not read_only_int or suffix in {"_base_battery", "_ble_connected", "_active_transport", "_base_temp"}
                    if suffix != "_base_temp" or model != "int11i_b"
                    if (entity := find(suffix, domain))
                ],
            }
        )
    # Identical device names are common when two IHT units are installed.
    names = [item["name"] for item in result]
    for item in result:
        if names.count(item["name"]) > 1:
            item["name"] += " / " + item["id"][-4:]
    return result


class Manager:
    def __init__(self, hass):
        self.hass = hass
        self.store = Store(hass, 1, DOMAIN)
        self.engine = Engine()
        self.lock = asyncio.Lock()
        self.readings = {}
        self.listeners = set()
        self.ready = False
        self.remove_timer = None
        self.delivery_tasks = {}
        self.archive_versions = {}

    def archive_store(self, sid, part=""):
        if not re.fullmatch(r"[a-f0-9]{32}", sid):
            raise ValueError("Invalid session id")
        if part and not re.fullmatch(r"(?:samples|events)\.\d+", part):
            raise ValueError("Invalid archive part")
        return Store(self.hass, 1, f"{DOMAIN}.session.{sid}" + ("." + part if part else ""))

    async def history_rows(self, sid, source, field, start, stop):
        """Only read the physical segments intersecting this half-open range."""
        if start >= stop:
            return []
        if source.get("format") != 2:
            return deepcopy(source[field][start:stop])
        size = 120 if field == "samples" else 100
        result = []
        for index in range(start // size, (stop - 1) // size + 1):
            part = await self.archive_store(sid, f"{field}.{index}").async_load()
            base = index * size
            end = min(size, stop - base)
            if not isinstance(part, list) or len(part) < end:
                raise ValueError("Cooking archive part missing or incomplete; restore backup")
            result.extend(part[max(0, start - base) : end])
        return result

    async def load_archive(self, sid):
        meta = await self.archive_store(sid).async_load()
        if not meta:
            return meta
        result = {"summary": deepcopy({**meta["summary"], **self.engine.data["index"].get(sid, {})})}
        for field in ("samples", "events"):
            count = meta[field] if meta.get("format") == 2 else len(meta[field])
            result[field] = await self.history_rows(sid, meta, field, 0, count)
        return result

    async def history_page(self, payload):
        sid = payload.get("session_id", "")
        mode = payload.get("mode", "page")
        if mode not in {"page", "samples", "events", "overview"}:
            raise ValueError("Unknown history mode")
        offset = int(payload.get("offset", 0))
        if offset < 0:
            raise ValueError("Invalid history offset")
        async with self.lock:
            if not self.ready:
                raise ValueError("Cook Control is not ready")
            if sid not in self.engine.data["index"]:
                raise ValueError("Unknown session")
            summary = deepcopy(self.engine.data["index"][sid])
            source = self.engine.histories.get(sid)
        # In-memory rows are append-only and remain valid if finish evicts the
        # session during the request. Closed archive segments are immutable.
        if source is None:
            source = await self.archive_store(sid).async_load()
        if not source:
            raise ValueError("Cooking archive missing; restore backup")
        # Older archives can carry metadata absent from the listing. Retain
        # those fields in downloads while respecting titles edited in the index.
        summary = {**source["summary"], **summary}
        samples, events = (source[f] if source.get("format") == 2 else len(source[f]) for f in ("samples", "events"))
        samples = min(samples, int(payload.get("limit", samples)))
        events = min(events, int(payload.get("event_limit", events)))
        if samples < 0 or events < 0:
            raise ValueError("Invalid history limit")
        result = {"summary": summary, "total_samples": samples, "total_events": events, "samples": [], "events": [], "next_offset": None}
        if mode == "overview":
            # Keep short contiguous runs so the chart retains real gaps and
            # never interpolates across omitted hours. Include both endpoints.
            if samples <= 384:
                result["samples"] = await self.history_rows(sid, source, "samples", 0, samples)
            else:
                previous_stop = 0
                result["overview_breaks"] = []
                for i in range(24):
                    start = i * (samples - 16) // 23
                    if start != previous_stop:
                        result["overview_breaks"].append(len(result["samples"]))
                    result["samples"].extend(await self.history_rows(sid, source, "samples", start, start + 16))
                    previous_stop = start + 16
            result["events"] = await self.history_rows(sid, source, "events", max(0, events - 80), events)
        else:
            field = "events" if mode == "events" else "samples"
            total = events if field == "events" else samples
            stop = min(offset + (100 if field == "events" else 1000), total)
            result[field] = await self.history_rows(sid, source, field, offset, stop)
            result["next_offset"] = stop if stop < total else None
            if mode == "page" and offset == 0:
                result["events"] = await self.history_rows(sid, source, "events", 0, min(events, 100))
                result["next_event_offset"] = 100 if events > 100 else None
        return result

    async def save(self):
        # Persist the alert latch before dispatch: restarting must not repeat an announcement.
        try:
            for sid, history in self.engine.histories.items():
                version = (len(history["samples"]), len(history["events"]), history["summary"])
                previous = self.archive_versions.get(sid)
                if previous == version:
                    continue
                for field, size, position in (("samples", 120, 0), ("events", 100, 1)):
                    rows = history[field]
                    old_count = previous[position] if previous else 0
                    for index in range(old_count // size, (len(rows) + size - 1) // size):
                        await self.archive_store(sid, f"{field}.{index}").async_save(deepcopy(rows[index * size : (index + 1) * size]))
                await self.archive_store(sid).async_save(
                    {
                        "format": 2,
                        "summary": deepcopy(history["summary"]),
                        "samples": len(history["samples"]),
                        "events": len(history["events"]),
                    }
                )
                self.archive_versions[sid] = deepcopy(version)
            await self.store.async_save(deepcopy(self.engine.data))
        except Exception:
            self.ready = False
            self.publish()
            raise

    def point_reading(self, entity, transport_epoch, *, station, connection, legacy_iht):
        state = self.hass.states.get(entity)
        value = temperature(self.hass, entity) if state else None
        if connection == "off":
            value, stamp, source = None, None, "probe_disconnected"
        elif value is None:
            stamp, source = None, "point_unavailable"
        elif "temperature_update_epoch" in state.attributes:
            stamp = number(state.attributes["temperature_update_epoch"])
            source = "point_epoch" if stamp is not None else "point_epoch_unknown"
        elif station:
            # BLE/LAN epochs include non-temperature packets. This is the legacy
            # INT-14-BW estimate, not proof this probe was sampled again.
            if connection in (None, "on"):
                stamp, source = transport_epoch, "station_packet_estimate" if transport_epoch is not None else "packet_epoch_unknown"
            else:
                stamp, source = None, "probe_connection_unknown"
        else:
            # A change in this point is evidence of a value, not evidence that
            # identical later frames arrived. Never use last_reported or a sibling.
            changed = getattr(state, "last_changed", None)
            stamp = changed.timestamp() if changed is not None else None
            if stamp is not None and transport_epoch is not None:
                stamp = min(stamp, transport_epoch)
            source = "value_change_only" if stamp is not None else "point_epoch_unknown"
            if stamp is None and legacy_iht and transport_epoch is not None:
                # Only a persisted, pre-point IHT layout, until registry rediscovery.
                stamp, source = transport_epoch, "legacy_device_packet_estimate"
        return {"value": value, "epoch": stamp}, source

    def read(self):
        result = {}
        now = time.time()
        for key, device in self.engine.data["devices"].items():
            epochs = [number(state_value(self.hass, entity)) for entity in device.get("epochs", [])]
            epoch = max((value for value in epochs if value is not None), default=None)
            result[key] = {}
            for channel in device["layout"]:
                legacy = "temperature_sensors" not in channel
                sensors = channel.get("temperature_sensors", ())
                if legacy:
                    sensors = [
                        {"id": sid, "group": group, "entity": channel[field]}
                        for sid, group, field in (("temperature", "food", "entity"), ("ambient", "ambient", "ambient_entity"))
                        if channel.get(field)
                    ]
                connection_entity = channel.get("connected_entity")
                connection = (state_value(self.hass, connection_entity) or "unknown") if connection_entity else None
                points, sources = {}, {}
                for point in sensors:
                    sid = point["id"]
                    points[sid], sources[sid] = self.point_reading(
                        point["entity"],
                        epoch,
                        station=device["model"] == "int14_bw",
                        connection=connection,
                        legacy_iht=legacy and device["model"] == "iht2pb" and sid == "temperature",
                    )
                    value = points[sid]["value"]
                    if value is not None and not within_limits(value, sensor_limits(device, channel["id"], sid)):
                        points[sid], sources[sid] = {"value": None, "epoch": None}, "outside_sensor_range"
                first_food = next((point["id"] for point in sensors if point["group"] == "food"), None)
                selected = device["channels"][channel["id"]].get("food_sensor", first_food)
                food, ambient = points.get(selected, {}), points.get("ambient", {})
                battery = self.hass.states.get(channel.get("battery_entity") or "")
                result[key][channel["id"]] = {
                    "sensor_readings": points,
                    "sensor_freshness_sources": sources,
                    "food_sensor": selected,
                    "temperature": food.get("value"),
                    "ambient": ambient.get("value"),
                    "battery": number(battery.state) if battery else None,
                    "device_target": temperature(self.hass, channel.get("target_entity")),
                    "battery_raw": number(state_value(self.hass, device.get("battery_raw_entity"))),
                    "battery_suspect": battery.attributes.get("report_suspect") if battery else None,
                    "battery_low": state_value(self.hass, device.get("battery_low_entity")) == "on",
                    "epoch": food.get("epoch"),
                    "ambient_epoch": ambient.get("epoch"),
                    **(policy_reading(points, selected, now) if selected in FOOD_POLICIES and device["model"] in MULTI_MODELS else {}),
                }
        self.readings = result
        return result

    def chamber_registered(self, device, channel, source):
        # HA may keep a last state after an entity is disabled. Compare the
        # current registry with the role and entity used by this cook.
        current = next((d for d in discover(self.hass) if d["id"] == device["id"]), None)
        if not current or current["model"] != device["model"] or source not in ("ambient", "temperature"):
            return False
        field = "ambient_entity" if source == "ambient" else "entity"

        def entity(descriptor):
            probe = next((p for p in descriptor["layout"] if p["id"] == channel), {})
            if "temperature_sensors" in probe:
                return next((p["entity"] for p in probe["temperature_sensors"] if p["id"] == source), None)
            return probe.get(field)

        return bool((registered := entity(current)) and registered == entity(device))

    def chamber_deliverable(self, event, now):
        device = self.engine.data["devices"].get(event["device_id"])
        return bool(
            device
            and self.chamber_registered(device, event["channel"], event.get("sensor"))
            and self.engine.chamber_deliverable(event, self.read(), now)
        )

    def check_dish_readings(self, device, channel, settings, *, starting, guarded, now):
        if not isinstance(settings, dict):
            raise ValueError("Invalid channel settings")
        layout = next((row for row in device["layout"] if row["id"] == channel), None)
        if layout is None:
            raise ValueError("Probe is no longer registered")
        config = device["channels"][channel]
        for field in ("band", "chamber_band"):
            rule = settings.get(field, config.get(field) if not starting and settings.get("armed") else None)
            if rule is not None:
                self.engine.probe_band(device, channel, rule, combined=field == "chamber_band")
                if not self.chamber_registered(device, channel, rule["source"]):
                    raise ValueError("Chamber sensor is no longer registered on this probe")
        # Legacy clients used unguarded commands, including
        # before rediscovery on upgrade. Modern descriptors are always checked.
        if "temperature_sensors" not in layout and not guarded and not {"food_sensor", "chamber_band"} & settings.keys():
            return
        arming = settings.get("armed") is True and (not config["armed"] or config.get("started") is None)
        changing = any(k in settings and settings[k] != config.get(k) for k in ("food_sensor", "band", "chamber_band"))
        if not (starting or arming or (changing and config.get("started") is not None)):
            return  # Edits to names and timers, disarming, and closing still work offline.

        band = settings.get("band", None if starting else config.get("band"))
        chamber = settings.get("chamber_band", None if starting else config.get("chamber_band"))
        if (band is not None and not isinstance(band, dict)) or (chamber is not None and not isinstance(chamber, dict)):
            raise ValueError("Invalid temperature band")
        row = self.read()[device["id"]][channel]
        points = row["sensor_readings"]
        groups = sensor_groups(layout)
        selected = draft_food_source(device, groups, config, settings, starting)
        if "food_sensor" in settings and not valid_food_source(device, groups, selected):
            raise ValueError("Select an available food sensor on this probe")
        primary = "ambient" if band and band.get("source") == "ambient" else selected
        required = []
        if starting or arming or "food_sensor" in settings or "band" in settings:
            required.append(primary)
        if chamber is not None:
            if chamber.get("source") != "ambient" or band is not None or not selected:
                raise ValueError("A separate chamber range requires a food point and an ambient sensor")
            required.append("ambient")
        for sid in required:
            if sid in FOOD_POLICIES:
                if not valid_food_source(device, groups, sid) or policy_reading(points, sid, now)["temperature"] is None:
                    requirement = "all four fresh food points" if sid == "food_mean" else "at least one fresh food point"
                    raise ValueError(f"This policy requires {requirement}")
                continue
            point = points.get(sid, {})
            stamp = point.get("epoch")
            if point.get("value") is None or stamp is None or not -60 <= now - stamp <= 120:
                raise ValueError(f"No fresh reading for {sid or 'food sensor'}")

    def snapshot(self):
        return self.engine.snapshot(self.readings, time.time())

    @callback
    def publish(self):
        snapshot = self.snapshot()
        self.hass.states.async_set(
            "sensor.inkbird_cook_control",
            "active" if self.ready else "starting",
            {
                "friendly_name": "Cook Control",
                "version": snapshot["version"],
                "device_count": len(snapshot["devices"]),
                "active_cooks": sum(bool(d["session"]) for d in snapshot["devices"]),
            },
        )
        for listener in tuple(self.listeners):
            listener(snapshot)

    async def initialize(self, _event=None):
        async with self.lock:
            self.engine = Engine(await self.store.async_load())
            self.engine.expire_deliveries(time.time())
            self.engine.discover(discover(self.hass))
            for device in self.engine.data["devices"].values():
                if sid := device["session"]:
                    history = await self.load_archive(sid)
                    if history is None:
                        raise ValueError("An active cooking archive is missing; restore it from backup")
                    self.engine.histories[sid] = history
            if not self.engine.data["migrated"]:
                prefix = state_value(self.hass, "input_text.inkbird_sensor_prefix") or ""
                for key, device in self.engine.data["devices"].items():
                    if not any((c.get("entity") or "").startswith(prefix + "_") for c in device["layout"]):
                        continue
                    self.engine.data["initial_device"] = key
                    for probe in device["layout"]:
                        channel = probe["id"]
                        target = number(state_value(self.hass, f"input_number.inkbird_target_{channel}")) or 0
                        name = state_value(self.hass, f"input_text.inkbird_name_{channel}")
                        armed = state_value(self.hass, f"input_boolean.bbq_probe_{channel}_enabled") == "on"
                        patch = {"target": target, "armed": armed and target > 0}
                        if name and name not in {"unknown", "unavailable"}:
                            patch["name"] = name
                        # Old helpers may contain a food target outside the probe's range.
                        # Leave those helpers untouched; don't arm or clamp an invalid target.
                        if not within_limits(target, sensor_limits(device, channel, "temperature")):
                            patch.update(target=0, armed=False)
                        self.engine.configure(key, channel, patch, time.time())
                        if armed and state_value(self.hass, f"input_text.bbq_last_alert_{channel}") not in {
                            None,
                            "",
                            "unknown",
                            "unavailable",
                        }:
                            config = device["channels"][channel]
                            config["alerted"] = config["generation"]
                self.engine.data["migrated"] = True
            if not self.engine.data.get("preset_migrated"):
                name = state_value(self.hass, "input_text.bbq_custom_name")
                target = number(state_value(self.hass, "input_number.bbq_custom_target"))
                if name in {"unknown", "unavailable"}:
                    name = None
                previous = self.engine.data.get("preset")
                if (not previous or previous == {"name": "Custom", "target": 60}) and (name or target):
                    self.engine.data["preset"] = {
                        "name": name or "Custom",
                        "target": target or 60,
                    }
                self.engine.data["preset_migrated"] = True
            self.engine.initialize_presets()
            self.read()
            await self.save()
            self.ready = True
            self.publish()
        self.remove_timer = async_track_time_interval(self.hass, self.tick, timedelta(seconds=5))
        self.pump()

    async def tick(self, _now=None):
        if not self.ready or self.lock.locked():
            return
        async with self.lock:
            discovered_changes = self.engine.discover(discover(self.hass))
            notices, changed = self.engine.tick(
                self.read(),
                time.time(),
                {
                    "battery": state_value(self.hass, "input_boolean.bbq_battery_alerts") == "on",
                    "stall": state_value(self.hass, "input_boolean.bbq_stall_alerts") == "on",
                    "battery_threshold": number(state_value(self.hass, "input_number.bbq_battery_threshold")) or 10,
                    "rest_minutes": number(state_value(self.hass, "input_number.bbq_rest_minutes")) or 0,
                },
            )
            for notice in notices:
                self.enqueue(notice)
            changed = self.engine.expire_deliveries(time.time()) or changed
            if changed or notices or discovered_changes:
                try:
                    await self.save()
                    for sid in list(self.engine.histories):
                        if self.engine.data["index"][sid]["ended"] is not None:
                            self.engine.histories.pop(sid)
                            self.archive_versions.pop(sid, None)
                except Exception:
                    self.ready = False
                    self.publish()
                    LOGGER.exception("Cook Control storage failed; notification dispatch paused")
                    return
            self.publish()
        self.pump()

    def enqueue(self, notice):
        italian = state_value(self.hass, "input_select.bbq_language") == "Italiano"
        device = self.engine.data["devices"][notice["device_id"]]
        if action_message := self.engine.group_message(notice):
            notice["action_message"] = action_message
        subject = self.engine.notice_subject(notice["device_id"], notice["channel"])
        notice["subject"] = subject
        notice["disambiguate"] = (
            bool(subject)
            and sum(
                self.engine.notice_subject(d["id"], key).casefold() == subject.casefold()
                for d in self.engine.data["devices"].values()
                if d["session"]
                for key, config in d["channels"].items()
                if config["armed"]
            )
            > 1
        )
        unit = "F" if (state_value(self.hass, "input_select.inkbird_unit") or "").endswith("F") else "C"
        message = announcement(notice, device, italian, unit)
        alexa = {entity.entity_id for entity in er.async_get(self.hass).entities.values() if entity.platform == "alexa_media"}
        return self.engine.enqueue(notice, plan(self.hass, notice, device, message, alexa), time.time())

    def pump(self):
        destinations = {
            output.get("guard") or f"{output.get('domain')}.{output.get('service')}"
            for event in self.engine.data["outbox"].values()
            for output in event["outputs"].values()
            if output["state"] in {"queued", "error"}
            and output.get("retryable")
            and output["attempts"] < 3
            and output.get("next_at", 0) <= time.time()
        }
        for destination in destinations:
            task = self.delivery_tasks.get(destination)
            if task is None or task.done():
                self.delivery_tasks[destination] = asyncio.create_task(self.deliver(destination))

    async def deliver(self, destination):
        while self.ready:
            async with self.lock:
                job = next(
                    (
                        (event, key, output)
                        for event in self.engine.data["outbox"].values()
                        for key, output in event["outputs"].items()
                        if (output.get("guard") or f"{output.get('domain')}.{output.get('service')}") == destination
                        and output["state"] in {"queued", "error"}
                        and output.get("retryable")
                        and output["attempts"] < 3
                        and output.get("next_at", 0) <= time.time()
                    ),
                    None,
                )
                if job is None:
                    return
                event, key, output = job
                # The output may have waited while another announcement was playing.
                if (
                    not self.engine.food_notice_in_range(event)
                    or not self.engine.group_notice_current(event, self.readings, time.time())
                    or (
                        event["kind"] == "early"
                        and not self.engine.early_deliverable(
                            event, self.read() if event.get("food_sensor") in FOOD_POLICIES else self.readings, time.time()
                        )
                    )
                    or (event["kind"] in CHAMBER_KINDS | BAND_KINDS and not self.chamber_deliverable(event, time.time()))
                ):
                    output.update(state="cancelled", error=None)
                    await self.save()
                    self.publish()
                    continue
                output.update(state="sending", attempts=output["attempts"] + 1)
                await self.save()
                self.publish()
                request = deepcopy(output)
            try:
                state = await asyncio.wait_for(send(self.hass, request), timeout=10)
                error = None
            except TimeoutError:
                state, error = "unknown", "Timeout: check before retrying"
            except Exception as err:
                state, error = "error", type(err).__name__
            async with self.lock:
                output.update(state=state, error=error, next_at=time.time() + 15 * 2 ** (output["attempts"] - 1))
                device = self.engine.data["devices"].get(event["device_id"], {})
                if (
                    event["kind"] != "test"
                    and device.get("session") == event["session"]
                    and device["channels"][event["channel"]]["generation"] == event["generation"]
                ):
                    self.engine.event(
                        event["device_id"],
                        time.time(),
                        "notification_result",
                        channel=event["channel"],
                        output=key,
                        result=state,
                        error=error,
                    )
                await self.save()
                self.publish()
            if request.get("guard") and state == "accepted":
                await asyncio.sleep(min(20, max(6, len(request["data"].get("message", "")) / 14)))

    async def command(self, action, payload):
        if action == "history":
            return await self.history_page(payload)
        async with self.lock:
            if not self.ready:
                raise ValueError("Cook Control is not ready; check the Home Assistant log")
            key = payload.get("device_id")
            now = time.time()
            if action in {"group_start", "group_phase", "group_timer", "group_finish", "group_finish_dish", "probe_position"}:
                if action == "group_start":
                    self.engine.start_group(payload, now, self.check_dish_readings)
                elif action == "probe_position":
                    channel = payload.get("channel")
                    device = self.engine.data["devices"].get(key, {})
                    config = device.get("channels", {}).get(channel)
                    if (
                        not config
                        or payload.get("expected_session") != device["session"]
                        or payload.get("expected_generation") != config["generation"]
                    ):
                        raise ValueError("This probe has changed; refresh before retrying")
                    self.engine.mark_probe_position(key, channel, payload.get("outside"), now)
                else:
                    group = self.engine.checked_group(payload)
                    if action == "group_phase":
                        self.engine.change_group_phase(group, payload, now, self.check_dish_readings)
                    elif action == "group_timer":
                        self.engine.schedule_group_task(group, payload, now)
                    elif action == "group_finish_dish":
                        self.engine.finish_preparation(group, payload.get("dish_id"), now)
                    else:
                        self.engine.finish_group(group, now)
                await self.save()
                for sid in list(self.engine.histories):
                    if self.engine.data["index"][sid]["ended"] is not None:
                        self.engine.histories.pop(sid)
                        self.archive_versions.pop(sid, None)
                self.read()
                self.publish()
                self.pump()
                return self.snapshot()
            if action == "snapshot":
                self.read()
                return self.snapshot()
            if action == "history_rename":
                sid = payload.get("session_id", "")
                row = self.engine.data["index"].get(sid)
                name = payload.get("name")
                if not row or row.get("ended") is None:
                    raise ValueError("Select an archived cook")
                if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100:
                    raise ValueError("Enter a title of 1 to 100 characters")
                # The index is authoritative for display and export. Leave the
                # original recording (including legacy single-file stores) alone.
                data = deepcopy(self.engine.data)
                data["index"][sid]["name"] = name.strip()
                await self.store.async_save(data)
                row["name"] = name.strip()
                self.publish()
                return deepcopy(row)
            if action in {"preset", "preset_save", "preset_duplicate", "preset_delete", "preset_restore"}:
                self.engine.change_preset(action, payload)
                await self.save()
                self.publish()
                return self.snapshot()
            if action == "retry":
                event = self.engine.data["outbox"].get(payload.get("notice_id"))
                if not event:
                    raise ValueError("Unknown notification")
                if event["kind"] in CHAMBER_KINDS | BAND_KINDS and not self.chamber_deliverable(event, now):
                    raise ValueError("The chamber alert is no longer current")
                if not self.engine.group_notice_current(event, self.read(), now):
                    raise ValueError("The chamber probe is no longer offline")
                selected = {
                    key
                    for key, output in event["outputs"].items()
                    if output["state"] in {"error", "unknown"} and (payload.get("output_id") is None or payload["output_id"] == key)
                }
                self.engine.retry(payload.get("notice_id"), payload.get("output_id"))
                event["created"] = now
                device = self.engine.data["devices"][event["device_id"]]
                italian = state_value(self.hass, "input_select.bbq_language") == "Italiano"
                unit = "F" if (state_value(self.hass, "input_select.inkbird_unit") or "").endswith("F") else "C"
                message = (
                    ("TEST Cook Control: " + device["alias"]) if event["kind"] == "test" else announcement(event, device, italian, unit)
                )
                alexa = {e.entity_id for e in er.async_get(self.hass).entities.values() if e.platform == "alexa_media"}
                fresh_outputs = plan(self.hass, event, device, message, alexa)
                for key in selected:
                    if key in fresh_outputs:
                        event["outputs"][key] = fresh_outputs[key]
                    elif key == "voice":
                        del event["outputs"][key]
                        for name, output in fresh_outputs.items():
                            if name.startswith("echo:") and event["outputs"].get(name, {}).get("state") != "accepted":
                                event["outputs"][name] = output
                    else:
                        event["outputs"][key].update(state="cancelled", error="Destination configuration changed")
                await self.save()
                self.publish()
                self.pump()
                return self.snapshot()
            if key not in self.engine.data["devices"]:
                raise ValueError("Unknown thermometer")
            if action == "start" and "settings" in payload:
                # A start with per-dish settings must identify a probe; plain start is recording-only.
                action = "start_dish"
            group = self.engine.group_for_device(self.engine.data["devices"][key])
            if group and action in {"start", "start_dish", "finish"}:
                raise ValueError("Use the multi-probe cook controls for this thermometer")
            if action == "test":
                device = self.engine.data["devices"][key]
                if not device["layout"]:
                    raise ValueError("No registered probe for this thermometer")
                notice = {
                    "device_id": key,
                    "device_name": device["alias"],
                    "channel": device["layout"][0]["id"],
                    "session": uuid4().hex,
                    "generation": 0,
                    "kind": "test",
                    "name": "TEST",
                    "temperature": None,
                }
                message = (
                    "TEST Cook Control, nessuna cottura: "
                    if state_value(self.hass, "input_select.bbq_language") == "Italiano"
                    else "Cook Control TEST, no cook: "
                ) + device["alias"]
                alexa = {e.entity_id for e in er.async_get(self.hass).entities.values() if e.platform == "alexa_media"}
                self.engine.enqueue(notice, plan(self.hass, notice, device, message, alexa), now)
            elif action in {"configure", "start_dish", "finish_dish", "extend"}:
                channel = payload.get("channel")
                if channel not in self.engine.data["devices"][key]["channels"]:
                    raise ValueError("Unknown channel")
                device = self.engine.data["devices"][key]
                config = device["channels"][channel]
                if ("expected_session" in payload and payload["expected_session"] != device["session"]) or (
                    "expected_generation" in payload and payload["expected_generation"] != config["generation"]
                ):
                    raise ValueError("This dish has changed; refresh before retrying")
                if action == "finish_dish":
                    if group and any(
                        m.get("dish_id")
                        and (m["device_id"], m["channel"], m["session"], m["started"])
                        == (key, channel, device["session"], config.get("started"))
                        for m in group["members"]
                    ):
                        raise ValueError("Use the preparation finish control")
                    self.engine.close_dish(key, channel, now)
                elif action == "extend":
                    hours = number(payload.get("hours", 24))
                    if hours is None or not 1 <= hours <= 48 or not device["session"] or config.get("started") is None:
                        raise ValueError("Select an active dish and 1 to 48 hours")
                    deadline = now + hours * 3600
                    if deadline <= config["expires"]:
                        raise ValueError("Select a deadline later than the current one")
                    config.update(expires=deadline, expiry_warned=False)
                    row = self.engine.data["index"][device["session"]]
                    row["expires"] = max(deadline, row.get("expires", 0))
                    self.engine.histories[row["id"]]["summary"] = deepcopy(row)
                    self.engine.event(key, now, "extended", channel=channel, expires=deadline)
                else:
                    settings = payload.get("settings", {})
                    if (
                        group
                        and action == "configure"
                        and isinstance(settings, dict)
                        and {"name", "target", "armed", "early_delta_c", "food_sensor", "band", "chamber_band"} & settings.keys()
                    ):
                        raise ValueError("Use the multi-probe cook phase controls to change these settings")
                    self.check_dish_readings(
                        device,
                        channel,
                        settings,
                        starting=action == "start_dish",
                        guarded="expected_session" in payload or "expected_generation" in payload,
                        now=now,
                    )
                    self.engine.configure(
                        key,
                        channel,
                        settings,
                        now,
                        payload.get("cook_name", payload.get("name", "")),
                        payload.get("hours", 24),
                        new_dish=action == "start_dish",
                    )
            elif action == "rename":
                name = payload.get("name")
                if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100:
                    raise ValueError("Enter a name of 1 to 100 characters")
                self.engine.data["devices"][key]["alias"] = name.strip()
                self.engine.event(key, now, "renamed", name=name.strip())
            elif action == "start":
                self.engine.start(key, now, payload.get("name", ""), payload.get("hours", 24))
            elif action == "finish":
                if "expected_session" in payload and self.engine.data["devices"][key]["session"] != payload["expected_session"]:
                    raise ValueError("This cook has changed")
                sid = self.engine.finish(key, now)
                await self.save()
                self.engine.histories.pop(sid, None)
            elif action in {"snooze", "rest", "dismiss"}:
                channel = payload.get("channel")
                if channel not in self.engine.data["devices"][key]["channels"]:
                    raise ValueError("Unknown channel")
                if "expected_generation" in payload and (
                    self.engine.data["devices"][key]["session"] != payload.get("expected_session")
                    or self.engine.data["devices"][key]["channels"][channel]["generation"] != payload["expected_generation"]
                ):
                    raise ValueError("That notification belongs to an older cook")
                minutes = self.engine.data["devices"][key]["channels"][channel].get("rest_minutes") if action == "rest" else None
                if minutes is None:
                    minutes = number(state_value(self.hass, f"input_number.bbq_{action}_minutes"))
                minutes = 5 if minutes is None else minutes
                self.engine.reminder(key, channel, action, minutes, now)
            else:
                raise ValueError("Unknown action")
            await self.save()
            self.read()
            self.publish()
            self.pump()
            return self.snapshot()

    async def shutdown(self, _event=None):
        self.ready = False
        if self.remove_timer:
            self.remove_timer()
        tasks = list(self.delivery_tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        async with self.lock:
            await self.save()

    async def mobile_action(self, event):
        match = re.fullmatch(r"COOK:([a-f0-9]{32}):([1-4]):(\d+):(snooze|rest|dismiss)", event.data.get("action", ""))
        if not match:
            return
        sid, channel, generation, action = match.groups()
        # Old mobile buttons cannot affect a later cook or a changed target.
        for key, device in self.engine.data["devices"].items():
            if device["session"] == sid and channel in device["channels"] and device["channels"][channel]["generation"] == int(generation):
                await self.command(
                    action, {"device_id": key, "channel": channel, "expected_session": sid, "expected_generation": int(generation)}
                )
                break


@websocket_api.websocket_command(
    {"type": "inkbird_cook_control/command", vol.Required("action"): str, vol.Optional("payload", default={}): dict}
)
@websocket_api.require_admin
@websocket_api.async_response
async def command(hass, connection, msg):
    try:
        result = await hass.data[DOMAIN].command(msg["action"], msg["payload"])
        connection.send_result(msg["id"], result)
    except (ValueError, KeyError, TypeError) as err:
        connection.send_error(msg["id"], "invalid_request", str(err))


@websocket_api.websocket_command({"type": "inkbird_cook_control/subscribe"})
@websocket_api.require_admin
@callback
def subscribe(hass, connection, msg):
    manager = hass.data[DOMAIN]

    @callback
    def send(snapshot):
        connection.send_event(msg["id"], snapshot)

    manager.listeners.add(send)
    connection.subscriptions[msg["id"]] = lambda: manager.listeners.discard(send)
    connection.send_result(msg["id"])
    send(manager.snapshot())


async def async_setup(hass, _config):
    manager = hass.data[DOMAIN] = Manager(hass)
    websocket_api.async_register_command(hass, command)
    websocket_api.async_register_command(hass, subscribe)
    hass.bus.async_listen("mobile_app_notification_action", manager.mobile_action)
    hass.bus.async_listen_once("homeassistant_stop", manager.shutdown)

    async def service_handler(call):
        if call.context.user_id:
            user = await hass.auth.async_get_user(call.context.user_id)
            if user is None or not user.is_admin:
                raise ValueError("Cook Control requires administrator access")
        await manager.command(call.service, dict(call.data))

    for action in (
        "configure",
        "group_start",
        "group_phase",
        "group_timer",
        "group_finish",
        "group_finish_dish",
        "probe_position",
        "start",
        "finish",
        "start_dish",
        "finish_dish",
        "extend",
        "rename",
        "rest",
        "snooze",
        "dismiss",
        "retry",
        "test",
    ):
        hass.services.async_register(DOMAIN, action, service_handler)
    if hass.is_running:
        await manager.initialize()
    else:
        hass.bus.async_listen_once("homeassistant_started", manager.initialize)
    return True
