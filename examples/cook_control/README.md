# Inkbird Cook Control 1.3.0

[Guida in italiano](README.it.md). This is the optional Cook Control release,
not the version of the INT thermometer driver. The [validation log](VALIDATION.md)
includes results from older releases; those are not physical tests of 1.3.0.

## Where to go

The [standalone ZIP](https://github.com/zampix1/ha-inkbird-int14/releases/download/cook-control-v1.3.0/inkbird-cook-control-1.3.0.zip) includes the Italian food preset labels as well as the original English names. Changing language only changes built-in labels, never your saved recipes.

| Destination | What belongs here |
| --- | --- |
| **Cooks (HA)** | All active dishes. Start with **New cook**, choose the probe, review targets, alerts and deadline, then confirm. Leaving a draft does not arm a probe. Finish a dish separately from ending the whole cook. |
| **Physical thermometers** (second tab) | Select or rename a thermometer. Read temperatures, batteries and the physical limit; use the controls actually exposed by the driver. Connection diagnostics and advanced hardware controls expand on demand. Probe numbers and the IHT built-in/external labels do not change with the dish. |
| **Presets** | Select or maintain named recipes. Saving a recipe does not change a cook; using it prepares a draft for review. |
| **History** | Find finished sessions by date, dish or thermometer. Open a session for its readings, events and export; reusing one does not alter the archive. |
| **Settings** (gear) | Choose alert destinations and defaults. **Thermometers** links back to physical controls. **Preferences** holds language, unit and display options. **Advanced settings** holds manual service/entity values. |

HA alerts and physical alarm settings are separate. Changing an HA target does
not program the thermometer or its buzzer. A deliberate calibration or connection
change on the device page can affect the readings available to HA. INT-14-BW
has four food probes with ambient readings. IHT-2PB has a built-in tip and two
external channels, not a fourth or ambient probe.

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

## Build and install in isolation

1. From this source directory, run `python build_bundle.py` (Python 3.10+ and
   Node.js 22+ on PATH; no npm install). The default output is
   `inkbird-cook-control-1.3.0.zip`; `--output PATH` selects another location.
   The bundle contains the optional backend, one YAML package, frontend modules
   and documentation, not the INT/IHT integrations or any household data.
2. Stage the ZIP in an empty scratch configuration directory. For an HA trial,
   use an isolated test instance with dummy entities and no real device, voice,
   TV or phone credentials. Never connect a restored test clone to household
   hardware or notification providers. Do not copy test fixtures into production.
3. Before any separately approved production upgrade, finish cooks or plan for
   interruption. Make a restorable HA backup including private `.storage` (all
   segments), the Cook Control backend, package, frontend, dashboard YAML and
   exact old Lovelace resource URL. Do not publish the backup or raw archives.
4. Merge only `custom_components/inkbird_cook_control/`,
   `packages/inkbird_bbq.yaml` and `www/inkbird-int/` from the same ZIP into
   the HA configuration directory. Preserve unrelated files, driver entries,
   pairing and helpers. Enable `packages: !include_dir_named packages` under
   the existing `homeassistant:` key if needed. Load exactly one BBQ package;
   do not re-enable the legacy shared alert automations.
5. Check the HA configuration, then restart the test instance. Replace the
   existing Cook Control **JavaScript module** resource (do not add a duplicate):
   `/local/inkbird-int/inkbird-int-cook-control.js?v=1.3.0-it.1`.
   Use [dashboard.yaml](dashboard.yaml) as the dashboard's raw configuration,
   with strategy `custom:inkbird-cook-control`. Reload the browser/Companion app.
6. As an administrator, verify both first-page titles, the second physical tab,
   Presets, History and the settings gear. Check independent dishes, old archives,
   units and delivery preferences before using the package with real outputs.
   Static bundle extraction and browser fixtures are not a real HA restart or a
   physical threshold/delivery test.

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
