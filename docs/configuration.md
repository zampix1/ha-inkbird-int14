# Configuration And Everyday Use

Install **Inkbird INT** from the default HACS catalog, restart Home Assistant,
then add it from **Settings > Devices & services > Add integration**.
If it is already installed, keep the existing entry when updating.

## Manual Installation

1. Download a release from [GitHub](https://github.com/zampix1/ha-inkbird-int14/releases).
2. Copy `custom_components/inkbird_int14` into Home Assistant's `custom_components/` directory.
3. Restart Home Assistant.
4. Add **Inkbird INT** from **Settings > Devices & services > Add integration**.

## First Setup

Choose your exact [model profile](model_profiles.md). The setup form asks for
the station's BLE address, a display name and the transport mode. Optional
Tuya LAN fields include host, device ID, local key, protocol version, port
and poll interval. The connection test before saving is optional.

The BLE fallback direct-read interval is configurable from 5 to 300 seconds,
with a default of 10 seconds. It matters for profiles that keep a GATT
session open; it does not throttle valid notifications.

The profile affects the number of physical probes, mapped temperature
channels, model identity and which connections and controls are available.
For example, the INT-14S-BW's four probes expose 20 temperature channels.
Selecting INT-14-BW for that station can produce incorrect readings.

## Options And Reconfigure

Options includes the BLE fallback interval, transport, LAN fields and
optional experimental cloud history settings. Reconfigure also lets you
review the existing entry's base settings. Save through these dialogs
rather than editing Home Assistant's storage files.

Version 0.2.7 fixed an Options initialization error on current Home Assistant
versions and competing reloads after configuration changes. After updating
from an older version, restart Home Assistant once to load the corrected
Python code. There is no need to remove the entry or pair the station again.

Valid device and entity identities are retained. Since 0.2.6, setup also
removes known stale entities that belong to an incompatible earlier model
profile; it does not rename valid entities.

## Transport Modes

| Mode | Behaviour |
| --- | --- |
| Auto | Prefers Tuya LAN when it is completely configured and supported by the selected model. Avoids a continuous BLE session when LAN is working. |
| BLE only | Uses a Home Assistant Bluetooth adapter or ESPHome Bluetooth Proxy. Snapshot, connected-update and write availability are model-specific. |
| Wi-Fi LAN only | Uses local Tuya LAN through TinyTuya. Requires host, device ID and local key from your own station. |
| Wi-Fi cloud only | Uses optional experimental DP109 cloud history on supported profiles. It is read-only history, not complete live cloud support. |

On INT-14-BW, BLE-only snapshots and validated local operations can also be
used while the station remains connected to Wi-Fi. Actual BLE availability
depends on firmware, reachability and other connected clients. Do not
disconnect Wi-Fi or reset the station just to try this mode.

INT-12E-BW instead keeps a read-only GATT loop, processes notifications
immediately and uses direct reads as a fallback. The station may end the
session after about 30 seconds; the integration reconnects automatically.

Prerelease `v0.2.11-beta.3` also enables this continuous read-only policy for INT-11I-B
after the [issue #9](https://github.com/zampix1/ha-inkbird-int14/issues/9) hardware report.
It removes the client-imposed 20-second limit and uses a five-second normal retry
pause. It cannot prevent the station's own roughly 31-second disconnects. Detection,
connection attempts and a ten-second minimum backoff after a failed cycle can make
the actual gap longer. See the [short reconnect test](int11i_b_beta_test.md).
This change is not in stable v0.2.10 or v0.2.11-beta.2.

INT-12-BW uses a continuous session in `v0.2.11-beta.2`, with notifications
and fallback reads of temperatures, basic state and batteries. Its beta.1
readings have been confirmed on hardware, but reconnect/wake-up recovery
still needs validation. Use the [INT-12-BW beta test guide](int12_bw_beta_test.md)
before trying it; Wi-Fi and settings writes are not validated by this test.

See [local Wi-Fi setup](lan_setup.md), [Bluetooth proxies](bluetooth_proxy.md)
and [cloud history](cloud_history_experimental.md) for their requirements.

## Entities

Main entities include mapped probe temperatures, station temperature where
supported, transport status, local LAN status and selected battery fields.
Settings and target entities depend on the exact profile and transport.
Noisy or fragile diagnostic fields are hidden or disabled by default.

Diagnostic layout entities distinguish physical probes, expected
temperature channels and live mapped channels. Cataloged profiles can
describe the expected layout but create no fake live temperature entities.

Battery values are station reports. Repeated 100% values can be marked by
the battery quality and suspect diagnostics; they are not proof that a
probe is fully charged or docked. Unmapped charging/state fields remain
unavailable rather than being guessed.

## INT-14-BW targets and settings

### Station target vs. last valid target

**Probe N Target High Temperature** and **Probe N Target High Command**
only show an active high bound from a valid station report in this run.
They never use saved values. A target is a setting, not a continuous
measurement: check `target_observed_at` (UTC) and `target_source` for the
last local report. `target_status` distinguishes `not_read`, `station`,
`invalid` and `unconfirmed` (a command is not a readback). A valid
low-only setting does not have a high bound.

**Probe N Last Valid High Target** is a separate, read-only diagnostic
sensor. Enable **Probe N Last Valid Low Target** for the lower bound.
Home Assistant converts their units normally. Both bounds always refer
to the same report. See `last_valid_at` (UTC), `last_valid_source`,
`last_valid_mode`, `last_valid_c` and `last_valid_f` in the attributes.
These values are also available on the corresponding live target
entities when the latest response cannot be decoded.

- `ble_ff02` and `lan_dp122` through `lan_dp125` record local receipt time.
  A timestamped cloud target, if supplied, is history only, uses the
  original record date and cannot displace a newer observation. The
  optional history poll still requests temperatures (DP109) only.
- An invalid response does not erase the last good record or advance its
  timestamp. For example, after a 90 °C report and then an invalid reply,
  the high target and number are unknown; only the diagnostic retains
  90 °C. With no valid record, the diagnostic is unknown too.
- History starts empty. Home Assistant stores one report per probe and
  configuration entry, checks the station address, and removes the store
  on entry deletion. Restoring it does not send anything to the station,
  skip the startup settings query, arm alarms or set Cook Control targets.

### Catching settings changed in the app

When Bluetooth polling is active, **Request BLE snapshot on connect**
determines how the integration reads settings:

- **On (default):** the existing full snapshot runs on each connection.
- **Off:** the driver reads settings at startup and again in the first
  confirmed polling session at least two minutes after the previous
  attempt. It reads the unit, all four targets, display light, sound,
  advance alerts and timers. This periodic check does not open an extra
  connection, set the clock or write settings.

The two paths do not run together. This option does not affect LAN polling.

Only live FF02 notifications count as replies, not a cached value on
the command characteristic. Missing replies get up to two retries at
startup and one per subsequent round in the periodic mode. An unsupported
target mode counts as a reply but not as a valid target.

For example, if the app changes a target from 40 °C to 90 °C while HA
is disconnected, the last local report can still show 40 °C until the
next successful check. Two minutes is a minimum between refresh rounds,
not a guaranteed delivery time. After a long outage there is one refresh,
not a backlog. A missing reply does not refresh the observation time.

In downloaded diagnostics, compare `int14_startup_settings` with
`int14_settings_refresh` (available from the first periodic round).
Check `missing_replies`, `unrecognized_target_modes` and the per-probe
observation time before relying on a previously reported value.

## Local Controls And Services

The INT-14-BW **Probe Target High Command** controls use Home Assistant's
temperature unit by default. Choose Celsius or Fahrenheit in each entity's
settings to override it. This does not change the station's display
unit or adjust any existing target.

For these entities, `number.set_value` takes the entity's current unit. If an
automation previously sent Fahrenheit, update its value for Celsius or set the
entity to Fahrenheit explicitly. The direct `inkbird_int14.set_target` action
still takes its protocol values in tenths of a degree Fahrenheit.

INT-14-BW has validated local operations for unit, display light, target
temperature, pre-alarm, timer/reset and calibration. Supported writes use
Tuya LAN when configured and can fall back to BLE when the selected
profile and transport permit it.

INT-14S-BW, INT-12E-BW and INT-11I-B are read-only in normal operation.
INT-14S has separate opt-in diagnostic unit/target tests; these are disabled
by default and must not be confused with general write support. Read the
[BLE diagnostics](ble_diagnostics.md) and [LAN diagnostics](lan_diagnostics.md)
before enabling those tests.

Public services are named local operations, listed in
[`services.yaml`](../custom_components/inkbird_int14/services.yaml).
They do not expose arbitrary BLE payloads or external cloud DP injection.
Cloud writes are not supported.

## Dashboards

The integration supplies entities, not a dashboard installed automatically.
Use standard Home Assistant cards or adapt the optional
[INT-12E-BW community example](int12e_dashboard.md). Its entity placeholders
must be replaced with the entities in your own installation.

## Sharing A Useful Report

Start with [Discussions](https://github.com/zampix1/ha-inkbird-int14/discussions)
for setup questions or early model validation, and
[Issues](https://github.com/zampix1/ha-inkbird-int14/issues) for reproducible bugs.

Include the selected profile, HA/integration versions, transport and which
readings or actions failed. For multisensor probes, include physical probe
count, app channel count and a controlled tip/body/ambient mapping if possible.

Inspect diagnostics, screenshots and logs before posting. Replace private
addresses, entity identifiers and credentials with placeholders. Never
upload local keys, tokens or a Tuya `devices.json` file.
