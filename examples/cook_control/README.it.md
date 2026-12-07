# Inkbird Cook Control

[ZIP Cook Control 1.4.1](https://github.com/zampix1/ha-inkbird-int14/releases/download/cook-control-v1.4.1/inkbird-cook-control-1.4.1.zip) · [English guide](README.md) · [Registro delle verifiche](VALIDATION.md)

Le istruzioni di installazione riguardano **Cook Control 1.4.1**. Lo ZIP contiene la dashboard e il backend Cook Control, non i driver INT o IHT.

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

## Cotture multisonda (versione di sviluppo)

**Cottura multisonda** raggruppa da due a otto sonde, anche su termometri diversi.
Assegna ogni sonda carne a una pietanza e, se serve, scegli una camera condivisa.
Ogni pietanza ha preavviso, obiettivo e chiusura propri. L'avviso unico usa la
lettura più bassa, solo se tutte le sonde assegnate sono aggiornate. Se una sonda
manca o è sfilata, lo stato resta **Letture da verificare**, non a obiettivo.
Le curve restano distinte. Terminare una pietanza lascia in registrazione le altre
e la camera, anche quando usano lo stesso termometro.

**Avvisa anche per le singole sonde** mantiene il preavviso e l'obiettivo dei
singoli punti, senza confonderli con l'esito della pietanza. L'opzione è attiva
per impostazione predefinita nelle nuove cotture multisonda ed è disattivabile
per pietanza. Con un obiettivo di 75 °C e due letture di 75 e 74 °C può scattare
l'avviso della prima sonda, ma non quello della pietanza. Se avviso singolo e
collettivo coincidono, parte solo quello collettivo. Con una sola sonda non si
duplicano gli avvisi; **Nuova cottura** mantiene gli avvisi ordinari della sonda.

**Cambia fase** aggiorna insieme le soglie carne e camera senza azzerare il tempo.
Puoi indicare cosa controllare al preavviso e all'obiettivo. **Promemoria** e
**Termina tra…** sono timer singoli e annullabili. L'obiettivo al cuore non chiude
la cottura. Se la camera armata resta non aggiornata per 90 secondi dopo essere
diventata non recente, Cook Control invia un avviso separato; il ritorno di una
lettura aggiornata lo riarma.

Usa **Sfilata** quando togli una sonda dal cibo e **Reinserita** quando la rimetti.
I dati grezzi restano salvati, ma quel tratto non entra nel grafico del cuore
e gli avvisi della sonda riprendono solo con una lettura nuova. Un salto di
temperatura da solo non viene classificato come guasto.

Lo storico mostra una sola cottura, con le fasi e tutte le curve. Il dettaglio
e l'esportazione per termometro restano accessibili; gli archivi precedenti non
vengono uniti o riscritti. Servono dashboard e backend di sviluppo corrispondenti:
il pacchetto 1.4.1 pubblicato sopra non comprende queste funzioni.

## Quale lettura usare?

**Se hai installato lo ZIP 1.4.0**, la scheda per il solo forno chiede la **Sorgente lettura**. **Sensore ambiente** è la testa esposta della sonda wireless selezionata. **Sonda dedicata** usa invece la lettura principale della sonda che hai già scelto: non seleziona una seconda sonda. Usa questa opzione con una **sonda esterna cablata** dell’IHT-2PB posizionata nel forno. Non usare la punta di una sonda wireless per misurare l’aria.

**Nella 1.4.1**, apri **Nuova cottura** o modifica una pietanza. Scegli la sonda assegnata; se può svolgere entrambi i ruoli, la domanda è **Cosa vuoi monitorare?**

| Cosa ti interessa | Cosa scegliere |
| --- | --- |
| La pietanza, eventualmente con un avviso per il forno | **Pietanza**. Imposta l’obiettivo al cuore. Se la sonda ha anche il sensore in testa, puoi attivare il monitoraggio dell’intervallo forno/BBQ e indicare i limiti. Non serve una seconda sonda. |
| Solo il forno o il BBQ | **Solo forno/BBQ**. Sulla Station conta soltanto la testa esposta. Sull’IHT-2PB assegna a questo compito una delle due sonde esterne cablate, non la punta pieghevole. |

Se sulla 1.4.0 vedi ancora **Sorgente lettura**, è normale. Se hai già installato la nuova interfaccia, ricarica la pagina (Ctrl+F5 da computer) e riapri la scheda. Ricaricare la pagina non aggiorna la versione installata.

Nella griglia **Cotture (HA)** le schede si allineano per riga e si dispongono in colonna sugli schermi stretti. **Modifica pietanza**, **Prolunga scadenza** e **Termina pietanza** agiscono sulla singola scheda. **Tolto dal calore: avvia riposo** avvia il riposo di quella pietanza; non la termina. Per un’altra pietanza dello stesso evento usa **Aggiungi pietanza** sotto il nome del termometro. **Termina tutte su questo termometro** chiede conferma ed elenca le pietanze interessate: quelle sull’altra base restano in corso.

Il grafico della singola scheda mostra la temperatura nel tempo. Apri **Andamento temperatura** per i dettagli: il cuore e la testa esposta hanno lo stesso asse del tempo, ma scale di temperatura indipendenti. Le linee di riferimento mostrano l’obiettivo attuale e l’eventuale preavviso HA; la fascia nel grafico della testa indica l’intervallo forno impostato. Una sonda per il solo forno mostra solo il grafico del forno. Un vuoto nella curva indica che manca una lettura, non che la temperatura è scesa a zero. Nel confronto **Sonde in cottura · ultima ora** puoi passare dal cuore al forno e selezionare una pietanza per mostrarne le soglie: questa selezione non cambia gli avvisi.

Se la sonda misura anche l’aria, il valore **Forno/BBQ** nella scheda della pietanza proviene dalla testa esposta. Accanto alla fascia impostata leggi **In fascia**, **Sotto il minimo** o **Sopra il massimo**. È il confronto con l’ultima misura aggiornata, non la conferma di un allarme. Senza fascia la scheda mostra la sola lettura; un dato non recente non viene classificato.

## Pietanza e camera sulla stessa sonda

**Con la Station INT-14-BW:** inserisci la punta nella pietanza oltre la tacca incisa e lascia la testa esposta. La punta misura il cuore (da −10 a 100 °C); solo la testa misura l’aria (da 0 a 300 °C). Puoi impostare 54 °C al cuore e un avviso forno tra 105 e 115 °C sulla stessa sonda. Anche per sorvegliare il solo forno, non lasciare la sonda wireless intera sulla griglia. [Manuale INKBIRD INT-14-BW, uso della sonda](https://www.inkbird.com/cdn/shop/files/INT-14-BW_English_manual_V5.0.pdf#page=14).

**Con l’istantaneo IHT-2PB:** per il forno usa una delle due sonde **cablate**, non la punta pieghevole. Se usi un’esterna per il cibo e l’altra per il forno, ciascuna misura solo dove la posizioni. Le sonde esterne misurano da −50 a 300 °C; il corpo del termometro resta fuori e il cavo va tenuto lontano dalle fiamme. [Manuale INKBIRD IHT-2PB, uso delle sonde esterne](https://www.inkbird.com/cdn/shop/files/IHT-2PB_English_Product_Manual.pdf#page=26).

**Solo forno/BBQ:** per misurare l’aria vicino a un punto della griglia con la Station, puoi ad esempio inserire la punta oltre la tacca in una patata abbastanza grande. Tieni la testa esposta senza farle toccare la griglia, lontano dalle fiamme. Imposta solo i limiti del forno: la temperatura della patata non deve far scattare alcun avviso.

Cook Control raggruppa le letture per **sonda fisica**. La tabella mostra quali
sensori cerca per ciascun modello: compaiono solo quelli esposti dal driver
installato e identificati senza ambiguità. Riconoscere il modello non abilita
nuovi comandi hardware.

Per limiti di misura e canali disponibili: [Station e modelli provati dalla community](PROBE_LIMITS.md) · [varianti sperimentali e modelli solo a catalogo](PROBE_LIMITS_VARIANTS.md).

| Tipo di sonda | Come leggere i valori |
| --- | --- |
| INT-14-BW, INT-14-BW_WH, ING14, INT-14P-BW | Quattro sonde fisiche, ciascuna con una lettura interna della pietanza e una ambiente, cioè dell'aria vicino alla sonda. |
| INT-12I-BW | Due sonde, ciascuna con una lettura nel cibo e una ambiente. |
| INT-12-BW | La sonda 1 misura cibo e ambiente; la sonda 2 misura solo il cibo. |
| INT-14S-BW / INT-12E-BW | Rispettivamente quattro e due sonde fisiche. Su ciascuna, **Food 1**–**Food 4** sono punti lungo la stessa sonda, non quattro pietanze. **Ambiente** è una quinta lettura, distinta. |
| INT-11I-B | Un solo punto nel cibo; nessun sensore camera sulla stessa sonda. |
| IHT-2PB | **Punta integrata** per una lettura istantanea; **Esterna 1** ed **Esterna 2** per il cibo oppure per il forno, in base a dove le posizioni. Una sola lettura per sonda. |

Su INT-14S-BW e INT-12E-BW imposti **un solo obiettivo per la pietanza**. Per le nuove cotture scegli quando ricevere l’avviso HA:

- **Primo punto** (predefinito): avvisa appena un punto aggiornato raggiunge l’obiettivo. Con un obiettivo di 54 °C e letture di 54, 53, 50 e 48 °C, l’avviso scatta subito e riporta minimo 48 °C e massimo 54 °C.
- **Media dei quattro punti**: con le stesse letture la media è 51,25 °C e non scatta l’avviso. Con 59, 53, 52 e 52 °C la media arriva a 54 °C: l’avviso riporta minimo 52 °C e massimo 59 °C. Se manca un punto aggiornato, HA non calcola una media parziale.

Minimo e massimo sono letture, non soglie aggiuntive. La testa è sempre esclusa dal calcolo. Le cotture già impostate su un punto preciso continuano a usare quel punto. Questi criteri riguardano Home Assistant, non modificano l’allarme fisico della base.

Se la stessa sonda misura anche l'aria, puoi mantenere l'**obiettivo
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

Il [registro delle verifiche](VALIDATION.md) distingue la precedente prova in bozza, i test offline degli avvisi e l’installazione della versione privata su HA. L’installazione e il riconoscimento delle sonde non confermano che il cicalino o un altoparlante abbiano suonato.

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
   [release Cook Control 1.4.1](https://github.com/zampix1/ha-inkbird-int14/releases/tag/cook-control-v1.4.1).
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
   `/local/inkbird-int/inkbird-int-cook-control.js?v=1.4.1`.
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
