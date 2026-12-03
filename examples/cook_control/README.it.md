# Inkbird Cook Control 1.4.0

[Scarica lo ZIP di Cook Control 1.4.0](https://github.com/zampix1/ha-inkbird-int14/releases/download/cook-control-v1.4.0/inkbird-cook-control-1.4.0.zip) · [English guide](README.md) · [Registro delle verifiche](VALIDATION.md)

Cook Control aggiunge a Home Assistant una plancia e un backend facoltativi per
i termometri Inkbird supportati. Prima verifica che il termometro
abbia già entità funzionanti tramite l'[integrazione INT](https://github.com/zampix1/ha-inkbird-int14)
o l'[integrazione IHT](https://github.com/zampix1/ha-inkbird-iht2pb-local).
Installare il driver con HACS non installa questo pacchetto.

## Dove andare

| Destinazione | Cosa trovi |
| --- | --- |
| **Cotture (HA)** | Tutte le pietanze in corso. Da **Nuova cottura** scegli la sonda, controlla obiettivo, avvisi e scadenza, poi conferma. Una bozza non arma una sonda. Terminare una pietanza è diverso dal chiudere l'intera cottura. |
| **Termometri fisici** (seconda scheda) | Seleziona il termometro per vedere insieme letture e controlli nativi. Per ogni sonda le impostazioni fisiche disponibili sono accanto alle letture; il preavviso INT-14-BW ha un solo selettore, senza il doppione numerico. La punta integrata e le sonde esterne IHT mantengono il proprio nome. |
| **Preset** | Sia la libreria sia **Nuova cottura** distinguono **I miei preset**, **Preset delle pietanze** e **Affumicatura e camera di cottura**. Salvare un preset non cambia la cottura; usarlo prepara una bozza da controllare. |
| **Storico** | Cerca le sessioni concluse per data, pietanza o termometro. Apri il dettaglio per letture, eventi ed esportazione. Riutilizzare una sessione non cambia l'archivio. |
| **Impostazioni** (ingranaggio) | **Avvisi** raccoglie destinatari e valori predefiniti. **Termometri** riporta alla seconda scheda; **Preferenze** raggruppa lingua, unità e aspetto. **Impostazioni avanzate** contiene i valori tecnici inseribili a mano. |

Gli avvisi HA e gli allarmi fisici sono distinti. Cambiare l'obiettivo della
cottura non programma il termometro o il suo cicalino. Una modifica esplicita di
calibrazione o connessione può invece influire sulle letture usate da HA.

## Pietanza e camera sulla stessa sonda

Cook Control raggruppa le letture per **sonda fisica**. La tabella mostra quali
sensori cerca per ciascun modello: compaiono solo quelli esposti dal driver
installato e identificati senza ambiguità. Riconoscere il modello non abilita
nuovi comandi hardware.

| Tipo di sonda | Come leggere i valori |
| --- | --- |
| INT-14-BW, INT-14-BW_WH, ING14, INT-14P-BW | Quattro sonde fisiche, ciascuna con una lettura interna della pietanza e una ambiente, cioè dell'aria vicino alla sonda. |
| INT-12I-BW | Due sonde, ciascuna con una lettura nel cibo e una ambiente. |
| INT-12-BW | La sonda 1 misura cibo e ambiente; la sonda 2 misura solo il cibo. |
| INT-14S-BW / INT-12E-BW | Rispettivamente quattro e due sonde fisiche. Su ciascuna, **Food 1**–**Food 4** sono punti lungo la stessa sonda, non quattro pietanze. **Ambiente** è una quinta lettura, distinta. |
| INT-11I-B | Un solo punto nel cibo; nessun sensore camera sulla stessa sonda. |
| IHT-2PB | La punta integrata, **Esterna 1** ed **Esterna 2** misurano una temperatura ciascuna. Le due esterne sono sonde cablate distinte, non due punti di misura della punta integrata. Nessuna delle tre fornisce anche la temperatura della camera. |

Su una sonda multipunto scegli quale punto usare per l'obiettivo della pietanza.
Gli altri punti non vengono mediati né usati al suo posto se la lettura non è
recente. Se la stessa sonda misura anche l'aria, puoi mantenere l'**obiettivo
della pietanza** e sorvegliare un **intervallo per la camera** senza impegnare
una seconda sonda. Per esempio, con un obiettivo al cuore di **54 °C**, impostare
la camera a **120 °C con tolleranza ±5 °C** equivale a indicare **115 °C come
minimo** e **125 °C come massimo**. Indica esplicitamente la tolleranza come
differenza di temperatura positiva. Modificare l'intervallo della camera
non modifica l'obiettivo al cuore.

È **monitoraggio, non termoregolazione**: HA può segnalare che la camera è fuori
intervallo, ma non comanda resistenze o ventole e non imposta il termostato.
Se manca il sensore ambiente, né un punto di misura nel cibo né la lettura di
un'altra sonda possono sostituirlo nel monitoraggio sulla stessa sonda.

## Prima notifica e obiettivo finale

| Impostazione | Che cosa cambia |
| --- | --- |
| Prima notifica HA | Per una pietanza con avviso al cuore attivo, digita la **temperatura alla quale vuoi ricevere la notifica** oppure impostala con il cursore. Entrambi usano temperature assolute con passi di **0,1 °C o 0,1 °F**, secondo l'unità visualizzata. Puoi scegliere **Disattivato**: si spegne solo il preavviso, non l'avviso all'obiettivo finale. |
| Preavviso del termometro | Su una sonda INT-14-BW compatibile restano disponibili **Disattivato** e **10, 20, 30 o 40 °C** sotto l'obiettivo fisico (**18, 36, 54 o 72 °F**). Aprire la scheda o cambiare un valore HA non programma il dispositivo. |

Il preset predefinito della bistecca a cottura media propone **54 °C come obiettivo** e **49 °C
per la prima notifica**. Per riceverla a **48 °C**, inserisci **48**, non 6:
HA memorizza internamente la differenza di 6 °C. L'anticipo ammesso è
0–40 °C (0–72 °F) rispetto all'obiettivo HA: **non** è la scala assoluta del
cursore. I preset personali, anche se duplicati da quello della bistecca, non
ricevono i nuovi valori predefiniti. Cambiare lingua traduce le etichette dei
predefiniti, non i nomi delle ricette personali.

La sincronizzazione con il termometro è esplicita e richiede un anticipo che
corrisponda **esattamente** a una scelta fisica. Per esempio, né 5 °C né 6 °C
sono supportati dal termometro: HA può usarli senza arrotondare al valore
fisico più vicino e senza inviare un comando.
Anche scegliendo esplicitamente lo stesso anticipo, i due obiettivi restano
distinti. Con obiettivo HA di 80 °C, obiettivo fisico di 90 °C e anticipo di
10 °C per entrambi, le soglie sono 70 °C in HA e 80 °C sul termometro. Se il
comando fisico non viene confermato, verifica il dispositivo separatamente:
il salvataggio in HA non prova che il termometro sia stato aggiornato.

**Se la sonda è offline:** con HA in funzione puoi consultare i preset, aprire
lo storico e preparare una bozza. Per avviare una nuova pietanza serve una
lettura recente dal sensore scelto: un dato vecchio non equivale a un nuovo
superamento della soglia. Se la station non riporta il preavviso di tutte le
sonde, Cook Control non inventa i valori mancanti e non invia la modifica fisica.

La prova nell'interfaccia HA reale è stata eseguita sulla precedente `ui.5`:
la bozza è stata annullata prima di avviare una cottura. Il [registro delle
verifiche](VALIDATION.md) distingue i test offline della 1.4.0 da questa prova,
che non attesta un'installazione della 1.4.0 o il funzionamento del cicalino.

## Avvisi e accesso

Home Assistant riceve sempre una notifica persistente. In **Impostazioni > Avvisi**
puoi scegliere una destinazione aggiuntiva, un altoparlante o gruppo per gli
annunci vocali e un televisore per i messaggi silenziosi. Per più Echo, dai
un nome al gruppo annunci, seleziona e salva gli altoparlanti, poi scegli il gruppo
come uscita vocale. Alexa nativa usa Alexa Media Player, non OpenAI. Se manca
una destinazione, aggiorna l'elenco altoparlanti o modifica i valori tecnici
nelle impostazioni avanzate. Il servizio esplicito ha precedenza su quello di
riserva. Non cambiano volume, ingresso o alimentazione TV. Aprire una pagina
non invia prove.

Alexa usa il nome della pietanza e la temperatura raggiunta,
non un ID tecnico. Senza nome usa il canale fisico e il nome del termometro.
Gli annunci Fahrenheit indicano l'unità. La scelta C/F in Preferenze modifica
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

## Installazione e aggiornamento

1. Scarica **lo ZIP del pacchetto**, non l'archivio del codice sorgente, dalla
   [release Cook Control 1.4.0](https://github.com/zampix1/ha-inkbird-int14/releases/tag/cook-control-v1.4.0).
   Estrailo fuori dalla cartella di configurazione di HA. Contiene backend Cook,
   package YAML, moduli web e definizione della plancia, non i driver.
2. **Stai aggiornando?** Termina le cotture attive o pianifica l'interruzione.
   Fai un backup ripristinabile di HA che includa lo storage di Cook Control e
   tutti i segmenti dello storico. Conserva il pacchetto precedente, la
   configurazione della plancia e l'URL esatto della risorsa. Non eliminare
   gli helper e non riassociare i termometri.
3. Copia `custom_components/inkbird_cook_control/`, `packages/inkbird_bbq.yaml`
   e `www/inkbird-int/` dallo ZIP nelle posizioni corrispondenti della
   configurazione HA. Per un aggiornamento sostituisci i file Cook con quelli
   dello **stesso ZIP**, senza toccare file estranei. Se necessario, abilita
   i package nella sezione `homeassistant:` esistente (per una cartella
   `packages`, usa `packages: !include_dir_named packages`). Carica il package
   BBQ una sola volta; non riattivare le vecchie automazioni condivise degli allarmi.
4. Controlla la configurazione e riavvia **Home Assistant** per caricare backend
   e package. Ricaricare il browser non carica le modifiche Python. Nelle risorse
   della plancia aggiungi un solo **modulo JavaScript** con questo URL. Se stai
   aggiornando, modifica la risorsa Cook Control esistente, senza duplicarla:
   `/local/inkbird-int/inkbird-int-cook-control.js?v=1.4.0`.
5. Usa il file [dashboard.yaml](dashboard.yaml) come configurazione grezza di
   una **plancia dedicata a Cook Control** (nello ZIP: `cook-control/dashboard.yaml`).
   La strategia è `custom:inkbird-cook-control`. Ricarica il browser o l'app Companion.
6. Apri la plancia come amministratore. Verifica sonde, preset salvati, storico,
   unità e destinatari. Per controllare il preavviso senza avviare una cottura,
   apri **Nuova cottura**, modifica la prima notifica nella bozza e annulla.
   Non serve inviare una notifica di prova o cambiare un'impostazione fisica.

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
