# Inkbird Cook Control 1.3.0

[English guide](README.md). Questa e' la versione pubblicata del pacchetto
facoltativo Cook Control, non del driver INT. Il [registro verifiche](VALIDATION.md)
contiene anche prove di versioni precedenti: non sono prove fisiche della 1.3.0.

## Dove andare

Lo [ZIP di Cook Control](https://github.com/zampix1/ha-inkbird-int14/releases/download/cook-control-v1.3.0/inkbird-cook-control-1.3.0.zip) include i nomi italiani dei preset alimentari e i nomi inglesi originali. Cambiare lingua modifica solo le etichette dei predefiniti, mai i nomi delle tue ricette.

| Destinazione | Cosa trovi |
| --- | --- |
| **Cotture (HA)** | Tutte le pietanze in corso. Da **Nuova cottura** scegli la sonda, controlla obiettivo, avvisi e scadenza, poi conferma. Una bozza non arma una sonda. Terminare una pietanza e' diverso dal chiudere l'intera cottura. |
| **Termometri fisici** (seconda scheda) | Scegli o rinomina il termometro. Trovi letture, batterie, limite fisico e soli comandi esposti dal driver. Diagnostica e comandi avanzati si aprono su richiesta. I numeri delle sonde, la punta integrata e le sonde esterne non prendono il nome della pietanza. |
| **Preset** | Seleziona o modifica ricette con un nome. Salvarne una non cambia la cottura; usarla prepara una bozza da controllare. |
| **Storico** | Cerca le sessioni concluse per data, pietanza o termometro. Apri il dettaglio per letture, eventi ed esportazione. Riutilizzare una sessione non cambia l'archivio. |
| **Impostazioni** (ingranaggio) | **Avvisi** raccoglie destinatari e valori predefiniti. **Termometri** riporta alla seconda scheda; **Preferenze** raggruppa lingua, unita' e aspetto. **Impostazioni avanzate** contiene i valori tecnici inseribili a mano. |

Gli avvisi HA e gli allarmi fisici sono distinti. Cambiare l'obiettivo della
cottura non programma il termometro o il suo cicalino. Una modifica esplicita di
calibrazione o connessione puo' invece influire sulle letture usate da HA.
Sulla station INT-14-BW ci sono quattro sonde con cuore e ambiente; sull'IHT-2PB
ci sono punta integrata e due esterne, senza una quarta sonda o un sensore ambiente.

## Avvisi e accesso

Home Assistant riceve sempre una notifica persistente. In **Impostazioni > Avvisi**
puoi scegliere una destinazione aggiuntiva, un altoparlante o gruppo per gli
annunci vocali e un televisore per i messaggi silenziosi. Per piu' Echo, dai
un nome al gruppo annunci, seleziona e salva gli altoparlanti, poi scegli il gruppo
come uscita vocale. Alexa nativa usa Alexa Media Player, non OpenAI. Se manca
una destinazione, aggiorna l'elenco altoparlanti o modifica i valori tecnici
nelle impostazioni avanzate. Il servizio esplicito ha precedenza su quello di
riserva. Non cambiano volume, ingresso o alimentazione TV. Aprire una pagina
non invia prove.

Alexa usa il nome della pietanza, per esempio "Musetto ha raggiunto 85 gradi",
non un ID tecnico. Senza nome usa il canale fisico e il nome del termometro.
Gli annunci Fahrenheit indicano l'unita'. La scelta C/F in Preferenze modifica
la visualizzazione, non le soglie memorizzate; le colonne CSV in `_c` sono in
Celsius. La freschezza per sonda IHT richiede un driver che esponga
`temperature_update_epoch`; con un driver precedente resta il timestamp del
dispositivo. La plancia non installa i driver e non allunga il limite di 120 secondi.

In **Prove degli avvisi** il pulsante del termometro invia una prova vera. Il
riepilogo distingue accettazioni, invii in corso ed errori. Apri i dettagli per
vedere l'esito di ogni uscita; le prove precedenti restano richiuse. L'accettazione
da parte del servizio non dimostra che l'Echo abbia parlato o che il messaggio
sia apparso sulla TV. La prova non avvia cotture e non arma sonde.

**Privilegi invariati.** La sottoscrizione allo stato e i comandi della plancia
Cook Control, compresi archivio e prove, richiedono un amministratore HA. Vedere
la plancia nel menu non autorizza i comandi. Non esiste un ruolo operatore
separato: non assegnare diritti amministrativi e non eliminare i controlli del
backend solo per farla usare a un altro utente. Per helper e servizi HA restano
validi i permessi esistenti.

## Build e installazione isolata

1. Da questa cartella sorgente esegui `python build_bundle.py`. Richiede Python
   3.10+ e Node.js 22+ nel PATH, senza dipendenze npm. Il file predefinito e'
   `inkbird-cook-control-1.3.0.zip`; per un altro percorso usa `--output PERCORSO`.
   Include backend Cook Control, un package YAML, moduli frontend e guide, non
   i driver INT/IHT o dati della casa.
2. Estrai prima in una directory di configurazione di prova vuota. Per una prova
   in HA usa un'istanza isolata con entita' simulate, senza credenziali reali per
   dispositivi, telefoni, Echo o TV. Non collegare un clone del backup di casa
   alla rete degli apparecchi e non copiare fixture in produzione.
3. Prima di un eventuale aggiornamento in produzione, da autorizzare a parte,
   termina le cotture o pianifica l'interruzione. Fai un backup ripristinabile,
   inclusi tutta la `.storage` privata e i segmenti, backend, package, frontend,
   YAML della plancia e URL esatto della risorsa Lovelace precedente. Non
   pubblicare il backup o gli archivi grezzi.
4. Unisci solo `custom_components/inkbird_cook_control/`,
   `packages/inkbird_bbq.yaml` e `www/inkbird-int/` dallo stesso ZIP nella
   configurazione HA, senza sostituire cartelle estranee, driver, pairing o helper.
   Se necessario aggiungi `packages: !include_dir_named packages` sotto la chiave
   `homeassistant:` esistente. Carica un solo package BBQ; lascia disattivate le
   vecchie automazioni condivise degli allarmi.
5. Controlla la configurazione e riavvia l'istanza di prova. **Sostituisci** la
   risorsa modulo JavaScript Cook Control esistente, senza duplicarla:
   `/local/inkbird-int/inkbird-int-cook-control.js?v=1.3.0-it.1`.
   Usa [dashboard.yaml](dashboard.yaml) come configurazione grezza della plancia
   con strategia `custom:inkbird-cook-control`. Ricarica browser o app Companion.
6. Da amministratore controlla i titoli delle prime due pagine, i termometri
   nella seconda scheda, Preset, Storico e l'ingranaggio. Verifica pietanze
   indipendenti, archivi precedenti, unita' e destinatari prima di collegare
   uscite reali. Estrarre lo ZIP e provare il browser su fixture non equivale
   a riavviare HA o a verificare un allarme fisico.

## Tornare indietro

Conserva intatto il backup pre-aggiornamento. Esporta prima le nuove sessioni
da tenere: il backend precedente potrebbe non comprenderle. Ripristina insieme
**backend, package, frontend, YAML della plancia e URL esatto della risorsa**
con lo storage compatibile pre-aggiornamento. Se serve un ripristino HA completo,
valuta anche le altre modifiche successive al backup. Non togliere la voce
dal package se torni a una versione che usa il backend. Non eliminare archivi,
azzerare helper, rifare il pairing o aggiungere una seconda risorsa per un
problema di cache. Controlla la configurazione, riavvia, ricarica il browser e
verifica versione precedente, storico, soglie e destinatari prima di riprendere.

Per attribuzioni e licenze vedi [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
