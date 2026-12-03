# Probe measurement and heat limits

These are INKBIRD's measurement ranges for the exact models below, not recommended cooking targets or physical alarm settings. Page numbers refer to the PDF viewer, counting the cover as page 1. Channel IDs repeat on each physical probe.

| Model and INKBIRD manual | Hardware: probes × sensors per probe | Food measurement | Chamber measurement | Short-term heat tolerance | Cook Control IDs per probe; total mapped |
| --- | --- | --- | --- | --- | --- |
| [INT-14S-BW, pp. 6, 11][14s] | 4 × (4 food + 1 ambient) | −10 to 100 °C | 0 to 300 °C | No timed allowance specified; manual cautions against use above 300 °C | `food_1` through `food_4`, `ambient`; **20** |
| [INT-12E-BW, pp. 7–9, 19][12e] | 2 × (4 food + 1 ambient) | −10 to 100 °C; device warning at 96 °C | 0 to 300 °C | No timed allowance specified; manual cautions against use above 300 °C | `food_1` through `food_4`, `ambient`; **10** |
| [INT-11I-B, pp. 3, 6, 14][11i] | 1 × (1 food only) | −10 to 100 °C; device warning at 96 °C | No ambient sensor | No timed allowance specified; keep the tip in food, past the insertion mark; no direct fire or burning charcoal | `temperature`; **1** |
| [INT-14-BW, V5.0, pp. 6, 11][14] | 4 × (1 food + 1 ambient) | −10 to 100 °C | 0 to 300 °C | No timed allowance specified; manual cautions against use above 300 °C | `temperature`, `ambient`; **8** |

- **Heat exposure:** 100 °C (212 °F) is the upper food measurement limit. On the three chamber-capable models, 300 °C (572 °F) is the upper ambient measurement limit. The manufacturer cautions that hotter conditions can damage the probe battery; this is a use limit, not a documented protective alarm at 300 °C. None of the four manuals specifies a safe duration above its limits. Do not use a measurement endpoint as a searing rating. The 96 °C (205 °F) warning, where listed, is for probe protection, not an HA alert. INKBIRD's [INT-11I-B FAQ][11faq] explicitly rules out ambient monitoring.
- **Mapped channels:** Totals describe channels supported by the [driver profiles][profiles], not a promise that every entity is installed, enabled or reporting. [Cook Control discovery][discovery] keeps the four numbered food points distinct and maps the driver's single `internal` point to `temperature`. Only `ambient` measures the chamber. The [validation matrix][matrix] identifies INT-14-BW as tested, INT-14S-BW and INT-12E-BW as community-validated read-only profiles, and INT-11I-B as experimental. A read mapping does not establish support for writing an alarm to the probe.
- **Historical cross-check:** The [INT-14-BW FCC user-manual exhibit, pp. 4–5][fcc14] identifies four probes and confirms both sensor types and ranges for the **non-S** model. Research-workspace archive: `out/fcc-2ayzd-thermometers-20261109/documents/2AYZD-14-BW/8912518-user-manual.pdf` (not required for installation). That exhibit is not evidence for the other three variants; their rows use their own manufacturer manuals.

[14s]: https://www.inkbird.com/cdn/shop/files/INT-14S-BW_English_manual.pdf?v=13153380980030193272#page=6
[12e]: https://www.inkbird.com/cdn/shop/files/INT-12E-BW_English_product_manual.pdf?v=13540135710531577554#page=9
[11i]: https://www.inkbird.com/cdn/shop/files/INT-11I-B_English_product_manual.pdf?v=2568936827047968172#page=6
[14]: https://www.inkbird.com/cdn/shop/files/INT-14-BW_English_manual_V5.0.pdf?v=13041521530102009417#page=6
[11faq]: https://uk.inkbird.com/products/bluetooth-mini-wireless-meat-thermometer-int-11i-b
[fcc14]: https://fccid.io/2AYZD-14-BW/User-Manual/User-Manual-8912518.pdf#page=5
[profiles]: https://github.com/zampix1/ha-inkbird-int14/blob/cook-control-v1.4.0/custom_components/inkbird_int14/models.py
[discovery]: https://github.com/zampix1/ha-inkbird-int14/blob/cook-control-v1.4.0/examples/cook_control/custom_components/inkbird_cook_control/__init__.py
[matrix]: https://github.com/zampix1/ha-inkbird-int14/blob/cook-control-v1.4.0/docs/model_profiles.md

## Which food temperature controls the cook?

**For both multi-sensor models, the displayed food reading and the trigger for the physical food target are undocumented at the individual sensor level.** Neither manual identifies a minimum, maximum, average, fixed point or user-selected food point for either purpose. They also do not say that the display and the alarm use the same rule.

- **INT-14S-BW:** The [manual, pp. 9–10][14s-display] describes a flashing preset-reached indicator. In local mode the user selects a **physical probe**, then a menu, doneness or custom target. This does not select one of the four food sensors listed on [p. 6][14s]. The 55 °C warning on p. 9 is for the **base**.
- **INT-12E-BW:** The [manual, pp. 16–17][12e-display] gives each physical probe (black or white) its own display area. The digits flash at the preset; pressing the button shows the preset for two seconds before the live reading returns. It does not identify which food point supplies either value used for display or triggering. The [96 °C probe-protection warning, p. 9][12e], is separate from the cooking target.

**Cook Control 1.4.0 (historical):** A new dish defaulted to the first food point in the discovered layout (`food_1` on a complete probe). That was an HA selection, not a documented INKBIRD default.

**New HA policies (after 1.4.0):** On INT-14S-BW and INT-12E-BW, a dish still has **one food target**. The policy determines when HA reports that target reached:

- **First point to target (`first_to_target`, default for new dishes):** HA compares the hottest fresh, in-range food reading with the target. One point at or above the target is enough; the other points may still be cooler. With no valid food reading, there is no target notification.
- **Mean of four (`food_mean`):** HA compares the arithmetic mean of `food_1` through `food_4` with the target, before rounding for display. If any point is missing, stale or out of range, HA does not calculate a partial mean or trigger the target.

For either policy, the target notification reports the coolest and hottest valid food readings (**MIN/MAX**). If fewer than four points contributed, it also says how many were current. These are measurements, not extra targets. The optional oven range uses only the same probe's `ambient` reading, which is excluded from the food calculation and MIN/MAX. Neither policy claims to reproduce the native display or physical alarm.

[14s-display]: https://www.inkbird.com/cdn/shop/files/INT-14S-BW_English_manual.pdf?v=13153380980030193272#page=9
[12e-display]: https://www.inkbird.com/cdn/shop/files/INT-12E-BW_English_product_manual.pdf?v=13540135710531577554#page=16
