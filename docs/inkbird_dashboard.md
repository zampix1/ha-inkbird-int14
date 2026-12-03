# Standalone Inkbird dashboard

[Example YAML](examples/inkbird_thermometers_dashboard.yaml) · [Istruzioni in italiano](#istruzioni-in-italiano)

This optional Home Assistant dashboard shows thermometer readings, batteries,
recent temperature graphs and connection diagnostics. The example uses an
INT-14-BW station and one IHT-2PB handheld. It uses only native cards and reads
existing entities. It does not install drivers, require Cook Control, change
alarm settings, or add helpers, automations or custom frontend resources.
Install the matching [INT driver](../README.md) or
[IHT-2PB driver](https://github.com/zampix1/ha-inkbird-iht2pb-local) first.

## Adapt it to your devices

1. In Home Assistant, open **Settings → Devices & services → Devices** and
   select your thermometer. Open each relevant entity and copy its **Entity
   ID**, including the initial `sensor.` or `binary_sensor.`. Use the actual ID,
   not the display name or a guessed prefix. You can also check it in
   **Developer tools → States**.
2. Replace every `sensor.example_int14_…`, `sensor.example_iht2pb_…` and
   corresponding `binary_sensor.example_…` ID in the YAML. Replace all
   occurrences, including in the graphs and in Diagnostics. The names shown on
   the cards can be changed independently.

| What the example shows | Which entity to select |
| --- | --- |
| INT-14-BW: Probe 1–4, food | That physical probe's internal temperature (tip). |
| INT-14-BW: Probe 1–4, chamber | The same probe's ambient temperature (exposed head), not its food temperature. |
| INT-14-BW: base temperature and battery | Station values. Base temperature is not the oven temperature. |
| IHT-2PB: built-in tip, wired 1 and wired 2 | Three separate readings. For oven air, use a suitable wired probe, not the fold-out tip. |
| Connection, freshness and battery | Only entities the matching driver exposes on your device. On the IHT-2PB, the example shows raw battery level and reading quality in Diagnostics, not an estimated percentage. |

With just one model, remove the other model's view and its sections in
**Overview** and **Diagnostics**. For a second unit, duplicate its device view,
assign a different `path`, and map the copy to that unit's entity IDs.
For another INT model, keep only the probes and sensors it actually exposes;
do not invent an ambient entity for a food-only probe. The
[INT-12E-BW example](int12e_dashboard.md) shows a multi-point layout.

Diagnostics and batteries vary by model and integration version. Remove a row
from the YAML if it does not apply, or enable an applicable disabled diagnostic
entity in Home Assistant if you want to use it. A disconnected probe may be
`unavailable`. The graphs read Home Assistant's recorded history; they stay
empty until Recorder has samples for the selected entities. No unit conversion
is hard-coded.

## Add a separate dashboard

In **Settings → Dashboards**, add a new empty dashboard. Open it, choose
**Edit dashboard → Raw configuration editor**, paste the adapted YAML and save.
Use a new dashboard, not the raw editor for your existing dashboard.
Alternatively, register a separate file as a
[YAML-mode dashboard](https://www.home-assistant.io/dashboards/dashboards/#using-yaml-for-the-dashboard).
The UI method only changes the new dashboard and does not require restarting
Home Assistant.

## Istruzioni in italiano

Questa plancia è **separata da Cook Control**: visualizza letture, batterie,
grafici e diagnostica; non crea cotture né invia comandi. Installa prima il
driver del tuo termometro. In **Impostazioni → Dispositivi e servizi**, apri il
dispositivo e prendi gli ID reali delle sue entità. Sostituisci nel
[file YAML](examples/inkbird_thermometers_dashboard.yaml) tutti i segnaposto
`example_int14_…` e `example_iht2pb_…`, anche dove ricompaiono nei grafici.

Sulla Station associa la temperatura interna alla punta e quella ambiente
alla testa della **stessa sonda**. La temperatura della base non è quella del
forno. Sul portatile associa separatamente la punta integrata e le due sonde
cablate. Elimina dal quadro, dalla diagnostica e dalle viste i dispositivi che
non hai, e le righe delle entità assenti. Per un secondo termometro, duplica
la sua vista con un `path` diverso e usa gli ID del secondo dispositivo.
In **Diagnostica**, il livello batteria grezzo dell'IHT-2PB non è una percentuale:
elimina la riga se la tua integrazione non lo espone.

In **Impostazioni → Plance** aggiungi una plancia vuota e incolla lo YAML
adattato nel suo **editor di configurazione grezza**. Non devi sostituire
la plancia principale o quella di Cook Control.
