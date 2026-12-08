"""Independent cooks and restart-safe alert latches. No Home Assistant imports."""

import math
from copy import copy, deepcopy
from decimal import Decimal
from uuid import uuid4

FRESH_SECONDS = 120
READY_SECONDS = 30
SAMPLE_SECONDS = 30
DEFAULT_HOURS = 24
CHAMBER_LOSS_SECONDS = 90
BUILTIN_STEAK_SETTINGS = {"target": 54, "early_delta_c": 5}


def duration_hours(value):
    hours = number(value)
    if isinstance(value, bool) or hours is None or not 1 <= hours <= 48:
        raise ValueError("Duration must be between 1 and 48 hours")
    return hours


def channel_defaults(name, generation=0):
    return {
        "name": name,
        "target": 0,
        "early_delta_c": 0,
        "armed": False,
        "generation": generation,
        "alerted": None,
        "snooze": None,
        "rest": None,
        "rest_auto": False,
        "rest_minutes": None,
        "stall": {"enabled": None, "minutes": 45, "rate": 1, "min_temp": 40},
    }


def number(value):
    try:
        result = float(value)
        return result if math.isfinite(result) else None
    except (TypeError, ValueError, OverflowError):
        return None


def fresh(reading, now):
    epoch = number(reading.get("epoch"))
    return epoch is not None and -60 <= now - epoch <= FRESH_SECONDS and number(reading.get("temperature")) is not None


def food_in_position(config, reading):
    return not config.get("outside_food") and ("position_at" not in config or (number(reading.get("epoch")) or 0) >= config["position_at"])


NUMBERED_FOOD = ("food_1", "food_2", "food_3", "food_4")
FOOD_POINTS = {"temperature", *NUMBERED_FOOD}
MULTI_MODELS = {"int14s_bw", "int12e_bw"}
FOOD_POLICIES = {"first_to_target", "food_mean"}
CHAMBER_KINDS = {"chamber_high", "chamber_low"}
BAND_KINDS = {"band_high", "band_low"}
PREPARATION_KINDS = {"preparation_early", "preparation_target"}


def sensor_groups(layout):
    if "temperature_sensors" not in layout:
        return {
            **({"temperature": "food"} if layout.get("entity") else {}),
            **({"ambient": "ambient"} if layout.get("ambient_entity") else {}),
        }
    return {
        s["id"]: s["group"]
        for s in layout["temperature_sensors"] or ()
        if s.get("entity")
        and ((s.get("group") == "food" and s.get("id") in FOOD_POINTS) or (s.get("group") == "ambient" and s.get("id") == "ambient"))
    }


def first_food(groups):
    return next((sid for sid, group in groups.items() if group == "food"), None)


def new_food_source(device, groups):
    if device["model"] in MULTI_MODELS:
        return "first_to_target" if any(groups.get(sid) == "food" for sid in NUMBERED_FOOD) else None
    return first_food(groups)


def valid_food_source(device, groups, source):
    if device["model"] in MULTI_MODELS and source == "temperature":
        return False
    return isinstance(source, str) and (
        groups.get(source) == "food" or (source in FOOD_POLICIES and new_food_source(device, groups) == "first_to_target")
    )


def draft_food_source(device, groups, config, settings, starting):
    if "food_sensor" in settings:
        return settings["food_sensor"]
    if starting or (
        settings.get("armed") is True and not config["armed"] and config.get("started") is None and not config.get("food_source_explicit")
    ):
        return new_food_source(device, groups)
    return config.get("food_sensor", first_food(groups))


def policy_reading(points, source, now):
    # These profiles have four physical food points even with a partial registry.
    # Never consult flat aliases, the ambient head or a synthetic average entity.
    usable = []
    for sid in NUMBERED_FOOD:
        p = points.get(sid) or {}
        value, epoch = number(p.get("value")), number(p.get("epoch"))
        if value is not None and -10 <= value <= 100 and fresh({"temperature": value, "epoch": epoch}, now):
            usable.append((value, epoch))
    count = len(usable)
    hot = max(usable) if count else (None, None)
    stats = {"min": min(usable)[0] if count else None, "max": hot[0], "fresh_count": count, "total_count": len(NUMBERED_FOOD)}
    if source == "food_mean":
        operand = (math.fsum(v for v, _ in usable) / count, min(t for _, t in usable)) if count == len(NUMBERED_FOOD) else (None, None)
    else:
        operand = hot
    return {"temperature": operand[0], "epoch": operand[1], "food_stats": stats}


def probe_layout(device, channel):
    return next((item for item in device["layout"] if item["id"] == channel), {})


def chamber_source(device, channel):
    groups = sensor_groups(probe_layout(device, channel))
    if device["model"] == "iht2pb":
        return "temperature" if channel in {"2", "3"} and groups.get("temperature") == "food" else None
    if device["model"] == "int11i_b" or (device["model"] == "int12_bw" and channel == "2"):
        return None
    return "ambient" if groups.get("ambient") == "ambient" else None


def sensor_limits(device, channel, point):
    model = device["model"]
    if point == "ambient" and (model in {"int14_bw", "int14s_bw", "int12e_bw"} or (model == "int12_bw" and channel == "1")):
        return (0, 300)
    if (model in {"int14_bw", "int11i_b", "int12_bw"} and point == "temperature") or (
        model in MULTI_MODELS and (point in NUMBERED_FOOD or point in FOOD_POLICIES)
    ):
        return (-10, 100)
    if model == "iht2pb" and channel in {"1", "2", "3"} and point == "temperature":
        return (-50, 300)
    return None


def within_limits(value, limits):
    value = number(value)
    return value is not None and (limits is None or limits[0] <= value <= limits[1])


def probe_label(device, channel):
    return probe_layout(device, channel).get("name") or device.get("missing_probe_names", {}).get(channel) or f"Probe {channel}"


def probe_reading(device, channel, raw, now):
    """Project the chosen physical point without substituting a sibling's value or epoch."""
    raw = raw or {}
    layout = probe_layout(device, channel)
    groups = sensor_groups(layout)
    selected = device["channels"][channel].get("food_sensor", first_food(groups))
    policy = selected in FOOD_POLICIES and device["model"] in MULTI_MODELS
    if not layout:
        return {
            "food_sensor": selected,
            "temperature": None,
            "epoch": None,
            "ambient": None,
            "ambient_epoch": None,
            "sensor_readings": {},
            **(policy_reading({}, selected, now) if policy else {}),
        }
    if "sensor_readings" not in raw and "temperature_sensors" not in layout:
        row = {**raw, "food_sensor": selected}
        for sid, stamp in (("temperature", "epoch"), ("ambient", "ambient_epoch")):
            if sid in groups and number(raw.get(sid)) is not None and not within_limits(raw[sid], sensor_limits(device, channel, sid)):
                row["sensor_freshness_sources"] = {**row.get("sensor_freshness_sources", {}), sid: "outside_sensor_range"}
            if (
                sid not in groups
                or (sid == "temperature" and (selected != sid or device["model"] in MULTI_MODELS))
                or not within_limits(raw.get(sid), sensor_limits(device, channel, sid))
            ):
                row.update({sid: None, stamp: None})
        if policy:
            row.update(policy_reading({}, selected, now))
        return row
    points = {}
    sources = dict(raw.get("sensor_freshness_sources", {}))
    for sid in groups:
        if "sensor_readings" in raw:
            point = (raw["sensor_readings"] or {}).get(sid) or {}
            value, epoch = point.get("value"), point.get("epoch")
        elif sid == "temperature":
            value, epoch = raw.get("temperature"), raw.get("epoch")
        elif sid == "ambient":
            value, epoch = raw.get("ambient"), raw.get("ambient_epoch")
        else:
            value = epoch = None  # A flat value cannot identify a numbered food point.
        if number(value) is not None and not within_limits(value, sensor_limits(device, channel, sid)):
            sources[sid] = "outside_sensor_range"
        points[sid] = (
            {"value": number(value), "epoch": number(epoch)}
            if within_limits(value, sensor_limits(device, channel, sid))
            else {"value": None, "epoch": None}
        )
    food = points.get(selected, {}) if groups.get(selected) == "food" and valid_food_source(device, groups, selected) else {}
    ambient = points.get("ambient", {})
    return {
        **raw,
        "food_sensor": selected,
        "sensor_readings": points,
        "sensor_freshness_sources": sources,
        "temperature": food.get("value"),
        "epoch": food.get("epoch"),
        "ambient": ambient.get("value"),
        "ambient_epoch": ambient.get("epoch"),
        **(policy_reading(points, selected, now) if policy else {}),
    }


def sampled_temperature(sample, channel, selected):
    point = sample["channels"].get(channel, {})
    if point.get("outside_food"):
        return None
    if selected in FOOD_POLICIES:
        return policy_reading(point.get("sensor_readings", {}), selected, sample["at"])["temperature"]
    if "sensor_readings" not in point:
        return point.get("temperature") if point.get("food_sensor", "temperature") == selected else None
    sensor = point["sensor_readings"].get(selected, {})
    return sensor.get("value") if fresh({"temperature": sensor.get("value"), "epoch": sensor.get("epoch")}, sample["at"]) else None


def early_threshold(target, delta, source):
    if source in FOOD_POLICIES:
        # Preserve the configured decimal boundary; never round the operand to display precision.
        return float(Decimal(str(target)) - Decimal(str(delta)))
    return round(target - delta, 6)


def food_or_phase(device, channel, name):
    layout_name = probe_label(device, channel)
    generic = {layout_name.casefold(), f"sonda {channel}", f"probe {channel}"}
    if device["model"] == "iht2pb":
        position = int(channel) - 1
        generic.update({"punta integrata"} if not position else {f"esterna {position}", f"sonda esterna {position}"})
    return "" if name.strip().casefold() in generic else name.strip()


class Engine:
    """All mutations are serialized by the HA adapter; timestamps are UTC epochs."""

    def __init__(self, data=None):
        self.data = deepcopy(data) if data else {"devices": {}, "index": {}, "migrated": False}
        self.histories = {}
        self.pending = {}
        self.live_history = {}
        self.stall_tracking = {}
        self.options = {}
        self.data.setdefault("outbox", {})
        self.data.setdefault("cook_groups", {})
        for preset in self.data.get("presets", []):
            if preset.get("builtin") is True and preset["id"] == "food-steak":
                preset.update(BUILTIN_STEAK_SETTINGS)
        for event in self.data["outbox"].values():
            for output in event["outputs"].values():
                if output["state"] == "sending":
                    output.update(state="unknown", error="Interrupted during delivery; retry manually")

    def preset_library(self):
        """Build the initial collection only after the adapter has read legacy helpers."""
        if "presets" in self.data:
            return self.data["presets"]
        rows = [
            {"id": f"food-{slug}", "name": name, **settings, "profile": "food", "builtin": True}
            for slug, name, settings in (
                ("brisket", "Beef Brisket", {"target": 93}),
                ("chicken", "Chicken", {"target": 74}),
                ("steak", "Medium Steak", BUILTIN_STEAK_SETTINGS),
                ("ribs", "Pork Ribs", {"target": 90}),
                ("salmon", "Salmon", {"target": 52}),
            )
        ]
        for profile, name in (
            ("cold_smoke", "Affumicatura a freddo"),
            ("hot_smoke", "Affumicatura a caldo"),
            ("chamber", "Camera di cottura"),
        ):
            rows.append(
                {
                    "id": f"process-{profile}",
                    "name": name,
                    "target": 0,
                    "profile": profile,
                    "builtin": True,
                    "band": {"source": "ambient", "low": None, "high": None, "delay": 2, "margin": 1},
                }
            )
        legacy = self.data.get("preset") or {}
        target = number(legacy.get("target"))
        name = legacy.get("name")
        if isinstance(name, str) and name.strip() and target is not None and 0 < target <= 350:
            rows.append({"id": "legacy-custom", "name": name.strip(), "target": target, "profile": "food", "builtin": False})
        return rows

    def initialize_presets(self):
        self.data["presets"] = self.preset_library()

    def change_preset(self, action, payload):
        rows = self.preset_library()
        pid = payload.get("id")
        existing = next((p for p in rows if p["id"] == pid), None)
        if (pid is not None or action not in {"preset", "preset_save"}) and existing is None:
            raise ValueError("Unknown preset")
        if existing and existing.get("builtin") and action != "preset_duplicate":
            raise ValueError("Duplicate the built-in preset to make a personal version")
        if existing and existing.get("deleted") and action != "preset_restore":
            raise ValueError("Restore the deleted preset first")
        if action in {"preset_delete", "preset_restore"}:
            existing["deleted"] = action == "preset_delete"
        elif action == "preset_duplicate":
            copy_name = payload.get("name", existing["name"][:93] + " (copy)")
            if not isinstance(copy_name, str) or not 1 <= len(copy_name.strip()) <= 100:
                raise ValueError("Enter a preset name of 1 to 100 characters")
            rows.append({**deepcopy(existing), "id": uuid4().hex, "name": copy_name.strip(), "builtin": False, "deleted": False})
        elif action in {"preset", "preset_save"}:
            name, profile = payload.get("name"), payload.get("profile", "food")
            if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100:
                raise ValueError("Enter a preset name of 1 to 100 characters")
            record = {"id": pid or uuid4().hex, "name": name.strip(), "profile": profile, "builtin": False, "deleted": False}
            if profile == "food":
                target = number(payload.get("target"))
                if isinstance(payload.get("target"), bool) or target is None or not 0 < target <= 350 or payload.get("band") is not None:
                    raise ValueError("Enter a food target above 0 and up to 350 C")
                record["target"] = target
            elif profile in ("cold_smoke", "hot_smoke", "chamber"):
                rule = payload.get("band")
                if (
                    not isinstance(rule, dict)
                    or not isinstance(rule.get("source"), str)
                    or any(isinstance(rule.get(field), bool) for field in ("high", "low", "delay", "margin"))
                ):
                    raise ValueError("Invalid process band")
                record.update(target=0, band=self.validate_band(rule))
            else:
                raise ValueError("Unknown preset profile")
            if existing is None:
                rows.append(record)
            else:
                rows[rows.index(existing)] = record
            if action == "preset":  # Cached single-slot clients can still save without erasing any personal recipe.
                self.data["preset"] = {"name": record["name"], "target": record["target"]}
        else:
            raise ValueError("Unknown preset action")
        self.data["presets"] = rows

    def discover(self, descriptors):
        # A cached layout is not evidence that a head is still registered.
        descriptors = list(descriptors)
        found = {item["id"] for item in descriptors}
        descriptors.extend(
            {"id": key, "layout": [], "inspection": [], "epochs": []}
            for key, device in self.data["devices"].items()
            if key not in found and (device["layout"] or device.get("inspection"))
        )
        changed = False
        for descriptor in descriptors:
            key = descriptor["id"]
            device = self.data["devices"].setdefault(key, {"channels": {}, "session": None})
            previous = device.get("layout", [])
            if previous != descriptor["layout"] or descriptor.get("inspection") != device.get("inspection"):
                changed = True
            present = {item["id"] for item in descriptor["layout"]}
            missing = {cid: label for cid, label in device.get("missing_probe_names", {}).items() if cid not in present}
            alias = device.get("alias")
            for item in previous:
                cid = item["id"]
                if cid not in present:
                    missing[cid] = item["name"]
                    self.pending.pop((key, cid), None)
                    self.pending.pop((key, cid, "band"), None)
                    self.pending.pop((key, cid, "chamber_band"), None)
                    self.stall_tracking.pop((key, cid), None)
                    self.cancel_deliveries(key, cid)
            device.update(deepcopy(descriptor))
            if missing:
                device["missing_probe_names"] = missing
            else:
                device.pop("missing_probe_names", None)
            if alias is not None:
                device["alias"] = alias
            elif "alias" not in device:
                handhelds = sum(d.get("model") == "iht2pb" for d in self.data["devices"].values())
                device["alias"] = {"int14_bw": "Station BBQ", "iht2pb": f"Termometro portatile {handhelds}"}.get(
                    device["model"], device["name"]
                )
            for channel in descriptor["layout"]:
                device["channels"].setdefault(
                    channel["id"],
                    channel_defaults(channel["name"]),
                )
                config = device["channels"][channel["id"]]
                groups = sensor_groups(channel)
                default = first_food(groups) if config["armed"] or config.get("started") is not None else new_food_source(device, groups)
                if "temperature_sensors" in channel and default:
                    config.setdefault("food_sensor", default)
            for cid, config in device["channels"].items():
                config.setdefault("early_delta_c", 0)
                config.setdefault("rest_auto", True)
                config.setdefault("rest_minutes", None)
                config.setdefault("stall", {"enabled": None, "minutes": 45, "rate": 1, "min_temp": 40})
                # Keep the dish, its original settings and archive for correction.
                # Never reinterpret a persisted chamber rule as a food alert.
                if config["armed"] and config.get("band") is not None and not self.rule_valid(device, cid, config["band"]):
                    config.update(armed=False, snooze=None, rest=None)
                    config.pop("band_state", None)
                    self.pending.pop((key, cid, "band"), None)
                    self.cancel_deliveries(key, cid)
                    changed = True
        return changed

    def start(self, key, now, name="", hours=DEFAULT_HOURS):
        device = self.data["devices"][key]
        if device["session"]:
            return device["session"]
        sid = uuid4().hex
        deadline = now + duration_hours(hours) * 3600
        row = {
            "id": sid,
            "device_id": key,
            "device_name": device["alias"],
            "model": device["model"],
            "name": str(name).strip()[:100] or device["alias"],
            "named": bool(str(name).strip()),
            "started": now,
            "expires": deadline,
            "ended": None,
            "layout": [{**deepcopy(channel), "name": device["channels"][channel["id"]]["name"]} for channel in device["layout"]],
            "sample_count": 0,
        }
        self.data["index"][sid] = row
        self.histories[sid] = {"summary": deepcopy(row), "samples": [], "events": []}
        device["session"] = sid
        # A new cook is a new alert generation, without changing targets or names.
        for config in device["channels"].values():
            config.update(generation=config["generation"] + 1, alerted=None, snooze=None, rest=None)
        return sid

    def event(self, key, now, kind, **details):
        sid = self.data["devices"][key]["session"]
        if sid and sid in self.histories:
            self.histories[sid]["events"].append({"at": now, "kind": kind, **details})

    @staticmethod
    def group_text(value, limit=100, optional=False):
        if not isinstance(value, str) or len(value.strip()) > limit or (not optional and not value.strip()):
            raise ValueError(f"Enter text within {limit} characters")
        return value.strip()

    def group_probe(self, member):
        device = self.data["devices"].get(member["device_id"], {})
        config = device.get("channels", {}).get(member["channel"], {})
        if device.get("session") == member["session"] and config.get("started") == member["started"]:
            return device, config
        return None, None

    def groups(self):
        return self.data["cook_groups"]

    def group_for_device(self, device):
        return next(
            (
                g
                for g in self.groups().values()
                if g["ended"] is None and any(m["device_id"] == device["id"] and m["session"] == device["session"] for m in g["members"])
            ),
            None,
        )

    def checked_group(self, payload):
        ident, revision = payload.get("group_id"), payload.get("expected_revision")
        group = self.groups().get(ident) if isinstance(ident, str) else None
        if not group or group["ended"] is not None or type(revision) is not int or group["revision"] != revision:
            raise ValueError("This cook has changed; refresh before retrying")
        return group

    def group_configuration(self, plan, now):
        # Validate all members first. Only the validation copy sees tentative settings.
        draft = copy(self)
        draft.data = deepcopy(self.data)
        draft.pending = deepcopy(self.pending)
        draft.stall_tracking = deepcopy(self.stall_tracking)
        draft.histories = {sid: {**h, "events": h["events"].copy()} for sid, h in self.histories.items()}
        for engine in (draft, self):
            for key, channel, patch, name in plan:
                engine.configure(key, channel, patch, now, name or "", new_dish=name is not None)

    def group_settings(self, phase, role, source):
        if role == "reference":
            target, delta = phase.get("target"), phase.get("early_delta_c", 0)
            if isinstance(target, bool) or number(target) is None or number(target) <= 0:
                raise ValueError("Set the food target")
            return {"target": target, "early_delta_c": delta, "armed": True, "rest_auto": False}
        if role == "chamber":
            rule = phase.get("band")
            if not isinstance(rule, dict) or not source or rule.get("source") not in (None, source):
                raise ValueError("Set a chamber range for the selected probe")
            return {"band": {**rule, "source": source}, "armed": True}
        return {"target": 0, "armed": False}

    def group_phase(self, payload, now):
        phase = payload.get("phase")
        if not isinstance(phase, dict) or set(phase) - {
            "name",
            "target",
            "early_delta_c",
            "band",
            "early_message",
            "target_message",
            "dishes",
        }:
            raise ValueError("Invalid phase")
        result = {**phase, "name": self.group_text(phase.get("name")), "at": now}
        if "dishes" in phase:
            rules = phase["dishes"]
            if not isinstance(rules, dict) or len(rules) > 8:
                raise ValueError("Invalid preparation thresholds")
            result["dishes"] = {key: self.preparation_rule(rule) for key, rule in rules.items()}
        else:
            result.update(self.group_action_text(phase))
        return result

    def group_action_text(self, rule):
        return {k: self.group_text(rule.get(k, ""), 160, optional=True) for k in ("early_message", "target_message")}

    def preparation_rule(self, rule):
        if not isinstance(rule, dict) or set(rule) - {"target", "early_delta_c", "early_message", "target_message", "probe_alerts"}:
            raise ValueError("Invalid preparation thresholds")
        target, lead = rule.get("target"), rule.get("early_delta_c", 0)
        probe_alerts = rule.get("probe_alerts", False)
        if (
            type(target) not in (int, float)
            or not within_limits(target, (0.01, 350))
            or (type(lead) not in (int, float) or not within_limits(lead, (0, 40)) or not isinstance(probe_alerts, bool))
        ):
            raise ValueError("Set a valid food target and early alert")
        return {"target": target, "early_delta_c": lead, "probe_alerts": probe_alerts, **self.group_action_text(rule)}

    @staticmethod
    def preparation_settings(rule, member_count):
        # A one-probe preparation already announces that probe's result.
        return {
            "target": rule["target"],
            "early_delta_c": rule["early_delta_c"],
            "armed": rule.get("probe_alerts", False) and member_count > 1,
            "rest_auto": False,
            "stall": {"enabled": False},
        }

    def start_group(self, payload, now, check):
        name, phase = self.group_text(payload.get("name")), self.group_phase(payload, now)
        members = payload.get("members")
        if not isinstance(members, list) or not 2 <= len(members) <= 8 or not all(isinstance(m, dict) for m in members):
            raise ValueError("Select 2 to 8 probes")
        roles = [m.get("role") for m in members]
        dishes = payload.get("dishes")
        if dishes is None:
            if (
                "dishes" in phase
                or roles.count("reference") != 1
                or roles.count("chamber") > 1
                or any(r not in ("reference", "food", "chamber") for r in roles)
            ):
                raise ValueError("Choose one reference food probe and at most one chamber probe")
        else:
            if not isinstance(dishes, dict) or not 1 <= len(dishes) <= 8 or any(key not in tuple("12345678") for key in dishes):
                raise ValueError("Choose one or more preparations")
            dishes = {key: {"name": self.group_text(label), "started": now, "ended": None, "revision": 0} for key, label in dishes.items()}
            if len({dish["name"].casefold() for dish in dishes.values()}) != len(dishes):
                raise ValueError("Use a different name for each preparation")
            if phase.get("dishes", {}).keys() != dishes.keys() or roles.count("chamber") > 1:
                raise ValueError("Set the thresholds for each preparation and choose at most one chamber probe")
            assigned = set()
            for m in members:
                key = m.get("dish_id")
                if m.get("role") == "food" and isinstance(key, str) and key in dishes:
                    assigned.add(key)
                elif m.get("role") != "chamber" or key is not None:
                    raise ValueError("Assign each food probe to one preparation")
            if assigned != dishes.keys():
                raise ValueError("Assign at least one probe to every preparation")
        plan, seen = [], set()
        for member in members:
            key, channel, role = (member.get(k) for k in ("device_id", "channel", "role"))
            if not isinstance(key, str) or not isinstance(channel, str) or (key, channel) in seen:
                raise ValueError("Each probe can only be assigned once")
            seen.add((key, channel))
            device = self.data["devices"].get(key, {})
            config = device.get("channels", {}).get(channel)
            if (
                not config
                or device.get("session") is not None
                or device["session"] != member.get("expected_session")
                or (config["generation"] != member.get("expected_generation") or config.get("started") is not None or config["armed"])
            ):
                raise ValueError("Probe is no longer free; refresh before retrying")
            dish_id = member.get("dish_id") if dishes else None
            patch = (
                self.preparation_settings(phase["dishes"][dish_id], sum(m.get("dish_id") == dish_id for m in members))
                if dish_id
                else self.group_settings(phase, role, chamber_source(device, channel))
            )
            patch["name"] = self.group_text(member.get("name"))
            if member.get("food_sensor") is not None:
                if role == "chamber":
                    raise ValueError("Select the food point only on meat probes")
                patch["food_sensor"] = member["food_sensor"]
            check(device, channel, patch, starting=True, guarded=True, now=now)
            plan.append((key, channel, patch, name))
        self.group_configuration(plan, now)
        ident = uuid4().hex
        group = {
            "id": ident,
            "name": name,
            "started": now,
            "ended": None,
            "revision": 0,
            "members": [],
            "phases": [phase],
            "tasks": {},
            "checkpoints": [],
        }
        if dishes is not None:
            group["dishes"] = dishes
        for member, (key, channel, patch, _) in zip(members, plan):
            device = self.data["devices"][key]
            config = device["channels"][channel]
            group["members"].append(
                {
                    "device_id": key,
                    "channel": channel,
                    "session": device["session"],
                    "started": config["started"],
                    "role": member["role"],
                    "name": patch["name"],
                    "device_name": device["alias"],
                    **({"dish_id": member["dish_id"]} if dishes and member.get("dish_id") else {}),
                    "source": config["band"]["source"]
                    if member["role"] == "chamber"
                    else probe_reading(device, channel, {}, now)["food_sensor"],
                }
            )
            self.event(key, now, "cook_group", group_id=ident, channel=channel, role=member["role"])
        self.groups()[ident] = group

    def change_group_phase(self, group, payload, now, check):
        phase = self.group_phase(payload, now)
        dishes = group.get("dishes")
        active_dishes = {key for key, dish in (dishes or {}).items() if dish["ended"] is None}
        if ("dishes" in phase) != (dishes is not None) or (dishes is not None and phase["dishes"].keys() != active_dishes):
            raise ValueError("Set the thresholds for each active preparation")
        plan = []
        for member in group["members"]:
            dish_id = member.get("dish_id")
            device, config = self.group_probe(member)
            if (member["role"] == "food" and dish_id not in active_dishes) or (
                dishes is not None and member["role"] == "chamber" and not config
            ):
                continue
            if not config or (config.get("outside_food") and not dish_id):
                raise ValueError("The reference and chamber probes must be active")
            key, channel, role = member["device_id"], member["channel"], member["role"]
            patch = (
                self.preparation_settings(phase["dishes"][dish_id], sum(m.get("dish_id") == dish_id for m in group["members"]))
                if dish_id
                else self.group_settings(phase, role, chamber_source(device, channel))
            )
            check(device, channel, patch, starting=False, guarded=True, now=now)
            plan.append((key, channel, patch, None))
        self.group_configuration(plan, now)
        for key in active_dishes:
            prev = group["phases"][-1]["dishes"][key]
            if any(prev[k] != phase["dishes"][key][k] for k in ("target", "early_delta_c")):
                self.reset_preparation_alerts(group, key, now)
        group["phases"].append(phase)
        group["revision"] += 1
        for key in {key for key, *_ in plan}:
            self.event(key, now, "cook_phase", group_id=group["id"], name=phase["name"])

    def mark_probe_position(self, key, channel, outside, now):
        device = self.data["devices"].get(key, {})
        config = device.get("channels", {}).get(channel)
        if not isinstance(outside, bool) or not config or config.get("band") or config.get("started") is None:
            raise ValueError("Select an active food probe")
        if bool(config.get("outside_food")) == outside:
            return
        config["outside_food"] = outside
        config["position_at"] = now
        self.pending.pop((key, channel), None)
        self.stall_tracking.pop((key, channel), None)
        if outside:
            for kind in ("early", "target", "stall", "snooze"):
                self.cancel_deliveries(key, channel, kind)
        self.event(key, now, "probe_outside_food" if outside else "probe_in_food", channel=channel)

    def schedule_group_task(self, group, payload, now):
        kind = payload.get("kind")
        if kind not in ("check", "finish"):
            raise ValueError("Invalid cook timer")
        if payload.get("minutes") is None:
            group["tasks"].pop(kind, None)
        else:
            minutes = number(payload["minutes"])
            if isinstance(payload["minutes"], bool) or minutes is None or not 1 <= minutes <= 1440:
                raise ValueError("Choose 1 to 1440 minutes")
            at = now + minutes * 60
            active = [c["expires"] for m in group["members"] if (c := self.group_probe(m)[1])]
            if not active or at >= min(active):
                raise ValueError("The timer must end before the recording deadline")
            group["tasks"][kind] = {"at": at, **({"message": self.group_text(payload.get("message"), 160)} if kind == "check" else {})}
        group["revision"] += 1

    def finish_group(self, group, now):
        for m in group["members"]:
            if self.group_probe(m)[1]:
                self.close_dish(m["device_id"], m["channel"], now)
        for key, dish in group.get("dishes", {}).items():
            if dish["ended"] is None:
                self.end_preparation(group, key, now)
        group.update(ended=now, tasks={}, revision=group["revision"] + 1)

    def finish_preparation(self, group, dish_id, now):
        dish = group.get("dishes", {}).get(dish_id) if isinstance(dish_id, str) else None
        if not dish or dish["ended"] is not None:
            raise ValueError("This preparation is not active")
        for m in group["members"]:
            if m.get("dish_id") == dish_id and self.group_probe(m)[1]:
                self.close_dish(m["device_id"], m["channel"], now)
        self.end_preparation(group, dish_id, now)
        group["revision"] += 1
        if not any(self.group_probe(m)[1] for m in group["members"]):
            group.update(ended=now, tasks={})

    def end_preparation(self, group, dish_id, now):
        group["dishes"][dish_id]["ended"] = now
        self.pending.pop((group["id"], dish_id, "preparation"), None)
        self.cancel_preparation_deliveries(group["id"], dish_id)

    def cancel_preparation_deliveries(self, group_id, dish_id, kind=None):
        for notice in self.data["outbox"].values():
            if notice.get("group_id") != group_id or notice.get("dish_id") != dish_id or (kind and notice["kind"] != kind):
                continue
            for output in notice["outputs"].values():
                if output["state"] in {"queued", "error"}:
                    output["state"] = "cancelled"
                elif output["state"] == "sending":
                    output["retryable"] = False

    def reset_preparation_alerts(self, group, dish_id, now):
        dish = group["dishes"][dish_id]
        dish.update(revision=dish["revision"] + 1, since=now, early=None, reached=False)
        dish.pop("notice_id", None)
        self.pending.pop((group["id"], dish_id, "preparation"), None)
        self.cancel_preparation_deliveries(group["id"], dish_id)

    def preparation_reading(self, group, dish_id, readings, now):
        members = [m for m in group["members"] if m.get("dish_id") == dish_id]
        since = group["dishes"][dish_id].get("since", group["started"])
        available = []
        for m in members:
            key, channel = m["device_id"], m["channel"]
            device, config = self.group_probe(m)
            if not config:
                continue
            row = probe_reading(device, channel, readings.get(key, {}).get(channel, {}), now)
            if fresh(row, now) and food_in_position(config, row) and row["epoch"] >= since and row["food_sensor"] == m["source"]:
                available.append((row["temperature"], m))
        total, count = len(members), len(available)
        lowest = min(available, key=lambda x: x[0]) if total and count == total else None
        return lowest, count, total

    def advance_preparations(self, group, readings, now):
        notices, changed = [], False
        for key, dish in group.get("dishes", {}).items():
            if dish["ended"] is not None:
                continue
            member_rows = [(m, self.group_probe(m)[1]) for m in group["members"] if m.get("dish_id") == key]
            if not any(c for _, c in member_rows):
                ends = [
                    d["ended"]
                    for m, _ in member_rows
                    for d in self.data["index"].get(m["session"], {}).get("dishes", [])
                    if d["channel"] == m["channel"] and d["started"] == m["started"]
                ]
                self.end_preparation(group, key, max(ends, default=now))
                group["revision"] += 1
                changed = True
                continue
            pending = (group["id"], key, "preparation")
            lowest, count, _ = self.preparation_reading(group, key, readings, now)
            if not lowest or dish.get("reached"):
                self.pending.pop(pending, None)
                continue
            value, coolest = lowest
            rule = group["phases"][-1]["dishes"][key]
            target, lead = rule["target"], rule["early_delta_c"]
            kind = None
            if value >= target:
                if dish.get("early") != "past_target":
                    dish["early"] = "past_target"
                    self.cancel_preparation_deliveries(group["id"], key, "preparation_early")
                    changed = True
                since, last = self.pending.get(pending, (now, now))
                if now - last > READY_SECONDS:
                    since = now
                self.pending[pending] = (since, now)
                if now - since >= READY_SECONDS:
                    dish["reached"] = True
                    self.pending.pop(pending, None)
                    kind = "target"
            else:
                self.pending.pop(pending, None)
                if lead and not dish.get("early") and value >= early_threshold(target, lead, "temperature"):
                    dish["early"] = "sent"
                    kind = "early"
            if kind:
                # Anchor the event on the coldest probe's archive; the other probes remain individual raw series.
                _, config = self.group_probe(coolest)
                notices.append(
                    self.group_notice(
                        group,
                        coolest,
                        config,
                        "preparation_" + kind,
                        now,
                        dish_id=key,
                        dish_revision=dish["revision"],
                        name=dish["name"],
                        temperature=value,
                        target=target,
                        probe_count=count,
                        action_message=rule[kind + "_message"],
                    )
                )
                changed = True
        return notices, changed

    def group_snapshot(self, readings, now):
        groups = deepcopy(list(self.groups().values()))
        for g in groups:
            for key, dish in g.get("dishes", {}).items():
                if dish["ended"] is not None:
                    continue
                lowest, count, total = self.preparation_reading(g, key, readings, now)
                checking = (g["id"], key, "preparation") in self.pending
                dish.update(
                    fresh_count=count,
                    probe_count=total,
                    minimum=lowest[0] if lowest else None,
                    status="waiting" if not lowest else "reached" if dish.get("reached") else "confirming" if checking else "tracking",
                )
                notice = self.data["outbox"].get(dish.get("notice_id"), {})
                dish["delivery"] = [
                    {"id": name, **{k: route.get(k) for k in ("label", "state", "attempts", "error")}}
                    for name, route in notice.get("outputs", {}).items()
                ]
        return groups

    def group_notice(self, group, member, config, kind, now, **details):
        key, channel = member["device_id"], member["channel"]
        notice = {
            "kind": kind,
            "device_id": key,
            "device_name": member["device_name"],
            "channel": channel,
            "name": member["name"],
            "session": member["session"],
            "generation": config["generation"],
            "group_id": group["id"],
            "target": config["target"],
            "temperature": None,
            **details,
        }
        self.event(key, now, "alert", channel=channel, notice=deepcopy(notice))
        return notice

    def advance_groups(self, readings, now):
        notices, changed = [], False
        for g in self.groups().values():
            if g["ended"] is not None:
                continue
            active = [(m, device, c) for m in g["members"] for device, c in (self.group_probe(m),) if c]
            if not active:
                ends = [self.data["index"].get(m["session"], {}).get("ended") for m in g["members"]]
                self.finish_group(g, max(filter(None, ends), default=now))
                changed = True
                continue
            if g["tasks"].get("finish", {}).get("at", float("inf")) <= now:
                self.finish_group(g, now)
                changed = True
                continue
            if (task := g["tasks"].get("check")) and task["at"] <= now:
                m, _, c = next((p for p in active if p[0]["role"] == "reference"), active[0])
                if now - task["at"] <= 300:
                    notices.append(self.group_notice(g, m, c, "checkpoint", now, message=task["message"]))
                g["checkpoints"].append({**task, "done": now, "missed": now - task["at"] > 300})
                del g["tasks"]["check"]
                g["revision"] += 1
                changed = True
            prep_notices, prep_changed = self.advance_preparations(g, readings, now)
            notices.extend(prep_notices)
            changed |= prep_changed
            for m, device, c in active:
                if m["role"] != "chamber" or not c["armed"]:
                    continue
                if self.group_chamber_fresh(m, device, readings, now):
                    if "stale_since" in m:
                        m.pop("stale_since")
                        m.pop("stale_alerted", None)
                        changed = True
                elif "stale_since" not in m:
                    m["stale_since"], changed = now, True
                elif not m.get("stale_alerted") and now - m["stale_since"] >= CHAMBER_LOSS_SECONDS:
                    m["stale_alerted"], changed = now, True
                    notices.append(self.group_notice(g, m, c, "chamber_offline", now, outage=m["stale_since"]))
        return notices, changed

    def group_chamber_fresh(self, m, device, readings, now):
        row = probe_reading(device, m["channel"], readings.get(m["device_id"], {}).get(m["channel"], {}), now)
        source = m["source"]
        return fresh({"temperature": row.get(source), "epoch": row.get("ambient_epoch" if source == "ambient" else "epoch")}, now)

    def group_notice_current(self, notice, readings, now):
        if notice["kind"] not in PREPARATION_KINDS | {"chamber_offline"}:
            return True
        group = self.groups().get(notice.get("group_id"), {})
        if not group or group["ended"] is not None:
            return False
        if notice["kind"] in PREPARATION_KINDS:
            dish_id = notice["dish_id"]
            dish = group.get("dishes", {}).get(dish_id)
            if not dish or dish["ended"] is not None or dish["revision"] != notice["dish_revision"]:
                return False
            lowest, _, _ = self.preparation_reading(group, dish_id, readings, now)
            return bool(lowest and (notice["kind"] != "preparation_early" or dish.get("early") == "sent"))
        for m in group["members"]:
            if (m["device_id"], m["channel"], m.get("stale_since")) == (notice["device_id"], notice["channel"], notice.get("outage")):
                device, c = self.group_probe(m)
                return bool(c and c["armed"] and not self.group_chamber_fresh(m, device, readings, now))
        return False

    def group_message(self, notice):
        device = self.data["devices"][notice["device_id"]]
        g = self.group_for_device(device)
        if g and notice["kind"] in {"early", "target"}:
            return g["phases"][-1].get(notice["kind"] + "_message", "")
        return ""

    def probe_notice_context(self, device, channel, config, kind, notices):
        if kind not in {"early", "target", "snooze"} or not (group := self.group_for_device(device)):
            return {}, False
        member = next(
            (
                m
                for m in group["members"]
                if (m["device_id"], m["channel"], m["started"]) == (device["id"], channel, config.get("started")) and m.get("dish_id")
            ),
            None,
        )
        if not member:
            return {}, False
        dish_id = member["dish_id"]
        details = {"probe_preparation": group["dishes"][dish_id]["name"], "group_id": group["id"], "dish_id": dish_id}
        if sum(m.get("dish_id") == dish_id and m["channel"] == channel for m in group["members"]) > 1:
            details["probe_thermometer"] = device["alias"]
        covered = any(
            n.get("group_id") == group["id"] and n.get("dish_id") == dish_id and n["kind"] == "preparation_" + kind for n in notices
        )
        return details, covered

    def configure(self, key, channel, patch, now, cook_name="", hours=DEFAULT_HOURS, new_dish=False):
        device = self.data["devices"][key]
        config = device["channels"][channel]
        layout = probe_layout(device, channel)
        if not layout:
            raise ValueError("This probe is not currently available")
        groups = sensor_groups(layout)
        hours = duration_hours(hours)
        if not isinstance(patch, dict) or not isinstance(cook_name, str) or len(cook_name.strip()) > 100:
            raise ValueError("Invalid cook settings or name")
        if new_dish:
            if config.get("started") is not None or config["armed"]:
                raise ValueError("Probe already assigned to an active dish")
            config = channel_defaults(layout["name"], config["generation"] + 1)
            if "temperature_sensors" in layout and (default := new_food_source(device, groups)):
                config["food_sensor"] = default
        if set(patch) - {
            "name",
            "target",
            "armed",
            "rest_auto",
            "rest_minutes",
            "stall",
            "band",
            "early_delta_c",
            "food_sensor",
            "chamber_band",
        }:
            raise ValueError("Unknown channel setting")
        updated = dict(patch)
        selected = draft_food_source(device, groups, config, patch, new_dish)
        if "food_sensor" in patch and not valid_food_source(device, groups, selected):
            raise ValueError("Select an available food sensor on this probe")
        if selected in FOOD_POLICIES and selected != config.get("food_sensor"):
            updated["food_sensor"] = selected
        if not new_dish and config.get("started") is None and "food_sensor" in patch and device["model"] in MULTI_MODELS:
            updated["food_source_explicit"] = True
        if "food_sensor" in updated and "food_sensor" not in config and updated["food_sensor"] == first_food(groups):
            del updated["food_sensor"]  # An explicit legacy default must not re-arm an existing dish.
        has_food = valid_food_source(device, groups, selected)
        if "early_delta_c" in patch:
            delta = patch["early_delta_c"]
            if isinstance(delta, bool) or not isinstance(delta, (int, float)) or not 0 <= delta <= 40:
                raise ValueError("Early alert must be a number from 0 to 40 C below the target")
            updated["early_delta_c"] = delta if selected in FOOD_POLICIES else round(delta, 6)
        if "band" in patch and patch["band"] is not None:
            updated["band"] = self.probe_band(device, channel, patch["band"])
        if "chamber_band" in patch and patch["chamber_band"] is not None:
            rule = self.probe_band(device, channel, patch["chamber_band"], combined=True)
            if "ambient" not in groups or not has_food:
                raise ValueError("A chamber range needs a separate ambient sensor on this food probe")
            updated["chamber_band"] = rule
        if updated.get("band", config.get("band")) and updated.get("chamber_band", config.get("chamber_band")) is not None:
            raise ValueError("A separate chamber range is available only for a food dish")
        if "target" in patch:
            value = number(patch["target"])
            if isinstance(patch["target"], bool) or value is None or not 0 <= value <= 350:
                raise ValueError("Target must be between 0 and 350 C")
            if value and not within_limits(
                value, sensor_limits(device, channel, updated.get("food_sensor", config.get("food_sensor", first_food(groups))))
            ):
                raise ValueError("Food target outside the selected sensor range")
            updated["target"] = value
        effective = {**config, **updated}
        if effective.get("band") is not None and updated.get("armed"):
            self.probe_band(device, channel, effective["band"])
        if effective.get("chamber_band") is not None and updated.get("armed"):
            self.probe_band(device, channel, effective["chamber_band"], combined=True)
        if not effective.get("band") and ({"target", "early_delta_c", "food_sensor", "band"} & patch.keys() or updated.get("armed")):
            self.check_food_limits(device, channel, effective)
        if (new_dish or updated.get("armed")) and not updated.get("band", config.get("band")) and not has_food:
            raise ValueError("Select an available food sensor on this probe")
        if updated.get("band", config.get("band")):
            if updated.get("early_delta_c"):
                raise ValueError("Early alerts apply only to food targets")
            updated["early_delta_c"] = 0
        if "name" in patch:
            if not isinstance(patch["name"], str) or not patch["name"].strip() or len(patch["name"]) > 100:
                raise ValueError("Enter a name of 1 to 100 characters")
            updated["name"] = patch["name"].strip()
        if "armed" in patch and not isinstance(patch["armed"], bool):
            raise ValueError("Armed must be a boolean")
        if "rest_auto" in patch and not isinstance(patch["rest_auto"], bool):
            raise ValueError("Automatic rest must be a boolean")
        if "rest_minutes" in patch and patch["rest_minutes"] is not None:
            minutes = number(patch["rest_minutes"])
            if minutes is None or not 0 <= minutes <= 1440:
                raise ValueError("Rest duration must be between 0 and 1440 minutes")
            updated["rest_minutes"] = minutes
        if "stall" in patch:
            rule = patch["stall"]
            if not isinstance(rule, dict) or set(rule) - {"enabled", "minutes", "rate", "min_temp"}:
                raise ValueError("Invalid stall rule")
            rule = {**config["stall"], **rule}
            if rule["enabled"] is not None and not isinstance(rule["enabled"], bool):
                raise ValueError("Stall enabled must be true, false or null")
            for field, low, high in (("minutes", 5, 180), ("rate", 0.1, 10), ("min_temp", 0, 150)):
                value = number(rule[field])
                if value is None or not low <= value <= high:
                    raise ValueError(f"Invalid stall {field}")
                rule[field] = value
            updated["stall"] = rule
        if (
            updated.get("armed", config["armed"])
            and not updated.get("band", config.get("band"))
            and updated.get("target", config["target"]) <= 0
        ):
            raise ValueError("Set a target before enabling an alert")
        if not new_dish and all(config.get(k) == v for k, v in updated.items()):
            return
        if new_dish:
            device["channels"][channel] = config
        if (new_dish or updated.get("armed")) and not device["session"]:
            self.start(key, now, cook_name, hours)
        changed = {k for k, v in updated.items() if config.get(k) != v}
        old_chamber = config.get("chamber_band") or {}
        config.update(updated)
        if (new_dish or updated.get("armed")) and config.get("started") is None:
            config.update(started=now, expires=now + hours * 3600)
            if cook_name.strip():
                config["cook_name"] = cook_name.strip()
            summary = self.data["index"][device["session"]]
            summary["expires"] = max(summary.get("expires", 0), config["expires"])
            self.histories[summary["id"]]["summary"] = deepcopy(summary)
        if changed & {"target", "armed", "band", "food_sensor"}:
            config.update(generation=config["generation"] + 1, alerted=None, snooze=None, rest=None)
            self.pending.pop((key, channel), None)
            self.cancel_deliveries(key, channel, keep_chamber=True)
        if changed & {"target", "early_delta_c", "armed", "band", "food_sensor"}:
            # Editing only the delta must not re-arm target/rest. Re-arming the same dish
            # must not repeat a prealert already sent for its unchanged target and delta.
            if changed & {"target", "band", "food_sensor"} or ("early_delta_c" in changed and config.get("early_state") != "past_target"):
                config.pop("early_state", None)
            config.pop("early_notice_id", None)
            if config.get("early_delta_c"):
                config["early_since"] = now
            else:
                config.pop("early_since", None)
            if "early_delta_c" in changed:
                self.cancel_deliveries(key, channel, "early")
        if changed & {"target", "armed", "stall", "band", "food_sensor"}:
            self.stall_tracking.pop((key, channel), None)
            config.pop("band_state", None)
            self.pending.pop((key, channel, "band"), None)
        # Reopening the same operational limits in target/tolerance mode is not a new alarm.
        chamber_changed = "chamber_band" in changed and any(
            old_chamber.get(field) != (config.get("chamber_band") or {}).get(field)
            for field in ("high", "low", "delay", "margin", "source")
        )
        if changed & {"armed", "band"} or chamber_changed:
            config.pop("chamber_state", None)
            self.pending.pop((key, channel, "chamber_band"), None)
            self.cancel_chamber(key, channel)
        if "stall" in changed:
            config["stall_alerted"] = None
            self.cancel_deliveries(key, channel, "stall")
        if updated.get("rest_minutes") == 0 or (updated.get("rest_auto") is False and config.get("rest_source") == "auto"):
            config["rest"] = None
        self.event(key, now, "settings", channel=channel, settings=deepcopy(config))
        if device["session"]:
            summary = self.data["index"][device["session"]]
            touched = summary.setdefault("configured_channels", [])
            if channel not in touched:
                touched.append(channel)
            archive_probe = next((p for p in summary["layout"] if p["id"] == channel), None)
            if archive_probe is None:
                summary["layout"].append({**deepcopy(layout), "name": config["name"]})
            elif "name" in updated:
                archive_probe["name"] = config["name"]
            self.histories[device["session"]]["summary"] = deepcopy(summary)

    @staticmethod
    def check_food_limits(device, channel, config):
        limits = sensor_limits(device, channel, config.get("food_sensor", "temperature"))
        target = config["target"]
        if not within_limits(target, limits):
            raise ValueError("Food target outside the selected sensor range")
        if (
            target
            and config.get("early_delta_c")
            and not within_limits(early_threshold(target, config["early_delta_c"], config.get("food_sensor")), limits)
        ):
            raise ValueError("Absolute early-alert temperature outside the selected sensor range")

    @classmethod
    def probe_band(cls, device, channel, rule, *, combined=False):
        source = chamber_source(device, channel)
        if not source or not isinstance(rule, dict) or rule.get("source") != source or (combined and source != "ambient"):
            raise ValueError("No compatible chamber sensor: select the ambient head or a dedicated IHT external probe")
        band = cls.validate_band(rule)
        limits = sensor_limits(device, channel, source)
        if any(not within_limits(band[k], limits) for k in ("low", "high", "target") if band.get(k) is not None):
            raise ValueError("Chamber limits outside the selected sensor range")
        return band

    @classmethod
    def rule_valid(cls, device, channel, rule, *, combined=False):
        try:
            cls.probe_band(device, channel, rule, combined=combined)
        except ValueError:
            return False
        return True

    @staticmethod
    def validate_band(rule):
        if not isinstance(rule, dict) or rule.get("source") not in ("ambient", "temperature"):
            raise ValueError("Select an ambient sensor or a dedicated probe")
        if any(isinstance(rule.get(k), bool) for k in ("low", "high", "delay", "margin")):
            raise ValueError("Invalid temperature band")
        lo, hi = number(rule.get("low")), number(rule.get("high"))
        delay, margin = number(rule.get("delay", 2)), number(rule.get("margin", 1))
        if hi is None or not -50 <= hi <= 350 or (rule.get("low") is not None and (lo is None or not -50 <= lo < hi)):
            raise ValueError("Invalid temperature limits")
        if delay is None or not 0 <= delay <= 60 or margin is None or not 0 < margin <= 10 or (lo is not None and 2 * margin >= hi - lo):
            raise ValueError("Invalid delay or hysteresis")
        band = dict(low=lo, high=hi, delay=delay, margin=margin, source=rule["source"])
        if "mode" not in rule:
            if "target" in rule or "tolerance" in rule:
                raise ValueError("Chamber target and tolerance require target mode")
            return band
        if rule["mode"] != "target" or not all(
            type(rule.get(k)) in (int, float) and number(rule[k]) is not None for k in ("target", "tolerance")
        ):
            raise ValueError("Invalid chamber target or tolerance")
        target, tolerance = rule["target"], rule["tolerance"]
        if (
            tolerance <= 0
            or band["low"] is None
            or not all(
                math.isclose(actual, expected, rel_tol=0, abs_tol=1.000001e-6)
                for actual, expected in ((band["low"], target - tolerance), (band["high"], target + tolerance))
            )
        ):
            raise ValueError("Chamber limits must match target plus/minus a positive tolerance")
        return {**band, "mode": "target", "target": target, "tolerance": tolerance}

    def close_dish(self, key, channel, now, reason="finished", close_last=True):
        device = self.data["devices"][key]
        sid = device["session"]
        c = device["channels"][channel]
        if not sid or not (c.get("started") is not None or c["armed"]):
            raise ValueError("No active dish")
        row = self.data["index"][sid]
        dish = {
            "name": c["name"],
            "cook_name": c.get("cook_name", row["name"]),
            "channel": channel,
            "started": c.get("started", row["started"]),
            "ended": now,
            "outcome": reason,
            "target": c["target"],
            "early_delta_c": c.get("early_delta_c", 0),
            "band": deepcopy(c.get("band")),
            "food_sensor": c.get("food_sensor", first_food(sensor_groups(probe_layout(device, channel)))),
            "chamber_band": deepcopy(c.get("chamber_band")),
        }
        row.setdefault("dishes", []).append(dish)
        self.event(key, now, "dish_" + reason, **dish)
        self.reset_channel(key, channel)
        self.histories[sid]["summary"] = deepcopy(row)
        if close_last and not any(x.get("started") is not None or x["armed"] for x in device["channels"].values()):
            self.finish(key, now, reason)

    def reset_channel(self, key, channel):
        d = self.data["devices"][key]
        c = d["channels"][channel]
        label = probe_label(d, channel)
        d["channels"][channel] = channel_defaults(label, c["generation"] + 1)
        layout = probe_layout(d, channel)
        if "temperature_sensors" in layout and (default := new_food_source(d, sensor_groups(layout))):
            d["channels"][channel]["food_sensor"] = default
        self.stall_tracking.pop((key, channel), None)
        for token in ((key, channel), (key, channel, "band"), (key, channel, "chamber_band")):
            self.pending.pop(token, None)
        self.cancel_deliveries(key, channel)

    def finish(self, key, now, reason="finished"):
        device = self.data["devices"][key]
        sid = device["session"]
        if not sid:
            return None
        self.event(key, now, reason)
        for channel, config in device["channels"].items():
            if config.get("started") is not None or config["armed"]:
                self.close_dish(key, channel, now, reason, False)
            elif channel in self.data["index"][sid].get("configured_channels", []) and not any(
                d["channel"] == channel for d in self.data["index"][sid].get("dishes", [])
            ):
                self.reset_channel(key, channel)
        self.data["index"][sid]["outcome"] = reason
        self.data["index"][sid]["ended"] = now
        self.histories[sid]["summary"] = deepcopy(self.data["index"][sid])
        device["session"] = None
        return sid

    def reminder(self, key, channel, kind, minutes, now):
        config = self.data["devices"][key]["channels"][channel]
        if kind == "dismiss":
            config.update(snooze=None, rest=None)
        elif (kind == "snooze" and config["armed"] and config["alerted"] == config["generation"]) or (
            kind == "rest" and self.data["devices"][key]["session"] and config.get("started") is not None and not config.get("band")
        ):
            value = number(minutes)
            if value is None or not 0 <= value <= 1440:
                raise ValueError("Reminder must be between 0 and 1440 minutes")
            config.update(snooze=None, rest=None)
            if value > 0:
                config[kind] = now + value * 60
                if kind == "rest":
                    config["rest_source"] = "manual"
        else:
            raise ValueError("Reach the target before setting a reminder")
        self.event(key, now, kind, channel=channel)

    def advance_deadlines(self, key, device, sid, now, notices):
        changed = False
        summary = self.data["index"][sid]
        if "expires" not in summary:
            summary["expires"] = now + DEFAULT_HOURS * 3600
            changed = True
        for cid, c in sorted(device["channels"].items(), key=lambda item: item[1].get("expires", float("inf"))):
            if c["armed"] and "started" not in c:
                c.update(started=summary["started"], expires=summary["expires"])
                changed = True
            if c.get("expires") and now >= c["expires"]:
                self.close_dish(key, cid, c["expires"], "expired")
                changed = True
            elif c.get("expires") and now >= c["expires"] - 900 and not c.get("expiry_warned"):
                c["expiry_warned"] = True
                if c["armed"]:
                    notice = dict(
                        device_id=key,
                        device_name=device["alias"],
                        channel=cid,
                        name=c["name"],
                        session=sid,
                        generation=c["generation"],
                        kind="expiry",
                        temperature=None,
                    )
                    notices.append(notice)
                    self.event(key, now, "alert", channel=cid, notice=deepcopy(notice))
                changed = True
        if device["session"] and now >= summary["expires"] and not any(c.get("started") is not None for c in device["channels"].values()):
            self.finish(key, summary["expires"], "expired")
            changed = True
        return changed

    def check_band(self, token, config, reading, measured, now):
        chamber = token[-1] == "chamber_band"
        rule = config[token[-1]]
        state = "chamber_state" if chamber else "band_state"
        stamp = reading.get("ambient_epoch" if rule["source"] == "ambient" else "epoch")
        if not fresh({"temperature": measured, "epoch": stamp}, now):
            self.pending.pop(token, None)
            return None, False
        high, low, margin = rule["high"], rule["low"], rule["margin"]
        side = "high" if measured > high else "low" if low is not None and measured < low else None
        if side and side != config.get(state):
            previous, since, last = self.pending.get(token, (None, now, now))
            if previous != side or now - last > FRESH_SECONDS:
                since = now
            self.pending[token] = (side, since, now)
            if now - since >= rule["delay"] * 60:
                config[state] = side
                return ("chamber_" if chamber else "band_") + side, True
        else:
            self.pending.pop(token, None)
            if config.get(state) and measured <= high - margin and (low is None or measured >= low + margin):
                config.pop(state)
                return None, True
        return None, False

    def tick(self, readings, now, options=None):
        options = options or {}
        self.options = options
        notices, changed = self.advance_groups(readings, now)
        for key, device in self.data["devices"].items():
            sid = device["session"]
            if sid:
                changed = self.advance_deadlines(key, device, sid, now, notices) or changed
                sid = device["session"]
            history = self.histories.get(sid)
            current = readings.get(key, {})
            recent = self.live_history.setdefault(key, [])
            if not recent or now - recent[-1]["at"] >= SAMPLE_SECONDS:
                recent.append(self.sample(device, current, now))
                self.live_history[key] = recent[-120:]
            if history and (not history["samples"] or now - history["samples"][-1]["at"] >= SAMPLE_SECONDS):
                sample = self.sample(device, current, now)

                def has_data(point):
                    return any(
                        c.get("temperature") is not None
                        or c.get("ambient") is not None
                        or any(
                            fresh({"temperature": sensor["value"], "epoch": sensor["epoch"]}, point["at"])
                            for sensor in c.get("sensor_readings", {}).values()
                        )
                        for c in point["channels"].values()
                    )

                if not history["samples"] or has_data(sample) or has_data(history["samples"][-1]):
                    history["samples"].append(sample)
                    self.data["index"][sid]["sample_count"] = len(history["samples"])
                    history["summary"] = deepcopy(self.data["index"][sid])
                    changed = True
            for channel, config in device["channels"].items():
                row = probe_reading(device, channel, current.get(channel, {}), now)
                limits = sensor_limits(device, channel, row["food_sensor"])
                food_reading = (
                    sid
                    and config["armed"]
                    and config.get("band") is None
                    and config["target"] > 0
                    and within_limits(config["target"], limits)
                    and fresh(row, now)
                    and food_in_position(config, row)
                )
                ready = food_reading and row["temperature"] >= config["target"]
                pending_key = (key, channel)
                kind = None
                band = config.get("band")
                if band is not None and not self.rule_valid(device, channel, band):
                    self.pending.pop((key, channel, "band"), None)
                    continue
                measured = number(row.get(band["source"] if band else "temperature"))
                if band and sid and config["armed"]:
                    kind, band_changed = self.check_band((key, channel, "band"), config, row, measured, now)
                    changed = band_changed or changed
                if not ready:
                    self.pending.pop(pending_key, None)
                else:
                    since = self.pending.setdefault(pending_key, now)
                    if config["alerted"] != config["generation"] and (row["food_sensor"] in FOOD_POLICIES or now - since >= READY_SECONDS):
                        config["alerted"] = config["generation"]
                        kind = "target"
                        minutes = config.get("rest_minutes")
                        if minutes is None:
                            minutes = options.get("rest_minutes", 0)
                        if config.get("rest_auto") and minutes > 0:
                            config["rest"] = now + minutes * 60
                            config["rest_source"] = "auto"
                delta = config.get("early_delta_c", 0)
                if (
                    food_reading
                    and delta
                    and within_limits(threshold := early_threshold(config["target"], delta, row["food_sensor"]), limits)
                ):
                    if ready or config["alerted"] == config["generation"]:
                        if config.get("early_state") != "past_target":
                            config["early_state"] = "past_target"
                            self.cancel_deliveries(key, channel, "early")
                            changed = True
                    elif (
                        not config.get("early_state")
                        and row["epoch"] >= config.get("early_since", config.get("started", 0))
                        and threshold <= measured < config["target"]
                    ):
                        config["early_state"] = "sent"
                        kind = "early"
                kinds = [kind] if kind else []
                if (
                    sid
                    and config["armed"]
                    and not band
                    and config.get("chamber_band")
                    and self.rule_valid(device, channel, config["chamber_band"], combined=True)
                ):
                    chamber, transition = self.check_band((key, channel, "chamber_band"), config, row, row.get("ambient"), now)
                    old_chamber = self.data["outbox"].get(config.get("chamber_notice_id"))
                    if transition or (old_chamber and not self.chamber_deliverable(old_chamber, readings, now)):
                        self.cancel_chamber(key, channel)
                        changed = True
                    if chamber:
                        kinds.append(chamber)
                else:
                    self.pending.pop((key, channel, "chamber_band"), None)
                for reminder in ("snooze", "rest"):
                    deadline = config[reminder]
                    if deadline is not None and now - deadline > 300:
                        config[reminder] = None
                        self.event(key, now, "reminder_expired", channel=channel, reminder=reminder)
                        changed = True
                    elif deadline is not None and now >= deadline and sid and (reminder == "rest" or (config["armed"] and ready)):
                        config[reminder] = None
                        kinds.append(reminder)
                for kind in kinds:
                    details, covered = self.probe_notice_context(device, channel, config, kind, notices)
                    if covered:
                        changed = True
                        continue
                    notice = {
                        "device_id": key,
                        "device_name": device["alias"],
                        "channel": channel,
                        "name": config["name"],
                        "temperature": measured,
                        "target": config["target"],
                        "session": sid,
                        "generation": config["generation"],
                        "kind": kind,
                        **details,
                    }
                    if kind == "early":
                        notice["early_delta_c"] = delta
                    if kind in BAND_KINDS:
                        notice.update(band=deepcopy(band), sensor=band["source"])
                    if kind in CHAMBER_KINDS:
                        rule = config["chamber_band"]
                        notice.update(
                            temperature=row["ambient"],
                            target=rule["high" if kind == "chamber_high" else "low"],
                            chamber_band=deepcopy(rule),
                            sensor="ambient",
                        )
                    elif not band:
                        notice["food_sensor"] = row["food_sensor"]
                        if "food_stats" in row:
                            notice["food_stats"] = dict(row["food_stats"])
                    notices.append(notice)
                    self.event(key, now, "alert", notice=deepcopy(notice), channel=channel)
                    changed = True
        warnings = self.warnings(readings, now, options)
        return notices + warnings, changed or bool(warnings)

    @staticmethod
    def sample(device, readings, now):
        return {
            "at": now,
            "channels": {
                channel: {
                    "temperature": row.get("temperature") if fresh(row, now) else None,
                    "ambient": row.get("ambient")
                    if fresh({"temperature": row.get("ambient"), "epoch": row.get("ambient_epoch")}, now)
                    else None,
                    "battery": row.get("battery"),
                    "target": config["target"],
                    "armed": config["armed"],
                    "food_sensor": row["food_sensor"],
                    **({"outside_food": True} if not food_in_position(config, row) else {}),
                    **({"food_stats": row["food_stats"]} if "food_stats" in row else {}),
                    **({"sensor_readings": row["sensor_readings"]} if "sensor_readings" in row else {}),
                }
                for channel, config in device["channels"].items()
                if (row := probe_reading(device, channel, readings.get(channel, {}), now))
            },
        }

    def warnings(self, readings, now, options):
        notices = []
        for key, device in self.data["devices"].items():
            history = self.histories.get(device["session"])
            if not history:
                continue
            for channel, config in device["channels"].items():
                row = probe_reading(device, channel, readings.get(key, {}).get(channel, {}), now)
                if not config["armed"] or not fresh(row, now) or not food_in_position(config, row):
                    self.stall_tracking.pop((key, channel), None)
                    continue
                battery = number(row.get("battery"))
                low = row.get("battery_low") is True or (
                    battery is not None and battery <= options.get("battery_threshold", 10) and row.get("battery_suspect") is False
                )
                kinds = []
                if options.get("battery") and low:
                    if device["model"] != "iht2pb" or device.get("battery_alerted_session") != device["session"]:
                        kinds.append("battery")
                        if device["model"] == "iht2pb":
                            device["battery_alerted_session"] = device["session"]
                rule = config["stall"]
                enabled = (
                    not config.get("band")
                    and within_limits(config["target"], sensor_limits(device, channel, row["food_sensor"]))
                    and (options.get("stall") if rule["enabled"] is None else rule["enabled"])
                )
                stall_key = (key, channel)
                if not enabled or not rule["min_temp"] <= row["temperature"] < config["target"]:
                    self.stall_tracking.pop(stall_key, None)
                else:
                    tracking = self.stall_tracking.setdefault(
                        stall_key,
                        {
                            "since": now,
                            "last": now,
                            "low": row["temperature"],
                            "high": row["temperature"],
                        },
                    )
                    tracking["low"] = min(tracking["low"], row["temperature"])
                    tracking["high"] = max(tracking["high"], row["temperature"])
                    if now - tracking["last"] > 90 or tracking["high"] - tracking["low"] > rule["rate"] * rule["minutes"] / 60:
                        tracking.update(since=now, low=row["temperature"], high=row["temperature"])
                    tracking["last"] = now
                if stall_key in self.stall_tracking and now - self.stall_tracking[stall_key]["since"] >= rule["minutes"] * 60:
                    kinds.append("stall")
                for kind in kinds:
                    latch = f"{kind}_alerted"
                    if config.get(latch) == config["generation"]:
                        continue
                    config[latch] = config["generation"]
                    notice = {
                        "device_id": key,
                        "device_name": device["alias"],
                        "channel": channel,
                        "name": config["name"],
                        "temperature": row["temperature"],
                        "target": config["target"],
                        "session": device["session"],
                        "generation": config["generation"],
                        "kind": kind,
                        "food_sensor": row["food_sensor"],
                        **({"food_stats": dict(row["food_stats"])} if "food_stats" in row else {}),
                    }
                    notices.append(notice)
                    self.event(key, now, "alert", channel=channel, notice=deepcopy(notice))
        return notices

    def cancel_chamber(self, key, channel):
        config = self.data["devices"][key]["channels"][channel]
        config.pop("chamber_notice_id", None)
        for kind in CHAMBER_KINDS:
            self.cancel_deliveries(key, channel, kind)

    def cancel_deliveries(self, key, channel, kind=None, *, keep_chamber=False):
        for event in self.data["outbox"].values():
            if keep_chamber and event["kind"] in CHAMBER_KINDS:
                continue
            if event["device_id"] == key and event["channel"] == channel and (kind is None or event["kind"] == kind):
                for output in event["outputs"].values():
                    if output["state"] in {"queued", "error"}:
                        output["state"] = "cancelled"
                    elif output["state"] == "sending":
                        output["retryable"] = False  # Cannot recall a call in flight, but never repeat it.

    def notice_subject(self, key, channel):
        device = self.data["devices"][key]
        config = device["channels"][channel]
        phase = food_or_phase(device, channel, config["name"])
        if phase:
            return phase  # The dish or phase is enough; the cook title remains in history.
        row = self.data["index"].get(device["session"], {})
        cook = row.get("name", "") if row.get("named", row.get("name") != row.get("device_name")) else ""
        return config.get("cook_name", cook)

    def enqueue(self, notice, outputs, now):
        identifier = uuid4().hex
        self.data["outbox"][identifier] = {**deepcopy(notice), "id": identifier, "created": now, "outputs": outputs}
        if notice["kind"] in PREPARATION_KINDS:
            self.groups()[notice["group_id"]]["dishes"][notice["dish_id"]]["notice_id"] = identifier
        if notice["kind"] != "test":
            config = self.data["devices"][notice["device_id"]]["channels"][notice["channel"]]
            config["chamber_notice_id" if notice["kind"] in CHAMBER_KINDS else "last_notice"] = identifier
            if notice["kind"] in BAND_KINDS:
                config["band_notice_id"] = identifier
            if notice["kind"] == "early":
                config["early_notice_id"] = identifier
        protected = {
            c.get(field)
            for d in self.data["devices"].values()
            for c in d["channels"].values()
            for field in ("last_notice", "chamber_notice_id")
        }
        removable = [
            key
            for key, event in self.data["outbox"].items()
            if key not in protected
            and all(o["state"] in {"accepted", "disabled", "cancelled", "skipped"} for o in event["outputs"].values())
        ]
        for key in removable[: max(0, len(self.data["outbox"]) - 200)]:
            del self.data["outbox"][key]
        return identifier

    def early_notice_current(self, event):
        device = self.data["devices"].get(event["device_id"], {})
        config = device.get("channels", {}).get(event["channel"], {})
        return (
            device.get("session") == event["session"]
            and config.get("armed")
            and config.get("generation") == event["generation"]
            and config.get("early_state") == "sent"
            and config.get("early_notice_id") == event["id"]
        )

    def early_deliverable(self, event, readings, now):
        if not self.early_notice_current(event):
            return False
        key, channel = event["device_id"], event["channel"]
        row = probe_reading(self.data["devices"][key], channel, readings.get(key, {}).get(channel, {}), now)
        threshold = early_threshold(event["target"], event["early_delta_c"], event.get("food_sensor"))
        return (
            fresh(row, now)
            and food_in_position(self.data["devices"][key]["channels"][channel], row)
            and threshold <= row["temperature"] < event["target"]
        )

    def chamber_notice_current(self, event):
        device = self.data["devices"].get(event["device_id"], {})
        config = device.get("channels", {}).get(event["channel"], {})
        combined = event["kind"] in CHAMBER_KINDS
        field = "chamber_band" if combined else "band"
        rule = config.get(field)
        side = event["kind"].rsplit("_", 1)[-1]
        # Older standalone notices did not record their source. A valid rule
        # today cannot establish what generated a previously queued message.
        original = event.get(field)
        if not (
            device.get("session")
            and device["session"] == event["session"]
            and config.get("armed")
            and self.rule_valid(device, event["channel"], rule, combined=combined)
            and isinstance(original, dict)
            and event.get("sensor") == rule["source"]
            and within_limits(event.get("temperature"), sensor_limits(device, event["channel"], rule["source"]))
            and all(original.get(k) == rule.get(k) for k in ("source", "high", "low", "delay", "margin"))
            and side == config.get("chamber_state" if combined else "band_state")
        ):
            return False
        if combined:
            return config.get("band") is None and config.get("chamber_notice_id") == event["id"] and rule.get(side) == event.get("target")
        return config["generation"] == event["generation"] and config.get("band_notice_id") == event["id"]

    def food_notice_in_range(self, event):
        if event["kind"] not in {"early", "target", "snooze", "stall"}:
            return True
        device = self.data["devices"].get(event["device_id"])
        if not device or device.get("channels", {}).get(event["channel"], {}).get("outside_food"):
            return False
        groups = sensor_groups(probe_layout(device, event["channel"]))
        point = event.get("food_sensor", "temperature")
        if not valid_food_source(device, groups, point):
            return False
        limits = sensor_limits(device, event["channel"], point)
        target = number(event.get("target"))
        if not within_limits(target, limits) or not within_limits(event.get("temperature"), limits):
            return False
        delta = number(event.get("early_delta_c")) if event["kind"] == "early" else 0
        return delta is not None and within_limits(early_threshold(target, delta, point), limits)

    def chamber_deliverable(self, event, readings, now):
        if not self.chamber_notice_current(event):
            return False
        key, channel = event["device_id"], event["channel"]
        row = probe_reading(self.data["devices"][key], channel, readings.get(key, {}).get(channel, {}), now)
        source = event["sensor"]
        value = row.get(source)
        rule = event.get("chamber_band") if event["kind"] in CHAMBER_KINDS else event.get("band")
        side = event["kind"].rsplit("_", 1)[-1]
        return (
            rule.get(side) is not None
            and fresh({"temperature": value, "epoch": row.get("ambient_epoch" if source == "ambient" else "epoch")}, now)
            and (value > rule[side] if side == "high" else value < rule[side])
        )

    def retry(self, identifier, output_id=None):
        event = self.data["outbox"].get(identifier)
        if not event:
            raise ValueError("Unknown notification")
        device = self.data["devices"][event["device_id"]]
        config = device["channels"][event["channel"]]
        if event["kind"] != "test" and (
            device["session"] != event["session"]
            or not self.food_notice_in_range(event)
            or (
                not self.chamber_notice_current(event)
                if event["kind"] in CHAMBER_KINDS | BAND_KINDS
                else config["generation"] != event["generation"]
            )
            or (event["kind"] == "early" and not self.early_notice_current(event))
            or (not config["armed"] and event["kind"] not in {"rest", "expiry"})
        ):
            raise ValueError("That notification belongs to an older cook")
        for key, output in event["outputs"].items():
            if (output_id is None or key == output_id) and output["state"] in {"error", "unknown"}:
                output.update(state="queued", attempts=0, next_at=0, error=None)

    def expire_deliveries(self, now):
        changed = False
        for event in self.data["outbox"].values():
            if now - event["created"] <= 300:
                continue
            for output in event["outputs"].values():
                if output["state"] in {"queued", "error"}:
                    output.update(state="unknown", error="Old event: check before retrying")
                    changed = True
        return changed

    def snapshot(self, readings, now):
        result = []
        for key, device in self.data["devices"].items():
            row = deepcopy(device)
            for channel, config in row["channels"].items():
                config.setdefault("early_delta_c", 0)  # Legacy probes may not have been rediscovered yet.
                reading = probe_reading(device, channel, readings.get(key, {}).get(channel, {}), now)
                config.update(reading)
                source = chamber_source(device, channel)
                config["chamber_source"] = source
                groups = sensor_groups(probe_layout(device, channel))
                config["food_limits_c"] = (
                    sensor_limits(device, channel, reading["food_sensor"])
                    if valid_food_source(device, groups, reading["food_sensor"])
                    else None
                )
                config["chamber_limits_c"] = sensor_limits(device, channel, source) if source else None
                config["fresh"] = fresh(reading, now)
                config["food_in_position"] = food_in_position(config, reading)
                band = config.get("band")
                band_source = band.get("source") if isinstance(band, dict) else None
                if band is not None and not self.rule_valid(device, channel, band):
                    config["fresh"] = False
                elif band_source == "ambient":
                    config["fresh"] = fresh({"temperature": reading.get("ambient"), "epoch": reading.get("ambient_epoch")}, now)
                since = self.pending.get((key, channel))
                config["ready_seconds"] = max(0, now - since) if since is not None else 0
                config["status"] = (
                    "off"
                    if not config["armed"]
                    else "unavailable"
                    if reading["food_sensor"] in FOOD_POLICIES and not band and reading["temperature"] is None
                    else "unavailable"
                    if reading.get("sensor_freshness_sources", {}).get(band_source if band else reading["food_sensor"])
                    == "outside_sensor_range"
                    else "stale"
                    if not config["fresh"]
                    else "reached"
                    if config["alerted"] == config["generation"]
                    else "ready"
                    if since is not None
                    else "cooking"
                )
                config["reached"] = bool(device["session"] and config["armed"] and config["alerted"] == config["generation"])
                notice = (
                    self.data["outbox"].get(config.get("last_notice"), {})
                    if device["session"] and config.get("started") is not None
                    else {}
                )
                config["delivery"] = [
                    {"id": name, **{field: value.get(field) for field in ("state", "label", "attempts", "error")}}
                    for name, value in notice.get("outputs", {}).items()
                ]
                config["notice_id"] = notice.get("id")
                chamber_notice = self.data["outbox"].get(config.get("chamber_notice_id"), {})
                config["chamber_delivery"] = [
                    {"id": name, **{field: value.get(field) for field in ("state", "label", "attempts", "error")}}
                    for name, value in chamber_notice.get("outputs", {}).items()
                ]
                tracking = self.stall_tracking.get((row["id"], channel))
                config["stall_progress"] = {"elapsed": max(0, now - tracking["since"]) if tracking else 0, "tracking": bool(tracking)}
                rule = config["stall"]
                enabled = not band and (self.options.get("stall") if rule["enabled"] is None else rule["enabled"])
                config["stall_progress"]["reason"] = (
                    "not_armed"
                    if not config["armed"]
                    else "disabled"
                    if not enabled
                    else "stale"
                    if not config["fresh"]
                    else "below_minimum"
                    if reading["temperature"] < rule["min_temp"]
                    else "above_target"
                    if reading["temperature"] >= config["target"]
                    else "tracking"
                )
                recent = self.live_history.get(row["id"], [])
                window = [sample for sample in recent if now - 720 <= sample["at"] <= now]
                valid = (
                    len(window) >= 22
                    and now - window[0]["at"] >= 660
                    and all(sampled_temperature(sample, channel, reading["food_sensor"]) is not None for sample in window)
                )
                config["rate"] = (
                    (
                        (reading["temperature"] - sampled_temperature(window[0], channel, reading["food_sensor"]))
                        * 3600
                        / (now - window[0]["at"])
                    )
                    if valid and fresh(reading, now) and config["food_in_position"]
                    else None
                )
            row["cook"] = deepcopy(self.data["index"].get(row["session"]))
            recorded = self.histories.get(row["session"], {}).get("samples", [])
            row["recent"] = deepcopy((recorded or self.live_history.get(key, []))[-120:])
            for sample in row["recent"]:
                for channel, point in sample["channels"].items():
                    if channel in row["channels"] and (selected := row["channels"][channel]["food_sensor"]) != point.get(
                        "food_sensor", "temperature"
                    ):
                        point["temperature"] = sampled_temperature(sample, channel, selected)
                        point["food_sensor"] = selected
                        point.pop("food_stats", None)
                        if selected in FOOD_POLICIES and "sensor_readings" in point:
                            point["food_stats"] = policy_reading(point["sensor_readings"], selected, sample["at"])["food_stats"]
            result.append(row)
        return {
            "version": "1.5.0",
            "capabilities": {
                "ha_early_alert": True,
                "ha_early_alert_custom": True,
                "grouped_probe_sensors": True,
                "multi_food_policies": True,
                "cross_device_cooks": True,
                "grouped_dishes": True,
            },
            "now": now,
            "initial_device": self.data.get("initial_device"),
            "devices": result,
            "cook_groups": self.group_snapshot(readings, now),
            "history": sorted(deepcopy(list(self.data["index"].values())), key=lambda r: r["started"], reverse=True),
            "preset": deepcopy(self.data.get("preset", {"name": "Custom", "target": 60})),
            "presets": deepcopy(self.preset_library()),
            "tests": [
                {
                    "id": event["id"],
                    "device_name": event["device_name"],
                    "created": event["created"],
                    "outputs": [
                        {"id": name, **{field: value.get(field) for field in ("label", "state", "error")}}
                        for name, value in event["outputs"].items()
                    ],
                }
                for event in list(self.data["outbox"].values())[-20:]
                if event["kind"] == "test"
            ],
        }


def announcement(notice, device, italian, unit="C"):
    """Food names belong in speech; model codes and entity IDs do not."""
    if notice["kind"] == "checkpoint":
        return notice["message"]
    if notice["kind"] == "chamber_offline":
        status = "sonda non aggiornata. Controlla la camera." if italian else "probe stopped updating. Check the chamber."
        return f"{notice['name']}: {status}"

    def with_action(message):
        extra = notice.get("action_message")
        return f"{message} {extra}" if extra else message

    if notice["kind"] in PREPARATION_KINDS:

        def display(temp):
            return f"{(temp * 9 / 5 + 32 if unit == 'F' else temp):.1f}".rstrip("0").rstrip(".")

        name, minimum, target = notice["name"], display(notice["temperature"]), display(notice["target"])
        early = notice["kind"] == "preparation_early"
        unit_name = ("gradi Fahrenheit" if italian else "degrees Fahrenheit") if unit == "F" else ("gradi" if italian else "degrees")
        if notice["probe_count"] == 1:
            subject = "la sonda" if italian else "the probe"
        else:
            subject = "la sonda pi\u00f9 fredda" if italian else "the coolest probe"
        if italian:
            message = (
                f"{name}: preavviso. {subject.capitalize()} segna {minimum} {unit_name}. Obiettivo: {target} {unit_name}."
                if early
                else f"{name}: obiettivo di {target} {unit_name} rilevato su tutte le sonde assegnate. Verifica la cottura."
            )
        else:
            message = (
                f"{name}: early alert. {subject.capitalize()} reads {minimum} {unit_name}. Target: {target} {unit_name}."
                if early
                else f"{name}: all assigned probes reached {target} {unit_name}. Check the dish."
            )
        return with_action(message)

    default = probe_label(device, notice["channel"])
    # Older queued notices predate subject snapshots; keep their original channel name.
    name = notice.get("subject", food_or_phase(device, notice["channel"], notice["name"]))
    if not name:
        channel = (
            (
                f"Sonda {notice['channel']}"
                if device["model"] != "iht2pb"
                else ["Punta integrata", "Sonda esterna 1", "Sonda esterna 2"][int(notice["channel"]) - 1]
            )
            if italian
            else default
        )
        name = f"{channel}, {device['alias']}"
    elif notice.get("disambiguate"):
        name = f"{name}, {device['alias']}, " + (f"sonda {notice['channel']}" if italian else f"probe {notice['channel']}")
    if prep := notice.get("probe_preparation"):
        probe = ("sonda " if italian else "probe ") + notice["channel"]
        if thermometer := notice.get("probe_thermometer"):
            probe += " " + thermometer
        name = f"{prep}, {probe}"
    temperature = notice.get("temperature")
    if temperature is not None and unit == "F":
        temperature = temperature * 9 / 5 + 32
    value = f"{temperature:.1f}".rstrip("0").rstrip(".") if temperature is not None else ""
    degrees = ("gradi Fahrenheit" if italian else "degrees Fahrenheit") if unit == "F" else ("gradi" if italian else "degrees")
    policy = notice.get("food_sensor")
    if policy in FOOD_POLICIES and notice["kind"] in {"early", "target", "snooze"}:

        def display(c):
            return f"{(c * 9 / 5 + 32 if unit == 'F' else c):.1f}".rstrip("0").rstrip(".")

        mean = policy == "food_mean"
        subject = (
            ("la media al cuore" if mean else "un punto al cuore")
            if italian
            else ("the mean core temperature" if mean else "one food point")
        )
        if notice["kind"] == "early":
            goal = display(notice["target"])
            msg = (
                f"preavviso, {subject}: {value} {degrees}. Obiettivo: {goal} {degrees}"
                if italian
                else f"early alert, {subject}: {value} {degrees}. Target: {goal} {degrees}"
            )
        elif notice["kind"] == "snooze":
            msg = (
                f"{subject} resta a soglia o sopra: {value} {degrees}"
                if italian
                else f"{subject} is still at or above target: {value} {degrees}"
            )
        else:
            msg = f"{subject} ha raggiunto {value} {degrees}" if italian else f"{subject} has reached {value} {degrees}"
        stats = notice.get("food_stats") or {}
        if stats.get("fresh_count") and stats.get("min") is not None and stats.get("max") is not None:
            cold, hot = display(stats["min"]), display(stats["max"])
            count, total = stats["fresh_count"], stats["total_count"]
            if count < total:
                msg += f". Punti aggiornati: {count} di {total}" if italian else f". Fresh food points: {count} of {total}"
            msg += (
                f". Il più freddo è a {cold} {degrees}, il più caldo a {hot} {degrees}"
                if italian
                else f". Coolest: {cold} {degrees}, warmest: {hot} {degrees}"
            )
        return with_action(f"{name}: {msg}.")
    if notice["kind"] == "early":
        target = notice["target"] * 9 / 5 + 32 if unit == "F" else notice["target"]
        goal = f"{target:.1f}".rstrip("0").rstrip(".")
        return with_action(
            f"{name}: preavviso, {value} {degrees}. Obiettivo: {goal} {degrees}."
            if italian
            else f"{name}: early alert, {value} {degrees}. Target: {goal} {degrees}."
        )
    if notice["kind"] == "battery":
        return f"{name}: batteria bassa." if italian else f"{name}: low battery."
    if notice["kind"] == "expiry":
        return (
            f"{name}: la registrazione sta per scadere. Puoi prolungarla da Cook Control."
            if italian
            else f"{name}: recording expires soon. You can extend it in Cook Control."
        )
    if notice["kind"] in CHAMBER_KINDS:
        high = notice["kind"] == "chamber_high"
        direction = ("sopra il massimo" if high else "sotto il minimo") if italian else ("above maximum" if high else "below minimum")
        return (
            f"{name}: camera di cottura {direction}, {value} {degrees}." if italian else f"{name}: chamber {direction}, {value} {degrees}."
        )
    if notice["kind"] in {"band_high", "band_low"}:
        high = notice["kind"] == "band_high"
        direction = ("sopra il massimo" if high else "sotto il minimo") if italian else ("above maximum" if high else "below minimum")
        return f"{name}: {direction}, {value} {degrees}."
    if notice["kind"] == "stall":
        return (
            f"{name}: la temperatura resta quasi ferma a {value} {degrees}."
            if italian
            else f"{name}: the temperature has stalled at {value} {degrees}."
        )
    if notice["kind"] == "rest":
        return f"{name}: il tempo di riposo \u00e8 finito." if italian else f"{name}: the rest timer has finished."
    if notice["kind"] == "snooze":
        return (
            f"{name} \u00e8 ancora sopra soglia, a {value} {degrees}."
            if italian
            else f"{name} is still above the target, at {value} {degrees}."
        )
    return with_action(f"{name} ha raggiunto {value} {degrees}." if italian else f"{name} has reached {value} {degrees}.")
