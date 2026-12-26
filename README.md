# Inkbird INT

Food thermometers in Home Assistant. Follow your probe temperatures, keep a history of the cook and use the local controls supported by your model.

[![Available in HACS](https://img.shields.io/badge/HACS-default_catalog-41BDF5?logo=homeassistant&logoColor=white)](https://github.com/hacs/default/pull/9786)
[![Latest release](https://img.shields.io/github/v/release/zampix1/ha-inkbird-int14?label=release&color=18794e)](https://github.com/zampix1/ha-inkbird-int14/releases/latest)
[![License: MIT](https://img.shields.io/github/license/zampix1/ha-inkbird-int14)](https://github.com/zampix1/ha-inkbird-int14/blob/main/LICENSE)

[![Open Inkbird INT in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=zampix1&repository=ha-inkbird-int14&category=integration)

[Install](#install-the-integration) &nbsp; / &nbsp; [Cook Control](#cook-control) &nbsp; / &nbsp; [Models](#find-your-model) &nbsp; / &nbsp; [Help](#help-and-community) &nbsp; / &nbsp; [Support](#support-the-project)

<a name="see-it-in-home-assistant"></a>
<a name="inkbird-int-cook-control"></a>

## Cook Control

Use your **INT-14-BW and IHT-2PB thermometers together**. Each keeps its own food names, targets and alerts. Switching thermometer changes only the view: the other cooks keep running.

<p>
  <a href="https://raw.githubusercontent.com/zampix1/ha-inkbird-int14/main/docs/images/cook-control-multi-int.png"><img src="https://raw.githubusercontent.com/zampix1/ha-inkbird-int14/main/docs/images/cook-control-multi-int.png" alt="Cook Control 1.2: independent station and handheld cooks, with food names and per-probe alerts" width="900"></a>
</p>

*Cook Control 1.2 preview with sample readings. Tap to enlarge, or see the [IHT-2PB mobile view](https://raw.githubusercontent.com/zampix1/ha-inkbird-int14/main/docs/images/cook-control-multi-iht.png).*

**One station probe can watch both the food and the oven.** On the INT-14-BW, set the food target for the tip and an optional oven range for the exposed head. The cooking grid shows both readings and whether the oven is inside its range. On the [IHT-2PB](https://github.com/zampix1/ha-inkbird-iht2pb-local), use an external wired probe to measure oven air, not the fold-out tip. Each IHT probe gives one reading, not a food/oven pair.

Choose **Food** or **Oven/BBQ only**. On INT-14S-BW and INT-12E-BW, one food target can notify on the first point to reach it or on the average of all four. The notification reports the coldest and hottest food points; the oven reading is separate. [Which option to use](https://github.com/zampix1/ha-inkbird-cook-control/blob/main/README.md#which-reading-do-i-use).

**Keep the cook, not just the current temperature.** Start a named session, then revisit its graph, target changes and alerts in History. Download readings as CSV or the full session as JSON. Archives stay in HA, independently of Recorder cleanup.

**[Download Cook Control 1.5.0](https://github.com/zampix1/ha-inkbird-cook-control/releases/download/v1.5.0/inkbird-cook-control-1.5.0.zip)** · [Install guide](https://github.com/zampix1/ha-inkbird-cook-control/blob/main/README.md) · [Guida italiana](https://github.com/zampix1/ha-inkbird-cook-control/blob/main/README.it.md). Choose when HA should give you a heads-up: for a 54 °C steak, enter 48 °C to be notified six degrees before the target. This does not change the thermometer's own alarm.

Start with working thermometer entities. The ZIP contains the optional Cook Control backend, YAML package and dashboard files; the cards do not need button-card, card-mod or mini-graph-card. **HACS installs the thermometer integration, not this separate bundle.** Keep your working driver and install just the Cook Control ZIP. The backend currently requires an administrator HA account.

**Echo speaks; the TV shows silent text.** Use one Echo or an explicit announcement group, leaving bedrooms out. Native Alexa announcements use Alexa Media Player, not OpenAI. Each output now has its own queue and result: a slow TV or Echo cannot hold up the other cooks. A failed output can be retried without repeating messages already accepted.

**Separate cooks from hardware.** Use Cooks (HA) for dishes, targets and HA alerts. The second tab stays dedicated to Physical thermometers, with stable probe names and the controls exposed by the driver. Presets, History and the settings gear are separate destinations.

The [validation log](https://github.com/zampix1/ha-inkbird-cook-control/blob/main/VALIDATION.md) distinguishes dashboard and backend tests from physical alarm and speaker checks.

## Find Your Model

Select the model printed on your device, not the closest-looking station. These are the models with real-device reports:

<table>
  <tr>
    <td align="center"><img src="https://raw.githubusercontent.com/zampix1/ha-inkbird-int14/main/docs/images/int14-product.jpg" alt="Inkbird INT-14-BW station and four probes" width="150"><br><strong>INT-14-BW</strong><br>4 probes &middot; 8 temperatures<br>Local BLE and Tuya LAN.<br>Tested baseline, including local controls.</td>
    <td align="center"><img src="https://raw.githubusercontent.com/zampix1/ha-inkbird-int14/main/docs/images/int14s-product.jpg" alt="Blue INT-14S-BW station and four probes" width="150"><br><strong>INT-14S-BW</strong><br>4 probes &middot; 20 temperatures<br>Community-validated BLE; experimental Tuya LAN.<br>Normal operation is read-only.</td>
  </tr>
  <tr>
    <td align="center"><img src="https://raw.githubusercontent.com/zampix1/ha-inkbird-int14/main/docs/images/int12e-product.jpg" alt="INT-12E-BW station with black and white probes" width="150"><br><strong>INT-12E-BW</strong><br>2 probes &middot; 10 temperatures<br>Community-validated BLE, including ESPHome proxies.<br>Read-only temperatures and batteries.</td>
    <td align="center"><img src="https://raw.githubusercontent.com/zampix1/ha-inkbird-int14/main/docs/images/int11i-product.jpg" alt="White INT-11I-B base with one probe" width="150"><br><strong>INT-11I-B</strong><br>1 mapped probe temperature<br>Experimental, community-tested GATT reads.<br>Read-only temperature and base/probe batteries.</td>
  </tr>
</table>

Station temperature is additional where supported. Other profiles are **cataloged only** unless the [full model guide](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/model_profiles.md) says otherwise: listing a model does not enable live readings or writes. INT-14S has separate, disabled-by-default diagnostic write tests, not normal settings controls.

## Install The Integration

Inkbird INT is in the **default HACS catalog**. No custom repository is needed.

1. Search for **Inkbird INT** in HACS and download it. On Home Assistant 2026.11 or newer, open **Settings > Marketplace** instead: HACS is built in there, with the same catalog.
2. Restart Home Assistant when no cook depends on it.
3. Go to **Settings > Devices & services > Add integration**, choose **Inkbird INT** and select your exact model.

**If HACS shows a `cook-control-*` version for Inkbird INT**, download driver **v0.2.13** or a later stable driver and restart Home Assistant. This restores °C/°F target controls. Do not remove your devices or reinstall Cook Control.

Already installed? Update through HACS; keep your existing entry and pairing. Cook Control is a separate optional setup, not a replacement for the integration. Without HACS, use the [manual installation guide](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/configuration.md#manual-installation).

**Bluetooth is the easiest place to start.** Use HA's local adapter or an optional ESPHome Bluetooth Proxy near the station. Close the Inkbird app if it is competing for the connection. [Bluetooth setup](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/bluetooth_proxy.md).

**Local Wi-Fi needs your station's credentials.** Supply its host/IP, device ID, local key, protocol version (usually 3.5 on the tested INT-14-BW) and polling interval. The integration does not retrieve keys for you, and Wi-Fi working in the app does not prove that a model's local protocol is supported. [Where to find the LAN details](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/lan_setup.md).

Optional cloud history is off by default, experimental and read-only. It covers DP109 history on supported profiles, **not live cloud control or writes**. [Cloud history limits](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/cloud_history_experimental.md).

## A Few Practical Limits

- **Changed a target in the app while Home Assistant was disconnected?**
  On INT-14-BW, Bluetooth polling now checks the station again even with
  full snapshots disabled. If the current target is unknown, look for
  **Probe N Last Valid High Target** under diagnostics. Its timestamp and
  source tell you when it was seen. A saved target never arms an alarm.
  [How the refresh works](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/configuration.md#int-14-bw-targets-and-settings).
- **An adapter does not have to be an ESP32.** The USB/local Bluetooth adapter works too, provided it can reach the station.
- **Battery percentages are not independent measurements.** A station can report 100% for a long time; quality diagnostics flag suspicious plateaus.
- **Updates can arrive between polls.** INT-12E notifications are immediate; its configurable direct-read interval is a fallback. The station may close BLE sessions after about 30 seconds, and the integration reconnects.

For transport selection, available controls and diagnostics, see the [configuration guide](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/configuration.md). INT-14-BW retains its validated local unit, display, target, pre-alarm, timer and calibration operations; availability depends on transport and device data.

## Help And Community

[User guides](https://github.com/zampix1/ha-inkbird-int14/wiki) &nbsp; / &nbsp; [Ask a question](https://github.com/zampix1/ha-inkbird-int14/discussions) &nbsp; / &nbsp; [Report a bug](https://github.com/zampix1/ha-inkbird-int14/issues/new?template=bug_report.yml)

Want a simple thermometer dashboard without Cook Control? The [standalone Inkbird YAML example](docs/inkbird_dashboard.md) uses native Home Assistant cards for temperatures, batteries and diagnostics, with instructions for mapping them to your entities.

Using an **INT-12E-BW**? [@Nexus1212's multisensor dashboard](https://github.com/zampix1/ha-inkbird-int14/blob/main/docs/int12e_dashboard.md) has a guide, screenshots and example YAML for its ten channels. You can also use the integration's entities in your own cards and automations.

Real-device reports help other owners. Include your exact model, connection, physical probe count and which readings worked. The [validation template](https://github.com/zampix1/ha-inkbird-int14/discussions/new?category=q-a) asks for channel-mapping tests where needed. Remove addresses, IDs, keys, tokens, Wi-Fi names and identifying entity IDs before posting diagnostics; never upload a Tuya `devices.json`. [Private security reports](https://github.com/zampix1/ha-inkbird-int14/blob/main/SECURITY.md).

## Support The Project

If this is useful in your home, you can help with a real-device report, a fix, a GitHub star or a coffee.

[![Buy me a coffee](https://img.shields.io/badge/Buy_me_a_coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/zampix1)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub_Sponsors-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/zampix1)

---

An independent community project, not affiliated with or endorsed by Inkbird. The repository remains `ha-inkbird-int14` and the integration domain remains `inkbird_int14`.

Device communication and protocol handling are maintained here. Cook Control's visual base is adapted from Remco's MIT-licensed dashboard, with its design credits preserved. [Dashboard sources](https://github.com/zampix1/ha-inkbird-cook-control/blob/main/THIRD_PARTY_NOTICES.md) &middot; [BLE authentication and product photo credits](https://github.com/zampix1/ha-inkbird-int14/blob/main/THIRD_PARTY_NOTICES.md).
