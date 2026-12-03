# Inkbird Cook Control 1.4.0

[Download the Cook Control 1.4.0 ZIP](https://github.com/zampix1/ha-inkbird-int14/releases/download/cook-control-v1.4.0/inkbird-cook-control-1.4.0.zip) · [Guida in italiano](README.it.md) · [Validation history](VALIDATION.md)

Cook Control is an optional Home Assistant dashboard and backend for supported
Inkbird thermometers. Start with working thermometer
entities from the [INT integration](https://github.com/zampix1/ha-inkbird-int14)
or the [IHT integration](https://github.com/zampix1/ha-inkbird-iht2pb-local).
Installing the driver through HACS does not install this bundle.

## Where to go

| Destination | What belongs here |
| --- | --- |
| **Cooks (HA)** | All active dishes. Start with **New cook**, choose the probe, review targets, alerts and deadline, then confirm. Leaving a draft does not arm a probe. Finish a dish separately from ending the whole cook. |
| **Physical thermometers** (second tab) | Select the thermometer to see its readings and native controls together. Each probe shows its available physical settings alongside its readings; the INT-14-BW prealarm has one selector instead of a duplicate raw number. IHT built-in/external labels do not change with the dish. |
| **Presets** | Both the library and **New cook** separate **My presets**, **Food presets**, and **Smoking and cooking chamber**. Saving a preset does not change a cook; using it prepares a draft for review. |
| **History** | Find finished sessions by date, dish or thermometer. Open a session for its readings, events and export; reusing one does not alter the archive. |
| **Settings** (gear) | Choose alert destinations and defaults. **Thermometers** links back to physical controls. **Preferences** holds language, unit and display options. **Advanced settings** holds manual service/entity values. |

HA alerts and physical alarm settings are separate. Changing an HA target does
not program the thermometer or its buzzer. A deliberate calibration or connection
change on the device page can affect the readings available to HA.

## Food and chamber on one probe

Cook Control groups readings by **physical probe**. The table shows the layouts
it looks for, not a guarantee of live data: only temperature sensors exposed
unambiguously by the installed driver are included. Discovery does not unlock
hardware writes on other models.

| Probe layout | What the readings mean |
| --- | --- |
| INT-14-BW, INT-14-BW_WH, ING14, INT-14P-BW | Four physical probes, each with one food (internal) reading and one ambient reading. Ambient measures the air near that probe. |
| INT-12I-BW | Two probes, each with food and ambient readings. |
| INT-12-BW | Probe 1 measures food and ambient; probe 2 measures food only. |
| INT-14S-BW / INT-12E-BW | Four physical probes / two physical probes, respectively. On each, **Food 1** through **Food 4** are points along the same probe, not four dishes. **Ambient** is a fifth, separate reading. |
| INT-11I-B | One food reading; no same-probe chamber sensor. |
| IHT-2PB | The built-in tip, **External 1** and **External 2** each provide one temperature. The two wired external probes are not two points on the tip. None provides a second, same-probe chamber reading. |

On a multi-point probe, select the food point to use for the dish target. The
other points are not averaged into that reading or used as a fallback if it
goes stale. When the same probe also measures ambient temperature, keep the
**food target** and optionally set **chamber limits** for the air without
assigning a second probe. For example, with a food target of **54 °C**, a chamber target
of **120 °C with a tolerance of ±5 °C** means the same as entering a low of
**115 °C** and a high of **125 °C**. Enter the tolerance as a positive
temperature difference. Changing the chamber range does not change the food target.

This is **monitoring, not temperature regulation**: HA can warn that the
chamber is outside the range, but does not adjust a heater, fan or thermometer
setpoint. If the assigned probe has no ambient sensor, a food point or a
reading from another probe is not a substitute for same-probe chamber monitoring.

## First notification and final target

| Setting | What it changes |
| --- | --- |
| HA first notification | For an armed food-core target, enter the **temperature at which HA should notify you**, or set it with the slider. Both controls use absolute temperatures in steps of **0.1 °C or 0.1 °F**, depending on the display unit. Choose **Off** to disable just this early notification; the final target alert stays separate. |
| Thermometer prealarm | A supported INT-14-BW probe still offers **Off**, or **10, 20, 30 or 40 °C** below its own physical target (**18, 36, 54 or 72 °F**). Opening the page or changing an HA value does not program the device. |

The built-in **Medium Steak** preset proposes a **54 °C target** and a **49 °C
first notification**. To be notified at **48 °C**, enter **48**, not 6:
HA stores the difference of 6 °C internally. The supported offset is 0–40 °C
(0–72 °F), measured from the HA target; it is **not** the slider's absolute
temperature scale. Personal presets, including copies of the steak preset, do
not receive the new defaults. Changing language translates built-in labels,
not personal recipes.

Hardware sync is explicit and requires an **exact** supported offset. For
example, neither 5 °C nor 6 °C is a physical setting: HA can use either
without rounding it to a hardware step or sending a device command.
Matching the offsets explicitly does not synchronize the targets. If the HA
target is 80 °C and the physical target is 90 °C, a 10 °C offset on each means
two different thresholds: 70 °C in HA and 80 °C on the device. If a hardware
change is not confirmed, check the device separately; do not assume the HA
save failed or that the thermometer changed.

**When a probe is offline:** with HA running, you can still review presets,
archives and a draft. Starting a new dish requires a recent reading from the
selected sensor. A stale reading is not a new threshold crossing. If the
station cannot report the prealarm settings for all probes, Cook Control
does not guess the missing values or send the physical update. A saved HA
setting alone does not confirm a write to the thermometer.

The live UI check used the earlier `ui.5` draft and was cancelled before
starting a cook. See the [validation history](VALIDATION.md) for what was
tested offline on 1.4.0; this is not a live installation or hardware test of 1.4.0.

## Notifications and access

Home Assistant always receives a persistent notification. In **Settings > Alerts**
select an additional notification destination, an announcement speaker/group
or a TV for silent on-screen text. For multiple Echos, name the announcement
group, select its speakers and save them; select that group as the voice output.
Native Alexa uses Alexa Media Player, not OpenAI. If the inventory is incomplete,
refresh the speaker list or edit the existing helper values under Advanced settings.
An explicit notification service takes precedence over the fallback. No automatic
volume, TV power or input changes. Opening a page does not send a test.

Announcements use the dish name ("Brisket has reached 85 degrees") rather than
an entity ID. Without a dish name, speech uses the physical channel and friendly
thermometer name. Fahrenheit speech identifies the unit. C/F in Preferences
changes presentation, not stored thresholds; CSV temperature columns use Celsius.
IHT per-probe freshness requires a driver exposing `temperature_update_epoch`;
older drivers fall back to the device timestamp. Installing this bundle does not
replace either driver or extend the 120-second freshness window.

**Notification tests** sends a real test only when the corresponding thermometer
button is pressed. The latest result summarizes accepted, pending and failed
outputs; expand it for individual destinations and errors. Previous tests stay
collapsed. Service acceptance is not evidence that someone heard an Echo or saw
a TV popup. A test does not arm a probe or start a cook.

**Privileges are unchanged.** An HA administrator is required for the Cook
Control dashboard subscription and commands (including archives and tests).
Dashboard visibility is not authorization. There is no separate non-admin
operator role: do not grant administrator rights or remove backend checks simply
to expose the dashboard. Existing HA service/helper permissions still apply.

## Install or upgrade

1. Download the **ZIP asset**, not GitHub's source-code archive, from the
   [Cook Control 1.4.0 release](https://github.com/zampix1/ha-inkbird-int14/releases/tag/cook-control-v1.4.0).
   Extract it outside the HA configuration directory. It contains the Cook
   backend, YAML package, web modules and dashboard definition, not the drivers.
2. **Upgrading?** Finish active cooks or plan for the interruption. Make a
   restorable HA backup including Cook Control storage and archive segments.
   Keep the previous bundle, dashboard configuration and exact resource URL.
   Do not delete helpers or re-pair thermometers.
3. Copy `custom_components/inkbird_cook_control/`, `packages/inkbird_bbq.yaml`
   and `www/inkbird-int/` from the ZIP into the corresponding locations in
   your HA configuration. On upgrade, replace the matching Cook files with the
   versions from the **same ZIP**; keep unrelated files. Enable packages under
   the existing `homeassistant:` configuration if needed (for a directory named
   `packages`, use `packages: !include_dir_named packages`). Load the BBQ
   package once; do not re-enable old shared alarm automations.
4. Check the HA configuration and restart **Home Assistant** to load the
   backend and package. Refreshing a browser alone does not load Python changes.
   In the dashboard resources, add one **JavaScript module** with this URL.
   On upgrade, edit the existing Cook Control resource instead of adding another:
   `/local/inkbird-int/inkbird-int-cook-control.js?v=1.4.0`.
5. Use the supplied [dashboard.yaml](dashboard.yaml) as the raw configuration
   of a **dedicated Cook Control dashboard** (in the ZIP: `cook-control/dashboard.yaml`).
   Its strategy is `custom:inkbird-cook-control`. Reload the browser or Companion app.
6. Open the dashboard as an administrator. Check probe assignments, saved
   presets, archives, units and alert destinations. To inspect the early alert
   without starting a cook, open **New cook**, change the first notification
   in the draft and cancel. No test notification or hardware change is needed.

## Rollback

Keep the pre-upgrade backup untouched. Export any new sessions worth retaining
before reverting: an older backend may not understand new state. Restore the
matching **backend, package, frontend, dashboard and exact old resource URL**
together with compatible pre-upgrade storage. Restore a complete HA backup if
necessary, considering changes made elsewhere since that backup. Do not remove
the backend package entry when returning to a version that uses it. Do not
delete archives, reset helpers, re-pair devices or install a second resource
to work around a stale tab. Check configuration, restart, reload the browser and
verify the old version, history, targets and output settings before resuming.

See the [third-party notices](THIRD_PARTY_NOTICES.md) for dashboard attribution.
