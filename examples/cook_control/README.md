# Inkbird Cook Control

[Cook Control 1.4.1 ZIP](https://github.com/zampix1/ha-inkbird-int14/releases/download/cook-control-v1.4.1/inkbird-cook-control-1.4.1.zip) · [Guida in italiano](README.it.md) · [Validation history](VALIDATION.md)

The installation steps are for **Cook Control 1.4.1**. The ZIP includes the dashboard and the Cook Control backend, not the INT or IHT drivers.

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

## Multi-probe cooks (development builds)

**Multi-probe cook** groups two to eight probes, even on different thermometers.
Assign each food probe to a dish and optionally choose one shared chamber probe.
Every dish has its own early alert, target and finish command. One alert uses
the lowest assigned food reading, and only if all of those readings are fresh.
An offline or removed probe puts that dish in **Check readings**, not at target.
The curves remain separate. Finishing a dish leaves the other dishes and oven
recording, even when they use the same thermometer.

**Also alert for individual probes** keeps each probe's early and target
notifications distinct from the dish's result. This is on by default for new
multi-probe cooks and can be turned off per dish. At a 75 °C target, readings
of 75 and 74 °C can trigger the first probe's alert, but not the dish alert.
When both alerts coincide, only the dish alert is sent. A one-probe dish
never sends duplicates; **New cook** still uses its ordinary probe alerts.

**Change phase** changes the food and chamber thresholds together without restarting
the clock. Optional phase texts can say what to check at the early or target alert.
**Reminder** and **Stop in…** are one-off, cancellable timers. A target alert never
ends a cook. An armed group chamber probe that remains stale generates a separate
notification after 90 seconds of stale status; reconnecting rearms it.

Use **Out of food** when removing a food probe and **Back in food** when reinserting
it. Cook Control preserves the raw data, but leaves a gap in the food graph and
suspends temperature alerts until a fresh reading after reinsertion. A change in
temperature alone is not proof of a fault.

The archive displays one timeline for the group, with phase markers and separate
traces. The individual device recordings and downloads remain accessible; legacy
archives are not merged or rewritten. This workflow needs the matching development
backend and frontend; it is not in the published 1.4.1 ZIP linked above.

## Which reading do I use?

**If you installed the 1.4.0 ZIP**, the oven-only form asks for a **Reading source**. **Ambient sensor** means the exposed head of the selected wireless probe. **Dedicated probe** means the primary reading of the probe you already selected; it does not select a second probe. Use that option with an IHT-2PB **external wired** probe placed in the oven. Do not use a wireless food tip to measure oven air.

**In 1.4.1**, open **New cook** or edit a dish. Choose the assigned probe, then answer **What are you monitoring?** when the probe supports both roles:

| What you want to monitor | What to select |
| --- | --- |
| Food, optionally with an oven alert | **Food**. Set the food core target. If the probe also has an ambient head, enable oven/BBQ range monitoring and enter the limits. No second probe is needed. |
| Just the oven or BBQ | **Oven/BBQ only**. A wireless station uses only the exposed head. On the IHT-2PB, assign **External 1** or **External 2** to this job; the built-in tip is not an oven probe. |

If you still see **Reading source** on 1.4.0, that is expected. If you have already installed the newer frontend, reload the dashboard tab (Ctrl+F5 on desktop) and reopen the form. Reloading does not upgrade the installed version.

In the **Cooks (HA)** grid, cards line up by row and stack on narrow screens. **Edit dish**, **Extend deadline** and **Finish dish** affect only that card. **Removed from heat: start rest** starts the dish's rest timer without finishing it. Use **Add dish** under the thermometer name for another dish in the same cook. **Finish all on this thermometer** lists the affected dishes and asks for confirmation; dishes on another station keep cooking.

Each card plots its temperature over time. Expand **Temperature trend** for detail: the food and exposed head share a time axis, but each has its own temperature scale. Reference lines show the current food target and optional HA early alert; shading on the head chart marks the configured oven range. An oven-only probe shows only the oven chart. A gap means there is no reading, not that the temperature fell to zero. In **Active probes · last hour**, switch between food and oven readings and select a dish to see its thresholds. Selecting a trace does not change any alerts.

When a probe also measures the air, **Oven/BBQ** on its dish card is the reading from the exposed head. The card shows the configured limits and whether the temperature is **In range**, **Below minimum** or **Above maximum**. This compares the current reading with the limits; it does not mean an alert has fired. With no range configured, only the reading is shown. Stale readings are not classified.

## Food and chamber on one probe

**With an INT-14-BW station:** insert the tip into the food past the engraved line and keep the head exposed. The tip measures food (−10 to 100 °C); only the head measures air (0 to 300 °C). One probe can track a 54 °C food target and a 105–115 °C oven range. Even when monitoring only the oven, do not leave the whole wireless probe on the grate. [INKBIRD INT-14-BW manual, probe placement](https://www.inkbird.com/cdn/shop/files/INT-14-BW_English_manual_V5.0.pdf#page=14).

**With an IHT-2PB instant-read thermometer:** use one of the two **wired** probes for the oven, not the fold-out tip. You can put one wired probe in the food and use the other for the oven; each measures only where you place it. Their measuring range is −50 to 300 °C. Keep the handheld unit outside and the cables away from flames. [INKBIRD IHT-2PB manual, external probes](https://www.inkbird.com/cdn/shop/files/IHT-2PB_English_Product_Manual.pdf#page=26).

**Oven/BBQ only:** to measure the air at one spot on the grate with the station, one option is to insert the tip past its mark into a large enough potato. Keep the head exposed, clear of the grate and flames. Set just the oven limits: the potato temperature must not trigger a food alert.

Cook Control groups readings by **physical probe**. The table shows the layouts
it looks for, not a guarantee of live data: only temperature sensors exposed
unambiguously by the installed driver are included. Discovery does not unlock
hardware writes on other models.

For measuring ranges and mapped channels, see the [station and community-tested models](PROBE_LIMITS.md) and [experimental and catalog-only variants](PROBE_LIMITS_VARIANTS.md).

| Probe layout | What the readings mean |
| --- | --- |
| INT-14-BW, INT-14-BW_WH, ING14, INT-14P-BW | Four physical probes, each with one food (internal) reading and one ambient reading. Ambient measures the air near that probe. |
| INT-12I-BW | Two probes, each with food and ambient readings. |
| INT-12-BW | Probe 1 measures food and ambient; probe 2 measures food only. |
| INT-14S-BW / INT-12E-BW | Four physical probes / two physical probes, respectively. On each, **Food 1** through **Food 4** are points along the same probe, not four dishes. **Ambient** is a fifth, separate reading. |
| INT-11I-B | One food reading; no same-probe chamber sensor. |
| IHT-2PB | **Built-in tip** for spot checks; **External 1** and **External 2** for food or oven temperature depending on placement. One reading per probe. |

On INT-14S-BW and INT-12E-BW, set **one food target**. For new cooks, choose when Home Assistant should notify you:

- **First point** (default): notify as soon as a current food point reaches the target. For a 54 °C target with readings of 54, 53, 50 and 48 °C, the alert fires immediately and reports a low of 48 °C and a high of 54 °C.
- **Average of all four points**: the same readings average 51.25 °C and do not trigger the alert. At 59, 53, 52 and 52 °C, the average reaches 54 °C and the alert reports the low of 52 °C and high of 59 °C. If a current point is missing, HA does not calculate a partial average.

Low and high are readings, not extra targets. The head never counts towards either calculation. Existing cooks set to a specific food point keep using it. These are HA rules and do not change the station's physical alarm.

When the same probe also measures ambient temperature, keep the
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

The [validation history](VALIDATION.md) separates the earlier draft UI check, offline alert tests and the live installation of the private build. Installation and probe discovery do not confirm a physical buzzer or speaker announcement.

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
   [Cook Control 1.4.1 release](https://github.com/zampix1/ha-inkbird-int14/releases/tag/cook-control-v1.4.1).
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
   `/local/inkbird-int/inkbird-int-cook-control.js?v=1.4.1`.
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
