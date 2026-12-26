from __future__ import annotations

import json
import os
import py_compile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_manifest_and_hacs_metadata() -> None:
    components = list((ROOT / "custom_components").iterdir())
    assert len(components) == 1
    component = components[0]
    manifest = json.loads((component / "manifest.json").read_text(encoding="utf-8"))
    hacs = json.loads((ROOT / "hacs.json").read_text(encoding="utf-8"))
    assert manifest["domain"] == component.name
    assert manifest["config_flow"] is True
    assert manifest["documentation"].startswith("https://github.com/zampix1/")
    assert manifest["issue_tracker"].startswith("https://github.com/zampix1/")
    assert "ha-inkbird-int14-local" not in manifest["documentation"]
    assert "ha-inkbird-int14-local" not in manifest["issue_tracker"]
    assert manifest["iot_class"] == "local_polling"
    assert manifest["iot_class"] in {"local_polling", "local_push", "cloud_polling", "cloud_push"}
    assert manifest["version"]
    assert hacs["name"]
    if os.getenv("GITHUB_REF_TYPE") == "tag":
        assert os.environ["GITHUB_REF_NAME"] == "v" + manifest["version"]


def test_cook_control_is_not_a_driver_release() -> None:
    assert not list(ROOT.rglob("custom_components/inkbird_cook_control/manifest.json"))
    assert not (ROOT / "examples/cook_control/build_bundle.py").exists()


def test_component_python_syntax() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        for path in (ROOT / "custom_components").rglob("*.py"):
            py_compile.compile(str(path), cfile=str(tmp / f"{path.stem}.pyc"), doraise=True)


def test_no_private_artifact_directories() -> None:
    forbidden = {".storage", "secrets", "out", "backup", "backups", "node_modules"}
    present = {path.name for path in ROOT.rglob("*") if path.is_dir()}
    assert not (present & forbidden)


def test_required_public_files_exist() -> None:
    for name in ("README.md", "CHANGELOG.md", "LICENSE", "hacs.json", "SECURITY.md", "CONTRIBUTING.md", "RELEASE_AUDIT.md"):
        assert (ROOT / name).is_file(), name
    assert (ROOT / ".github" / "ISSUE_TEMPLATE" / "model_validation_report.yml").is_file()
    assert (ROOT / ".github" / "ISSUE_TEMPLATE" / "bug_report.yml").is_file()
    assert (ROOT / ".github" / "ISSUE_TEMPLATE" / "feature_request.yml").is_file()
    assert (ROOT / ".github" / "DISCUSSION_TEMPLATE" / "q-a.yml").is_file()
    assert (ROOT / ".github" / "DISCUSSION_TEMPLATE" / "general.yml").is_file()
    component = next((ROOT / "custom_components").iterdir())
    assert (component / "diagnostics.py").is_file()
    assert (component / "translations" / "en.json").is_file()
    assert (component / "translations" / "it.json").is_file()


def test_no_private_research_terms_in_public_docs() -> None:
    forbidden_terms = (
        "ha-inkbird-int14-local",
        "fri" + "da",
        "side" + "car",
        "emu" + "lator",
        "decom" + "piled",
    )
    for path in ROOT.rglob("*"):
        if "tests" in path.relative_to(ROOT).parts:
            continue
        if not path.is_file() or path.suffix.lower() in {".png", ".pyc"}:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore").lower()
        for term in forbidden_terms:
            assert term not in text, f"{term} found in {path.relative_to(ROOT)}"


def test_passive_and_authenticated_ble_diagnostics_remain_separate() -> None:
    runtime = (ROOT / "custom_components" / "inkbird_int14" / "runtime.py").read_text(encoding="utf-8")
    passive_wrapper = runtime.split("    async def request_ble_diagnostics", 1)[1].split(
        "    async def request_authenticated_ble_diagnostics", 1
    )[0]
    authenticated_block = runtime.split("    async def request_authenticated_ble_diagnostics", 1)[1].split(
        "    async def _request_init_on_client", 1
    )[0]
    assert "authenticated=False" in passive_wrapper
    assert "write_gatt_char" not in passive_wrapper
    assert "authenticated=True" in authenticated_block
    assert "AUTH_CHALLENGE_REQUEST" in authenticated_block
    assert "diagnostic_snapshot_query_chunks" in authenticated_block
    assert "init_command_chunks" not in authenticated_block
    for forbidden_builder in (
        "build_calibration_command",
        "build_display_light_command",
        "build_pre_alarm_command",
        "build_target_command",
        "build_timer_command",
        "build_timer_reset_command",
        "build_unit_command",
    ):
        assert forbidden_builder not in authenticated_block


def test_int14s_snapshot_path_omits_clock_sync_and_setting_builders() -> None:
    runtime = (ROOT / "custom_components" / "inkbird_int14" / "runtime.py").read_text(encoding="utf-8")
    snapshot_block = runtime.split("    async def _request_init_on_client", 1)[1].split("    async def _request_auth", 1)[0]

    assert "MODEL_INT14S_BW" in snapshot_block
    assert "diagnostic_snapshot_query_chunks" in snapshot_block
    for forbidden_builder in (
        "build_calibration_command",
        "build_display_light_command",
        "build_pre_alarm_command",
        "build_target_command",
        "build_timer_command",
        "build_timer_reset_command",
        "build_unit_command",
    ):
        assert forbidden_builder not in snapshot_block


def test_unvalidated_protocol_state_entities_are_profile_gated() -> None:
    component = ROOT / "custom_components" / "inkbird_int14"
    binary_sensor = (component / "binary_sensor.py").read_text(encoding="utf-8")
    cleanup = (component / "entity_cleanup.py").read_text(encoding="utf-8")

    assert "base_state_keys(runtime.profile)" in binary_sensor
    assert "probe_state_keys(runtime.profile)" in binary_sensor
    assert "supports_protocol_state" in cleanup


def test_int14s_unit_write_validation_is_opt_in_and_narrow() -> None:
    component = ROOT / "custom_components" / "inkbird_int14"
    button = (component / "button.py").read_text(encoding="utf-8")
    runtime = (component / "runtime.py").read_text(encoding="utf-8")
    models = (component / "models.py").read_text(encoding="utf-8")
    validation_block = runtime.split("    async def request_unit_write_validation", 1)[1].split("    async def write_ble_command", 1)[0]

    assert "MODEL_INT14S_BW" in button
    assert "_attr_entity_registry_enabled_default = False" in button
    assert 'unit_name = "Celsius" if unit == "C" else "Fahrenheit"' in button
    assert 'f"Validate BLE Write: Set {unit_name}"' in button
    assert 'write_support="not_supported"' in models.split("MODEL_INT14S_BW:", 1)[1].split("MODEL_INT14P_BW:", 1)[0]
    assert "MODEL_INT14S_BW" in validation_block
    assert "build_unit_command" in validation_block
    assert "diagnostic_snapshot_query_chunks" in validation_block
    for forbidden_builder in (
        "build_calibration_command",
        "build_display_light_command",
        "build_pre_alarm_command",
        "build_target_command",
        "build_timer_command",
        "build_timer_reset_command",
    ):
        assert forbidden_builder not in validation_block


def test_int14s_target_write_validation_is_opt_in_lan_only_and_narrow() -> None:
    component = ROOT / "custom_components" / "inkbird_int14"
    number = (component / "number.py").read_text(encoding="utf-8")
    runtime = (component / "runtime.py").read_text(encoding="utf-8")
    models = (component / "models.py").read_text(encoding="utf-8")
    validation_block = runtime.split("    async def request_int14s_target_write_validation", 1)[1].split(
        "    async def write_ble_command",
        1,
    )[0]

    assert "Int14sTargetValidationNumber" in number
    assert "_attr_entity_registry_enabled_default = False" in number
    assert "Validate LAN Write: Probe" in number
    assert "target_mode_has_threshold" in number
    assert 'and not self.runtime.data.get("target_write_validation_active")' in number
    for field in ("food_high", "food_low", "ambient_high", "ambient_low"):
        assert field in number
        assert field in validation_block
    assert "validate_lan_target_high" in number
    assert "accepted_lan_command" in validation_block
    assert 'f"{prefix}_history"' in validation_block
    assert "history[-8:]" in validation_block
    assert "_target_write_validation_lock" in validation_block
    assert "_request_int14s_target_write_validation_locked" in validation_block
    assert "target_mode_after_threshold_write" in validation_block
    assert "parse_int14s_lan_target_dp_value" in validation_block
    assert "MODEL_INT14S_BW" in validation_block
    assert "build_int14s_lan_target_dp_value" in validation_block
    assert "encode_raw_dp_hex" in validation_block
    assert "set_lan_dps" in validation_block
    assert "fetch_lan_dps" in validation_block
    assert "write_ble_command" not in validation_block
    assert "build_target_command" not in validation_block
    assert 'write_support="not_supported"' in models.split("MODEL_INT14S_BW:", 1)[1].split("MODEL_INT14P_BW:", 1)[0]


def test_int14s_lan_diagnostics_never_apply_or_write_dps() -> None:
    component = ROOT / "custom_components" / "inkbird_int14"
    lan = (component / "lan.py").read_text(encoding="utf-8")
    runtime = (component / "runtime.py").read_text(encoding="utf-8")
    models = (component / "models.py").read_text(encoding="utf-8")
    capture_block = lan.split("def capture_lan_diagnostics", 1)[1].split("def fetch_lan_dps", 1)[0]
    runtime_block = runtime.split("    async def request_lan_diagnostics", 1)[1].split(
        "    async def request_ble_diagnostics",
        1,
    )[0]
    int14s_profile = models.split("MODEL_INT14S_BW:", 1)[1].split("MODEL_INT14P_BW:", 1)[0]

    assert "device.status" in capture_block
    assert "device.updatedps" in capture_block
    assert "set_value" not in capture_block
    assert "set_multiple_values" not in capture_block
    assert "set_lan_dps" not in runtime_block
    assert "apply_lan_dps" not in runtime_block
    assert "apply_cloud_dps" not in runtime_block
    assert "MODEL_INT14S_BW" in runtime_block
    assert "supports_lan=True" in int14s_profile
    assert 'write_support="not_supported"' in int14s_profile


def test_int14s_live_lan_path_uses_dedicated_read_only_parser() -> None:
    component = ROOT / "custom_components" / "inkbird_int14"
    runtime = (component / "runtime.py").read_text(encoding="utf-8")
    protocol = (component / "protocol.py").read_text(encoding="utf-8")
    apply_lan_block = runtime.split("    def apply_lan_dps", 1)[1].split("    def _notification", 1)[0]
    parser_block = protocol.split("def parse_int14s_lan_dps", 1)[1].split("def parse_int11i_temperature_payload", 1)[0]

    assert "MODEL_INT14S_BW" in apply_lan_block
    assert "parse_int14s_lan_dps" in apply_lan_block
    assert "parse_cloud_dps" in apply_lan_block
    assert "crc8_atm" in parser_block
    assert '"109"' in parser_block
    assert '"103"' in parser_block
    assert '"104"' in parser_block
    assert '"122"' in parser_block
    assert '"125"' in parser_block
    assert "parse_multisensor_temperature_payload" in parser_block
    assert "parse_int14s_lan_target_dp_value" in parser_block
    assert "parse_battery_payload" in parser_block
    for forbidden_parser in (
        "parse_calibration_payload",
        "parse_pre_alarm_payload",
        "parse_state_payload",
        "parse_timer_payload",
    ):
        assert forbidden_parser not in parser_block


def test_int12e_continuous_gatt_polling_is_scoped_and_configurable() -> None:
    component = ROOT / "custom_components" / "inkbird_int14"
    runtime = (component / "runtime.py").read_text(encoding="utf-8")
    config_flow = (component / "config_flow.py").read_text(encoding="utf-8")
    models = (component / "models.py").read_text(encoding="utf-8")
    listen_block = runtime.split("    async def _listen", 1)[1].split("    async def _subscribe", 1)[0]
    int12e_block = models.split("MODEL_INT12E_BW:", 1)[1].split("MODEL_INT11I_B:", 1)[0]

    assert "continuous_gatt_polling=True" in int12e_block
    assert "continuous_gatt_polling" in listen_block
    assert "self.ble_poll_seconds" in listen_block
    assert "(LIVE_UUID, BATTERY_UUID)" in listen_block
    assert "CONTINUOUS_GATT_RECONNECT_DELAY_SECONDS = 5" in runtime
    assert "max(10, self._ble_reconnect_delay_seconds)" in runtime
    request_init_block = runtime.split("    async def request_init", 1)[1].split("    async def request_ble_diagnostics", 1)[0]
    assert request_init_block.index("self._client") < request_init_block.index("async with self._connection_lock")
    assert "CONF_BLE_POLL_SECONDS" in config_flow
    assert "vol.Range(min=5, max=300)" in config_flow
    base_schema = config_flow.split("def _base_schema", 1)[1].split("def _advanced_schema", 1)[0]
    advanced_schema = config_flow.split("def _advanced_schema", 1)[1].split("class InkbirdInt14ConfigFlow", 1)[0]
    assert "CONF_BLE_POLL_SECONDS" in base_schema
    assert "CONF_BLE_POLL_SECONDS" in advanced_schema
    assert "CONF_BLE_POLL_SECONDS: int" in config_flow
