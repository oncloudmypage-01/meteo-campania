# ItalMeteo (ex Meteo Campania) — contesto completo del progetto per Claude Code

Questo documento riassume l'intera conversazione di progettazione e sviluppo avvenuta in chat con Claude
(28–29 novembre 2026). Serve a Claude Code per riprendere il lavoro senza perdere decisioni e contesto.
Leggerlo insieme a `CLAUDE.md`. **Non contiene password né token, per scelta: non aggiungerli mai.**

Metodo di lavoro concordato: **nessun editor di codice**. Lo sviluppo, i commit, il push su GitHub (che ripubblica
automaticamente l'app con GitHub Pages) e il deploy su Firebase li esegue Claude Code dalla scheda **Code**
dell'app desktop di Claude, ambiente **Local**, sulla cartella del progetto. L'utente svolge solo i passaggi sugli
account, nella console Firebase e l'inserimento del token (vedi guida, capitolo 12.8–12.14).

---

## 1. Contesto e vincoli

- **Proprietario:** Nicola (Nick) Allegretto, ingegnere energetico, non informatico. Lavora su **Windows** con
  PowerShell nel terminale di VS Code, GitHub Desktop e Chrome. Preferisce spiegazioni in italiano, formali e
  passo per passo, senza dare nulla per scontato.
- **Natura dell'app:** strettamente **personale e non commerciale** (account privati, non aziendali).
- **Cartella del progetto:** `C:\Users\nicol\Documents\GitHub\meteo-campania` (repository Git clonato con GitHub Desktop).
- **Repository GitHub:** `meteo-campania` sull'account `oncloudmypage-01`, pubblico.
- **App pubblicata (GitHub Pages, ramo main, cartella /docs):** https://oncloudmypage-01.github.io/meteo-campania/
- **Progetto Firebase:** `meteo-campania` (piano Blaze), regione delle funzioni `europe-west1`.
- **Accesso all'app:** email e password; utenti creati solo dall'amministratore in Firebase Authentication
  e abilitati con un documento `utenti/{UID}` (campo `ruolo`: `admin` o `utente`). Nessuna registrazione autonoma.

## 2. Decisioni di progetto (con motivazione)

| Tema | Decisione | Motivo |
|---|---|---|
| Stazioni | **MeteoNetwork API v3, token STANDARD**, lettura **una stazione alla volta** da un elenco fisso | API ufficiale, dati CC BY 4.0; il token BULK (intera regione in una chiamata) è stato **escluso** su richiesta dell'utente |
| Numero stazioni | **55** in elenco (33 iniziali + 12 riserve Campania + 10 Molise, 30/11/2026); circa la metà non è distribuita via API | **limite reale del token STANDARD: 3 richieste ogni ~5 minuti** (header `x-ratelimit-limit: 3`), non 1/s come da documentazione; tetto `MAX_STAZIONI = 60` |
| CampaniaLive | **Esclusa** | il sito vieta la riproduzione senza autorizzazione scritta del gestore (RTF Sistemi s.r.l.), nessuna API/feed. Possibile connettore futuro solo con autorizzazione |
| Radar | **Radar DPC (Protezione Civile)**: WMS `radar:vmi` per i tasselli; API REST `findLastProductByType?type=VMI` (richiede header `origin`) chiamata dalle Cloud Functions per gli ultimi 12 istanti | gratuito e ufficiale; piattaforma aggiornata il 12/01/2026 |
| Windy | **Estensione futura** | API di produzione a pagamento (Professional 990 €/anno + 1000 € per ECMWF) |
| Previsioni | **Open-Meteo**, modelli `ecmwf_ifs` e `ncep_gfs_seamless`, 10 giorni, orarie, `timezone=Europe/Rome`; una chiamata per modello per località | gratuito per uso non commerciale (<10.000 chiamate/giorno, attribuzione CC BY 4.0). WXCharts non ha API |
| Località previsioni | Napoli, Salerno, Avellino, Benevento, Caserta, Montesarchio (`LOCALITA_DEFAULT`), sostituibili con il documento `config/localita` | |
| Architettura dati | Cloud Functions pianificate scrivono in Firestore; il browser legge solo Firestore | token nascosto nel Secret Manager, rispetto dei limiti delle fonti, header `origin` del DPC, resilienza |
| Costi | Tutto entro le quote gratuite (dimensionamento: ~480 scritture/giorno, ~1.000 letture/giorno con 5 utenti) | budget di allerta consigliato 5 €/mese |

## 3. Architettura e file

```
meteo-campania/
├── CLAUDE.md                  regole di progetto e procedura di rilascio
├── .claude/settings.json      permessi di Claude Code (commit/push/deploy consentiti, lettura token vietata)
├── CONTESTO_PROGETTO_METEO.md questo file
├── README.md
├── .gitignore                 esclude node_modules, .env*, functions/.secret.local, *serviceAccount*.json, .firebase/
├── firebase.json              firestore + functions (codebase default) + emulatori (auth 9099, functions 5001, firestore 8080, UI 4000)
├── .firebaserc                default: meteo-campania
├── firestore.rules            accesso solo a utenti con documento in utenti/{uid}; dati meteo scrivibili solo dalle Functions
├── firestore.indexes.json
├── test-regole/               test automatici di firestore.rules (npm --prefix test-regole test)
├── functions/
│   ├── index.js               backend (vedi sotto)
│   ├── package.json           engines node 24; firebase-admin ^13.6.0; firebase-functions ^7.0.0
│   └── package-lock.json
└── docs/                      frontend statico (GitHub Pages)
    ├── index.html             login, schede Mappa / Previsioni / Info, pannello storico stazione
    ├── style.css
    ├── manifest.json, sw.js   PWA; CACHE = "meteo-v5" (incrementare a ogni rilascio)
    ├── icone/icon-192.png, icon-512.png
    └── js/ app.js, config.js (firebaseConfig del progetto), mappa.js (Leaflet 1.9.4 + WMS DPC),
            previsioni.js (Chart.js 4.6.2), util.js (funzioni pure)
```

Firebase JS SDK lato browser: **13.4.0** da `https://www.gstatic.com/firebasejs/13.4.0/...`.

### Backend (`functions/index.js`) — versione in produzione dal 29/11/2026 (commit 28d5295 e successivi)
- `cronStazioni` — `onSchedule("every 5 minutes")`, timeout 120 s, `cpu: "gcf_gen1"`, 256 MiB, `maxInstances: 1`:
  prima `aggiornaStazioni({origine:"cron"})`, poi `aggiornaRadar()`.
- `cronPrevisioni` — ogni 3 ore: `aggiornaPrevisioni()`.
- `aggiornaOra` — `onCall`, solo admin; stazioni (se la finestra del limite è libera, altrimenti «saltato»), radar, previsioni.
- **Limite MeteoNetwork misurato** (29/11/2026): il server accetta 3 richieste per finestra di ~5 minuti, poi risponde
  429 senza `Retry-After` fino alla fine della finestra. Lo swagger dichiara 5/minuto: non è vero per il token STANDARD.
- `aggiornaStazioni`: blocco anti-concorrenza nel documento `sistema/stazioni` (transazione, scadenza 110 s, rilasciato
  solo dopo il salvataggio); nello stesso documento `cursore` (rotazione), `inizioFinestra` (inizio della finestra del
  limite) e `indisponibili` (codice → istante fino a cui la stazione è in pausa). A ogni giro: attende la fine della
  finestra precedente (o salta se mancano più di 30 s), legge al massimo 3 stazioni a ≥1,5 s, si ferma con
  `x-ratelimit-remaining: 0` o con un 429 (nuovo tentativo solo se `Retry-After` ≤ 20 s).
- Stazioni senza dati: MeteoNetwork risponde **HTTP 200** con `{"error":true,"status_code":204,"message":"No results found
  or the weather station license does not allow the distribution of weather data"}` → stazione in pausa per 6 ore.
- `normalizzaStazione(s, rif)`: campi reali verificati `name, place, latitude, longitude, altitude, observation_time_utc,
  temperature, rh, smlp, wind_speed, wind_gust, wind_direction_degree, daily_rain, rain_rate`; nome e coordinate di
  riserva da `STAZIONI_ELENCO` (`coordRiserva: true`).
- `realtime/campania` (+ campo `lette`) e `storico/{ora}` scritti insieme in un batch; le stazioni non lette nel giro
  conservano l'ultimo valore (fino a 24 ore). Log «Riepilogo stazioni (…): lette X su Y …; in pausa: …».
- Frontend: un dato è «non recente» dopo 90 minuti (`datoRecente` in `docs/js/util.js`).
- Previsioni: variabile `temperature_850hPa` aggiunta (30/11/2026). `ecmwf_ifs` la restituisce vuota, quindi per ECMWF
  si fa una chiamata in più a `ecmwf_ifs025` solo per quella variabile, allineata per orario (GFS la fornisce già).

### Versione 1.4 (08/12/2026) — l'app si chiama ora **ItalMeteo**
- Nome visibile «ItalMeteo» (titolo, intestazione, accesso, manifest). Repository, progetto Firebase e indirizzo
  GitHub Pages restano `meteo-campania`.
- User-Agent generico `ItalMeteo-uso-personale/1.4`: nel codice pubblico non c'è più nessun dato personale
  (scelta dell'utente, 08/12/2026). Un controllo di privacy di Claude Code blocca i file che contengono email.
- Ricerca di qualunque località nella scheda Previsioni: funzioni `cercaLocalita` (geocodifica Open-Meteo, dati
  GeoNames CC BY 4.0) e `previsioneLocalita` (ECMWF + GFS al momento, senza scrivere in Firestore), riservate agli
  utenti abilitati. Le ultime 6 località cercate restano nel menu su quel dispositivo (localStorage).
  Costo: 1 chiamata per ricerca, 3 per previsione (limite Open-Meteo 10.000/giorno).
- Carta della stazione: 4 grafici delle 48 ore (temperatura e umidità, vento e raffica, pressione, pioggia).
- Avviso «È disponibile una nuova versione · Aggiorna» quando cambia `CACHE` in `sw.js` (ora `meteo-v5`).
- Collaudo end-to-end possibile con emulatori auth+firestore e un piccolo server che esegue le funzioni onCall con
  `.run()` (l'emulatore delle funzioni non parte senza `functions/.secret.local`, che Claude Code non può toccare).

### Versione 1.3 (30/11/2026)
- Icona «Vesuvio» (proposta A sul canvas, tavola «Icona dell'app»): `docs/icone/icona.svg` è la sorgente; i PNG
  (192, 512, maskable 512, apple-touch 180) sono generati con Edge senza finestra (`--headless --screenshot`).
- Radar: piano Leaflet proprio («radar», z-index 350), opacità 0,9 e colori ravvivati (`.strato-radar`); con il radar
  acceso la cartina passa in grigio (`#mappa.radar-attivo .base-osm`). Il filtro della cartina NON va messo su
  `.leaflet-tile-pane`, perché sbiadirebbe anche il radar.
- Previsioni: variabili `rain`, `showers`, `snowfall` (cm). Grafico «Pioggia» = rain + showers (`util.pioggiaOraria`,
  con ripiego su precipitation per i documenti vecchi); nuovo grafico «Neve fresca» con totale accumulato.
- Stazione: un tocco sull'etichetta apre la «carta d'identità» (`docs/js/stazione.js`): valori attuali, direzione del
  vento a parole, quota, coordinate, provincia e regione (campi `prov`, `localita`, `regione` aggiunti dal backend),
  collegamenti a OpenStreetMap e alla scheda MeteoNetwork, grafico delle ultime 48 ore.
- `CACHE = "meteo-v4"`.

### Grafica (versione 1.2, 30/11/2026) — stile «Bollettino»
- Proposta su canvas: https://claude.ai/artifact/Mo5RKFnSNJXxLbTxNVqPB5 (Mappa, Previsioni, Accesso, Info).
- Font Inter + Space Grotesk (Google Fonts); blu notte #1F3A5F identità; ECMWF #1F5FA8 (blu), GFS #D9622B (arancio).
- Mappa: pulsanti della grandezza (`#chipGrandezze`), legenda della scala colori, riquadro radar sovrapposto,
  base OpenStreetMap con colori attenuati via CSS (CARTO scartato: ora richiede una chiave API).
- Previsioni: 3/10 giorni, notti ombreggiate (sorgere/tramonto calcolati in `util.eNotte`), separatori dei giorni,
  linea «ora», riepilogo di oggi, striscia dei giorni, una frase di sintesi per grafico, grafico T 850 hPa con zona sotto zero.

### Modello dati Firestore
`realtime/campania`, `storico/{ora}`, `radar/vmi` (`frames`: 12 istanti ISO UTC), `previsioni/{località}`
(serie `ecmwf` e `gfs`), `config/localita` (facoltativo), `utenti/{UID}`.

## 4. Stato attuale (30/11/2026)

- Backend in produzione con la gestione del limite reale (vedi sopra); nessun errore 429 nei log.
- Con le 33 stazioni iniziali solo **11** forniscono dati via API: cmp016, cmp018, cmp059, cmp073, cmp074, cmp075,
  cmp080, cmp087, cmp090, cmp101, cmp306. Le altre 22 rispondono «licenza non distribuibile / nessun dato».
- Il 30/11 sono state aggiunte 12 riserve Campania e 10 stazioni del Molise (codici `mls…`): esito da verificare nei log.
- Frontend versione 1.2, `CACHE = "meteo-v3"` (nuova grafica, 30/11/2026).
- 30/11, ore 12: 21 stazioni sulla mappa (11 iniziali + 4 riserve Campania + 6 Molise); nessun 429.

Da verificare / non confermato:
- Criterio TTL su `storico.scadenza` creato in console?
- Dominio `oncloudmypage-01.github.io` aggiunto ai domini autorizzati di Authentication?
- Previsioni caricate (scheda Previsioni)?

## 5. Problema «solo 2 stazioni su 33» — RISOLTO (29–30/11/2026)

Cause accertate dai log e dagli header delle risposte:
1. **Limite di richieste**: il token STANDARD consente 3 richieste ogni ~5 minuti; il vecchio codice ne faceva 33 di
   fila (1,1 s di pausa) → 429 dalla terza in poi.
2. **Licenza delle stazioni**: molte stazioni visibili sulla LiveMap non sono distribuite via API (risposta HTTP 200
   con `error: true`).
Una «versione 1.1» alternativa preparata in chat (pausa 1,1 s, 429 con attesa 10 s, blocco `sistema/blocco-stazioni`)
**non è stata pubblicata** perché avrebbe ripresentato il problema 1.

## 6. Prossimi passi

**Test delle regole di sicurezza** (cartella `test-regole/`, 14 casi, solo emulatore con progetto fittizio
`demo-meteo-regole`, nessun dato reale): prima volta `npm --prefix test-regole install`, poi a ogni modifica di
`firestore.rules` eseguire `npm --prefix test-regole test` (tutti devono risultare ✔). Esito al 30/11/2026: 14/14.
Controlli consigliati in console (da fare dall'utente): disattivare la creazione autonoma di account
(Authentication → Impostazioni → Azioni utente), limitare la chiave API del browser ai referrer
`https://oncloudmypage-01.github.io/*`, verificare i domini autorizzati, avviso di budget 5 €/mese.

1. Dopo un giro completo, leggere nei log l'elenco «in pausa» e togliere da `STAZIONI_ELENCO` le stazioni che restano
   senza dati, per accorciare il giro.
2. Per avere tutte le stazioni ogni 10 minuti serve il token BULK (una chiamata per regione) oppure chiedere a
   MeteoNetwork (api@meteonetwork.it) limiti più alti.
3. Non leggere, stampare o modificare il secret `MNW_TOKEN` (vietato dalle impostazioni del progetto).
4. Elenco ufficiale delle stazioni con codici e coordinate: https://www.meteonetwork.eu/it/stations-list (filtro per regione).

## 7. Stazioni selezionate (codice, località, provincia, lat, lon)

Selezione fatta il 29/11/2026 dalla LiveMap MeteoNetwork (stazioni campane attive con controllo di qualità).

```
cmp187  Benevento                          BN  41.1340  14.7734
cmp018  Pontelandolfo                      BN  41.2880  14.6757
cmp087  Campoli del Monte Taburno          BN  41.1322  14.6453
cmp119  San Salvatore Telesino             BN  41.2469  14.4728
cmp132  Melizzano                          BN  41.1611  14.5042
cmp176  Cusano Mutri                       BN  41.3372  14.5133
cmp090  Baselice                           BN  41.3936  14.9716
cmp108  San Bartolomeo in Galdo            BN  41.4222  15.0408
cmp190  Montoro (S. Pietro)                AV  40.8183  14.7814
cmp167  Serino                             AV  40.8925  14.8444
cmp130  Lauro (Torriello)                  AV  40.8586  14.6156
cmp118  Montella                           AV  40.8386  15.0394
cmp181  Montemarano                        AV  40.9122  15.0053
cmp306  Lioni                              AV  40.8793  15.1799
cmp128  Caposele                           AV  40.8136  15.2264
cmp111  Conza della Campania               AV  40.8619  15.2819
cmp140  Santa Maria a Vico                 CE  41.0275  14.4861
cmp101  Caiazzo (Cameralunga)              CE  41.1944  14.3588
cmp063  Alife                              CE  41.3292  14.3299
cmp120  Marcianise (S. Marco Evangelista)  CE  41.0225  14.3358
cmp183  Grazzanise                         CE  41.0926  14.1056
cmp110  Cellole                            CE  41.1964  13.8383
cmp080  Napoli Vomero                      NA  40.8411  14.2291
cmp059  Boscoreale                         NA  40.7892  14.5158
cmp016  Sorrento (Priora)                  NA  40.6187  14.3576
cmp112  Salerno                            SA  40.6439  14.8367
cmp186  Nocera Inferiore (S. Mauro)        SA  40.7633  14.6272
cmp165  Tramonti                           SA  40.6964  14.6456
cmp124  Battipaglia                        SA  40.6036  14.9747
cmp073  Oliveto Citra (Acquara)            SA  40.6930  15.2009
cmp075  Padula (Vallo di Diano)            SA  40.3522  15.6179
cmp074  Roscigno                           SA  40.3992  15.3473
cmp109  Torre Orsaia                       SA  40.1319  15.4586
```

Riserve Campania, aggiunte all'elenco il 30/11/2026 (coordinate da meteonetwork.eu):
```
cmp121  Rocca d'Evandro                    CE  41.4247  13.8803
cmp150  Letino                             CE  41.4539  14.2531
cmp096  Fisciano (Oasi di Frassineto)      SA  40.7613  14.8340
cmp078  Altavilla Silentina                SA  40.5283  15.1303
cmp116  Postiglione                        SA  40.5619  15.2369
cmp117  Montesano sulla Marcellana         SA  40.2556  15.6603
cmp151  Sanza                              SA  40.2442  15.5533
cmp155  San Mauro La Bruca                 SA  40.1281  15.2886
cmp180  Auletta                            SA  40.5493  15.4359
cmp182  Sicignano degli Alburni            SA  40.5797  15.3361
cmp189  Eboli (Persano Sele)               SA  40.5383  15.0309
cmp294  Palomonte                          SA  40.6602  15.2860
```
Molise, aggiunte il 30/11/2026 (41 stazioni disponibili nell'elenco ufficiale; scelte 10 ben distribuite):
```
mls001  Campobasso Nord                    CB  41.5700  14.6800
mls072  Isernia (San Leucio)               IS  41.5970  14.2434
mls017  Termoli Porto                      CB  42.0062  15.0010
mls026  Agnone                             IS  41.8062  14.3668
mls012  Capracotta                         IS  41.8343  14.2656
mls065  Bojano (Loc. Massari)              CB  41.5018  14.5021
mls006  Campitello Matese                  CB  41.4633  14.3954
mls011  Colletorto                         CB  41.6625  14.9688
mls039  Riccia                             CB  41.4864  14.8363
mls024  Trivento                           CB  41.7801  14.5520
```
Esclusa: cmp141 «Moiano (BN)» — coordinate pubblicate nella penisola sorrentina, incoerenti con la provincia.

## 8. Insidie già incontrate (da non ripetere)

- **PowerShell e il carattere `|`:** il token contiene `|`; digitato come comando viene interpretato come pipe.
  Il token si passa solo con `firebase functions:secrets:set MNW_TOKEN --data-file <file temporaneo fuori dal repo>`,
  poi si cancella il file. Mai scriverlo in file del progetto, nel codice o nei messaggi di commit.
- In PowerShell usare `curl.exe`, non `curl`.
- Errore «l'esecuzione di script è disabilitata»: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.
- Deploy fallito con «Couldn't find firebase-functions package»: serve `npm install` nella cartella `functions`.
- L'avviso di GitHub Desktop su LF/CRLF è innocuo.
- Login: serve l'email completa (errore `auth/invalid-email` con il solo nome utente).
- Avviso console su `apple-mobile-web-app-capable`: innocuo; si può aggiungere anche
  `<meta name="mobile-web-app-capable" content="yes">` in `docs/index.html`.
- Su iPhone l'app installata non condivide il login di Safari: va rifatto l'accesso.
- Nelle sessioni precedenti di altri progetti: in `onAuthStateChanged` nascondere sempre il caricamento nel
  `finally`; per modifiche parziali usare `updateDoc`/`set(..., {merge:true})`, mai `set` dell'oggetto intero.

## 9. Altre attività aperte (non urgenti)

- Eliminare le versioni vecchie del secret: `firebase functions:secrets:prune`.
- Per prudenza l'utente dovrebbe cambiare la password di MeteoNetwork (era comparsa in uno screenshot) e
  cancellare la cronologia di PowerShell: `Remove-Item (Get-PSReadLineOption).HistorySavePath`.
- Verificare il caricamento delle previsioni e i quattro grafici ECMWF/GFS.
- Collaudo completo secondo la tabella del capitolo 12.18 della guida (C-01 … C-13).
- Estensioni future: connettore CampaniaLive (solo con autorizzazione), Windy, notifiche push a soglia,
  gestione località dall'app (`config/localita`).

## 10. Riferimenti

Guida «Costruire una webapp dalla A alla Z» (capitolo 12) fornita all'utente in formato Word.
Documentazione: MeteoNetwork API (meteonetwork.it/supporto/meteonetwork-api-italiano),
Radar DPC (dpc-radar.readthedocs.io), Open-Meteo (open-meteo.com/en/docs), Firebase (firebase.google.com/docs).
