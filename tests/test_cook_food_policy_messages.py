"""Exercise the actual notification pump with a mock Home Assistant, not a radio."""

import asyncio
import re
from types import SimpleNamespace

import pytest
from test_cook_backend import MemoryStore
from test_cook_combined_alerts import BASE, CookHA


@pytest.mark.parametrize(("model", "lang", "unit"), [("INT-12E-BW", "Italiano", "C"), ("INT-14S-BW", "English", "F")])
@pytest.mark.parametrize("policy", ["first_to_target", "food_mean"])
def test_one_dish_one_target_notification_with_food_only_span(monkeypatch, model, lang, unit, policy):
    monkeypatch.setattr(MemoryStore, "files", {})
    with asyncio.Runner() as loop:
        ha = CookHA(model, loop)
        original = ha.hass.states.get
        helpers = {
            key: SimpleNamespace(state=value, attributes={})
            for key, value in {"input_select.bbq_language": lang, "input_select.inkbird_unit": unit}.items()
        }
        ha.hass.states.get = lambda key: helpers.get(key) or original(key)
        settings = {"name": "Bistecca", "armed": True, "target": 54}
        if policy == "food_mean":
            settings["food_sensor"] = policy
        ha.command("start_dish", device_id="station", channel="1", settings=settings)

        def frame(t, readings):
            ha.now = BASE + t
            for point, value in zip(("food_1", "food_2", "food_3", "food_4", "ambient"), (*readings, 112), strict=True):
                state = ha.hass.states.get(ha.points["1", point])
                state.state = str(value)
                state.attributes["temperature_update_epoch"] = ha.now
            ha.run(ha.manager.tick())
            return [
                c.args[2]["message"] for c in ha.hass.services.async_call.await_args_list if c.args[:2] == ("notify", "mobile_app_fixture")
            ]

        first = frame(10, (54, 53, 50, 48))
        if policy == "first_to_target":
            (message,) = first
            low, high = 48, 54
        else:
            assert not first  # Mean 51.25, even though the first point has reached 54.
            assert not frame(20, (58.9, 53, 52, 52))  # 53.975: rounding the display must not trigger the alert.
            (message,) = frame(30, (59, 53, 52, 52))
            low, high = 52, 59
        for value in (low, high):
            degrees = value if unit == "C" else round(value * 1.8 + 32, 1)
            assert re.search(rf"(?<!\d){re.escape(f'{degrees:g}')}(?!\d)", message.replace(",", "."))
        assert "Bistecca" in message and "112" not in message and "233.6" not in message
        assert ("Fahrenheit" in message) == (unit == "F")
        assert frame(40, (60, 59, 58, 57)) == [message]
        ha.run(ha.manager.shutdown())
        ha.assert_no_hardware_writes()
