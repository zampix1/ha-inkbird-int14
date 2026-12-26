"""Check temperature metadata without changing the existing wire units."""

import ast
import asyncio
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

SOURCE = Path(__file__).resolve().parents[1] / "custom_components/inkbird_int14/number.py"


@pytest.mark.parametrize(("native_f", "wire_value"), [(32, 320), (194, 1940), (572, 5720)])
def test_target_high_uses_ha_conversion_and_keeps_native_fahrenheit(native_f, wire_value):
    tree = ast.parse(SOURCE.read_text(encoding="utf-8"))
    nodes = [node for node in tree.body if isinstance(node, ast.ClassDef) and node.name in {"Int14NumberBase", "Int14TargetHighNumber"}]
    namespace = {
        "NumberEntity": object,
        "NumberMode": SimpleNamespace(BOX="box"),
        "NumberDeviceClass": SimpleNamespace(TEMPERATURE="temperature"),
        "UnitOfTemperature": SimpleNamespace(FAHRENHEIT="F"),
        "callback": lambda func: func,
        "DEGREE_CODE_TO_INDEX": {"0a": 5},
    }
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), "exec"), namespace)
    runtime = SimpleNamespace(
        address="test-station",
        target_history=None,
        data={
            "probe_1_target_high_f_tenths": wire_value,
            "probe_1_target_degree_code": "0a",
            "probe_1_target_food_index": 5,
        },
        write_target_high=AsyncMock(),
    )
    target = namespace["Int14TargetHighNumber"](runtime, "Station", 1)

    assert target._attr_device_class == "temperature"
    assert target._attr_native_unit_of_measurement == "F"
    assert (target._attr_native_min_value, target._attr_native_max_value) == (32, 572)
    assert target._attr_unique_id == "test-station_probe_1_target_high_command"
    assert target.native_value == native_f
    asyncio.run(target.async_set_native_value(native_f))
    runtime.write_target_high.assert_awaited_once_with(probe=1, high_tenths=wire_value, degree_index=5, food_index=5)

    for invalid in (None, -1, 319, 5721, 14415, 32766, 32767, 32768):
        runtime.data["probe_1_target_high_f_tenths"] = invalid
        assert target.native_value is None
    assert runtime.write_target_high.await_count == 1
