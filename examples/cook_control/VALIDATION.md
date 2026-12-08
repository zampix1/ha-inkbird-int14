# Cook Control Validation

## Cook Control 1.5.0 - multi-probe cooks and independent dishes

- **Engine and HA adapter, offline:** 413 Cook Control tests passed. The
  shared-chamber fixture covers two separately finished dishes on the same
  station, a wired oven probe on another thermometer, and independent early
  and target latches. At a 75 °C target, 75/74 °C or a stale second reading
  cannot produce the combined alert. Two fresh probes must stay at the
  target for 30 seconds; optional per-probe alerts retain their identity,
  and coincident alerts are not repeated. The tests cover probe removal and
  reinsertion, threshold changes without resetting history, one-off
  reminders, timed archive closure, and chamber loss and recovery.
- **Dashboard, simulated HA:** Edge/Playwright covered role and dish
  assignment, missing-reading status, close-one-dish commands, the common
  archive graph, and the unchanged single-probe flows. Multi-probe controls
  were checked at 1180, 390 and 320 px. Simulated notification services
  establish message content and routing, not audible playback.
- **Private development installation:** on 2026-12-07, after one Core restart, the
  updated backend reported grouped preparations and the served frontend
  files matched the deployment. Cook Control settings, personal presets,
  the archive index and stored archive bytes matched the pre-update
  snapshot. No live threshold crossing, test announcement or device
  command was attempted; unavailable physical controls were not reread.
  This was a private development build, not a live installation of the public
  1.5.0 ZIP.

## Cook Control 1.4.1

The private grid/oven frontend was loaded on the existing `1.4.1b1` backend without a restart; the served files matched the deployment and before/after checks found no changes to presets, thresholds or alarms. This was not a live installation of the final public ZIP.

The browser suite uses simulated HA to exercise matched card and button heights with four and six dishes, unequal chamber and delivery content, one-column mobile cards, the shared graph and commands scoped to individual dishes or thermometers. It checks the oven range in Italian/°C and English/°F, including readings exactly at the limits, stale readings, and physical probes that cannot report chamber temperature.

### Private build on a running Home Assistant

On 2026-12-03, after one Core restart, the Cook Control subscription reported `1.4.1b1` and both grouped-probe and multi-point capabilities. All ten dashboard assets served over HTTP matched the candidate. The running backend discovered four INT-14-BW probes with one food point and one ambient head each. On two IHT-2PB units it offered the external wired probes, but not the fold-out tip, as oven sources.

The active session, dish settings, personal presets and history IDs matched the pre-update snapshot. No thermometer command was sent; the physical target values were unavailable before the restart and could not be compared. No live INT-14S-BW or INT-12E-BW, food-target crossing, speaker output or buzzer was tested in this installation.

### Offline checks

These are **offline software checks**, not tests on the owners’ thermometers:

- The registry and engine tests distinguish 13 INT driver profiles: nine with mapped temperatures and four with no live Cook Control channels. See [model limits](PROBE_LIMITS.md) and [other profiles](PROBE_LIMITS_VARIANTS.md). A chamber-only cook on a wireless probe reads the exposed head. The potato-holder test varies the food tip from 49 to 99 °C without assigning a food target or producing a food alert.
- The notification-payload test runs the real Cook Control manager, engine and delivery planner with fake HA services. At a 54 °C target, **54 / 53 / 50 / 48** triggers the first-point policy with **48–54 °C** in the message. The mean policy does not trigger on those readings or on **58.9 / 53 / 52 / 52** (53.975 °C). It triggers on **59 / 53 / 52 / 52**, reporting **52–59 °C**. No second notification is sent as the remaining points warm up. The independent 112 °C oven reading never enters the food span. Italian/Celsius and English/Fahrenheit messages were checked. No audio or hardware actuation was requested.
- The Edge dashboard matrix exercises nine mapped INT profiles, the legacy station alias and IHT-2PB at 390 and 1280 px in Italian/°C and English/°F, using registry fixtures and simulated HA card hosts. The run completed **265 cases with zero failures**, recorded 102 screenshots and made no external requests or live writes. It covers new cooks, review, edits, missing/stale readings, physical control visibility, distinct food points and the oven-only workflow. This is not a screenshot of a community member’s actual HA installation.

## Cook Control 1.4.0

| Evidence | What it establishes |
| --- | --- |
| 1.4.0 backend and bundle, offline | The early-alert suite and reproducible-bundle test passed (42 cases). They cover a separate early and final notification, Celsius/Fahrenheit offsets, stale readings, and updating the built-in steak defaults without changing personal presets. The ZIP test compares two builds, checks the file inventory and extracts into an isolated configuration. |
| 1.4.0 dashboard, simulated HA | The cooking UI tests passed in a headless browser at 1180, 390 and 320 px. Field and slider use the absolute first-notification temperature; tests cover both units, Off, unsupported hardware offsets and explicit exact matches. Simulated hardware calls verify which commands the UI requests, not what a thermometer receives. |
| Earlier live UI check (`1.3.0-ui.5`) | The first-notification controls were checked in a draft on a running Home Assistant. The draft was **cancelled**, not started. This checks the UI flow, not a threshold crossing, physical prealarm or notification delivery. |

The public [1.4.0 ZIP](https://github.com/zampix1/ha-inkbird-int14/releases/download/cook-control-v1.4.0/inkbird-cook-control-1.4.0.zip)
was **not installed on a live Home Assistant as part of these checks**.
The installed versions and physical observations below are historical.

### Grouped probes and chamber monitoring

The [driver profiles](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/model_profiles.md)
distinguish physical probes, food measuring points and ambient channels. A
catalogued layout is not evidence that Cook Control can discover it or that a
thermometer accepts writes. In particular, two external IHT-2PB probes do not
constitute a multi-point probe with an ambient channel.

The combined case is **one dish on one physical probe**: the food target uses
one food point; the independent chamber alert uses that probe's ambient sensor.
A chamber target of 120 °C with an explicit ±5 °C tolerance and limits of
115–125 °C describe the same interval. Neither form changes the food target
or regulates the heat source.

Two checks were run offline:

- With a simulated HA entity registry, discovery matched the nine INT layouts
  listed in the [guide](README.md#food-and-chamber-on-one-probe) and the three
  distinct IHT-2PB channels. Four catalog-only profiles were excluded. Missing
  or ambiguous sensor entries were not replaced with guessed readings.
- With a simulated clock, the engine used **Food 3** for a 54 °C target even
  when the other food points were hotter. It emitted both a food-target notice
  and a chamber notice on the same tick: high at 126 °C in target-and-tolerance
  mode, low at 114 °C with explicit limits. Missing, zero and inconsistent
  target-mode tolerances were rejected. These are engine notices, not evidence
  of delivery to a phone or thermometer.

#### Read-only discovery against a live registry

The local candidate classified the live HA entity registry in memory, without
changing it. It grouped four INT-14-BW station probes, each with a food reading
and an ambient reading, and two IHT-2PB handhelds, each with three food-only
probes (built-in tip and two wired probes). This verifies entity grouping for
those layouts, not fresh measurements or discovery of a live multi-point model.

**INT-14-BW freshness limit:** If a point has no measurement timestamp, Cook
Control can use the latest station BLE/LAN packet time to estimate the freshness
of that point's reported value. When a probe connection entity is available, it
must report connected for this estimate; without one, the connection is unverified.
A packet can carry non-temperature data: its time is **not** a per-sensor
measurement time or proof that food and ambient were sampled together. It does
not override a stale or invalid per-point timestamp, supply a missing temperature,
or substitute a reading from another point or probe.

#### Fixture alerts through live notification services

Two fixture-generated messages, a **48 °C food early alert** and a **116 °C
chamber-high alert**, went through the local candidate's `delivery.plan` and
`delivery.send` into real HA notification services. HA and the configured Alexa
outputs accepted both messages. The TV was off and was skipped. No listener
confirmed hearing either announcement; service acceptance alone does not establish
audible playback.

The temperatures came from the fixture, not a live threshold crossing. No
1.4.0 installation or thermometer actuation was part of these checks.

## Cook Control 1.3.0, 2026-12-03

- The Italian preset update (`1.3.0-it.1` frontend) was installed and the
  served modules checked against the tested bundle. The saved library was
  compared before and after without restarting Core. Isolated browser tests
  covered all five built-in food labels in English and Italian, and a personal
  preset sharing a built-in name, in both the library and the draft wizard.
- The isolated manager, dashboard and browser tests exercise two dishes on one
  station and another on a handheld. Closing one does not close its siblings.
  Drafts, preset changes and history reuse do not start a cook or send a device command.
- Simulated clocks cover timeout, extension and restart; an expired cook is not
  reported as ready. Closing or expiring a dish frees its probe, not the library.
  Renaming a dish does not repeat a notification; a late service reply cannot
  be attributed to a subsequent cook.
- The legacy personal preset migrates without changing its target. Multiple
  saved presets survive reload. Celsius and Fahrenheit browser scenarios cover
  food targets and environmental bands. Smoke and chamber templates require
  the operator to choose appropriate bounds, not a universal food safety target.
- The archive fixture has 56,183 samples. Segmented paging, bounded chart data,
  complete exports and uninterrupted real-time ticks are covered separately.
- Delivery text and routing were verified using simulated services, not by
  causing physical alarms or speaking on a household speaker. A replay of
  Recorder state changes is not ground truth for detecting a real cooking stall.

## Cook Control 1.2.1 Preview, 2026-11-05

- Published as a prerelease, replacing the withdrawn 1.2.0 ZIP. End-to-end
  INT/IHT threshold and output validation was still pending for this version.
- All 256 Python tests, Node contracts and Ruff format/lint checks pass. Focused
  tests cover delivery errors, lock isolation, timeout/unknown results,
  restart recovery, per-output plans, zero/manual/auto rest, missing probes,
  per-channel stall, battery deduplication, atomic preset save, safe legacy
  commands and segmented archive roundtrips.
- Edge desktop/mobile checks cover 4/3/3 channels, view selection without writes,
  live readings during editing, C/F, preset save/apply, stall controls, device
  views and active history refresh. TEST commands preserve cook settings/indexes.
- Installed after backups and one authorized restart on HA 2026.11.0. The backend
  reports 1.2.1, all three driver entries are loaded, and no backend errors were
  logged. Protected targets, names, arming state, Echo/TV helper settings and all
  three existing archives compare identically before and after.
- The live HA UI renders all four views. Device selection shows the correct
  4/3/3 layout and native driver cards; stall/rest controls and earlier archives
  open correctly. No target/arming edits, announcement tests or physical writes
  were made during this verification. Thermometers had no fresh readings.
- The 1.2.0 physical Echo/TV confirmation below belongs to its earlier router test,
  not this delivery implementation. New physical confirmation is still required.

## Cook Control 1.2.0 Preview, 2026-11-05

- 316 Python tests pass on the development branch and 242 on the isolated stable-release branch. They cover independent three-device alert latches, per-channel edits, restart recovery, migration, history gaps, friendly spoken names, battery/stall guards and explicit Alexa group membership. These include isolated HA boundary tests, not a substitute for physical cooking tests.
- Node frontend contracts pass. Playwright/Edge checks at 1440px and 390px verify four INT food cards and three cards per IHT, no horizontal overflow, no JavaScript errors, and no HA write calls when switching the view.
- Illustrated probes, circular gauges and per-channel mini-graphs are retained. The custom preset editor is tested through opening, editing, cancelling, saving without target changes, and applying only to the selected device/channel. HA target/arming state is not changed by opening or saving a preset.
- Installed on HA 2026.11.0 after backup and one authorized restart. Backend loaded successfully and discovered one INT-14-BW and two IHT-2PB devices through stable registry identities. Existing protected helper values survived unchanged.
- Recorded three simultaneous sessions clearly named as installation checks, then finished and exported each one. No fake temperature states, armed alerts or threshold changes were used. With thermometers not supplying recent data, the records correctly contain gaps.
- Verified the live dashboard selector, archive and CSV download. A notification-router test completed the configured Alexa and webOS calls without changing thresholds or output volumes.
- A repeat test separately confirmed audible speech and a visible TV popup. Neither router test demonstrated a fresh real-device threshold crossing with that backend.
- The stable release branch retains the v0.2.10 integration/domain/driver code apart from the manifest version. The canonical strategy was tested against a pre-existing cached single-cook constructor; it does not reuse it. Installation guides explicitly migrate that strategy to prevent the old reset warning.

## Cook Control 1.1.0

Published as the separate `inkbird-cook-control-1.1.0.zip` asset with
v0.2.11-beta.4. It also works with the stable integration; installing the
Bluetooth beta is not required.

### Release Check, 2026-11-04

- 275 Python tests and the frontend Node checks pass. Additional coverage checks
  same-device selection as a no-op, preserving existing helper values on upgrade,
  distinct labels for same-named thermometers and read-only dashboard generation.
- INT's four food/ambient cards and IHT's three single-temperature cards were
  inspected in an isolated preview at 1200px and 390px widths. No horizontal
  overflow; unavailable readings remain blank. This preview uses sample data,
  not a connection to HA.
- The existing HA 2026.10.4 installation was inspected read-only. All 87 protected
  settings and the deployed package/module file hashes stayed unchanged. One
  dashboard resource was registered, Alexa's notify service existed and no BBQ
  errors appeared in the current system log.
- No thermometer had fresh readings during this release check. No test notification,
  source switch, device write, HA restart, integration reload or deployment was
  performed. Physical delivery evidence is from the earlier checks below.

### Live IHT Check, 2026-10-30

- The picker lists the INT-14-BW and both configured IHT-2PB devices separately,
  including an INT whose optional model diagnostic entity is disabled.
- IHT-2PB uses built-in, external 1 and external 2. The active device's built-in
  and external 2 temperatures populated; unplugged external 1 and slot 4 remained
  unavailable. No ambient temperature or battery percentage is fabricated.
- Switching runs a dedicated HA-only reset before changing the source. Source
  attributes protect against an old frame; old reminders are cancelled. Derivative
  consumers ignore their buffer for 12 minutes after a device change.
- A controlled target on the unused room-temperature built-in tip passed the real
  30-second trigger. The notification trace finished with native Alexa and LG notify
  calls and no errors. Echo audio was confirmed; physical delivery of the TV
  popup was **not confirmed in this test**.
- Test helpers were restored; the cooking external channel and device thresholds
  were unchanged. No HA restart or integration reload. Existing automation
  enablement and TV destination were preserved.
- 269 Python tests plus frontend mapping/selection tests passed. This includes
  stale data, missing channels, Celsius/Fahrenheit conversion, source isolation,
  explicit model guards, disarming, cancellation and raw battery handling.
- Desktop and 390x844 mobile views were inspected with the actual IHT readings.
  The selector is compact, the three channel names fit, and disconnected channels
  do not leave a spinning per-probe graph. The shared source-specific history remains.

Version 1.1.0 tested one selected cook at a time. It did not merge the INT and IHT device
integrations or validate other INT model layouts.

## Earlier INT-14-BW Check, 2026-10-26

Cook Control for v0.2.10 was checked with Home Assistant 2026.10.4 and INT-14-BW.
This page distinguishes observed behaviour from tests using controlled inputs.

### On A Running Home Assistant

| Check | Result |
| --- | --- |
| Four physical probes, eight live food/ambient channels | Populated during a real cook; existing entity, unique and device IDs preserved. |
| Existing cook | Probe 1 name, HA target and station threshold preserved. No thermometer write, pairing change or HA restart. |
| Threshold automation | Lowering only the HA target on an unused probe below its measured temperature triggered the 30-second alert. Audible speech and visible TV text were confirmed; test helpers were restored. |
| Rest reminder and snooze | Actual five-minute timers completed and invoked the notification router. Timer traces finished without errors. No claim of separate physical confirmation for each repeated message. |
| Dismiss | Synthetic Companion-action event cancelled both running reminder scripts. |
| Cook change | Changing the test probe's name cancelled its pending snooze. |
| Malformed action | Incomplete `BBQ_` event rejected by conditions, not treated as a probe number. |
| Settings | YAML configuration check passed; no new BBQ errors in the system log. Unrelated automation enablement preserved. |
| Desktop and mobile | Cook and probe views checked at 1600x1200 and 390x844. Two-point probe diagram, no five-channel placeholder. |

The threshold test is a controlled HA-level crossing, not proof that a dish
reached its target. It also does not test the station's physical buzzer.
The Companion events were sent to HA for testing; mobile-phone delivery was not
configured or physically checked.

## Earlier INT check: automated coverage

The optional package tests exercise active/disabled probes, stale/future timestamps,
missing or non-numeric temperatures, Celsius conversion, target deduplication,
rest/snooze cancellation, strict action validation, suspect batteries, continuous
stall prerequisites, native Alexa routing and nonintrusive TV behaviour.

Dashboard tests check both model layouts, model rejection, first-run discovery,
thermometer selection, language regeneration, valid button-card styles and the
model-specific diagrams. The ZIP builder uses an explicit file allowlist and reproducible
metadata; it includes no live configuration or captured diagnostics.

## Earlier INT check: not claimed

- No forced physical low-battery, disconnected-probe or fault test in this cook.
  Battery and missing-data guards were tested with fixtures.
- No observed 45-minute real cooking stall. Its conditions and timer structure
  were checked automatically.
- No end-to-end generic TTS provider or mobile push test. Native Alexa and LG
  text are the physical outputs verified here.
- No Tuya LAN test in this cooking session; it used BLE. Both local packet
  timestamps are accepted by the freshness guard.
- No simultaneous independent cooks or multisensor INT-model dashboard validation.
  Multiple configured INT/IHT devices can be selected one at a time.
- A station packet does not independently prove every probe is healthy. Values
  and availability still depend on what the integration can decode.

## Historical publication notes

The 1.2.0 ZIP was withdrawn. Cook Control 1.2.1 is an optional preview attached
to v0.2.12-rc.1; it can also be installed alongside stable v0.2.10 or v0.2.11.
Its integration runtime is unchanged from v0.2.10 apart from manifest metadata.
The INT-11I-B and INT-12-BW connection changes remain separate beta work.

HACS does not automatically install the dashboard: the package requires the
documented configuration copy and resource registration. The IHT integration
remains separate and is not bundled here.

The new 1.2.0 showcase images are isolated previews with sample readings, labelled
as such. Older real-dashboard screenshots remain historical evidence only.
No home navigation, account details, private device references or speaker IDs are
included in the new images. The current preview is not presented as a live cook.
