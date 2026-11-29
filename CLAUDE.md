# Meteo Campania — memoria di progetto per Claude Code

## Scopo
Webapp PERSONALE (non commerciale) con accesso email/password: stazioni meteo della Campania
in tempo reale (MeteoNetwork), radar della Protezione Civile su mappa, previsioni ECMWF/GFS (Open-Meteo).

## Architettura
- docs/       frontend statico pubblicato con GitHub Pages (HTML, CSS, JS moduli, PWA)
- functions/  Cloud Functions 2a gen. (Node), regione europe-west1
- firestore.rules  regole di sicurezza (unica vera protezione dei dati)

## Regole da rispettare SEMPRE
- Mai scrivere token o password nel codice: il token MeteoNetwork è il secret MNW_TOKEN.
- I dati meteo li scrivono solo le Cloud Functions; il frontend li legge e basta.
- Un solo documento realtime/campania con tutte le stazioni (contenere le scritture).
- In onAuthStateChanged il caricamento si nasconde sempre nel blocco finally.
- Rispettare i limiti delle fonti: MeteoNetwork max 1 richiesta/s; Open-Meteo < 10.000/giorno.
- Citare le fonti nella scheda Info (CC BY 4.0 MeteoNetwork e Open-Meteo, DPC, OpenStreetMap).
- A ogni rilascio incrementare CACHE in docs/sw.js e il numero di versione in index.html.
- Prima di pubblicare regole o funzioni: test con gli emulatori e /codex:review.
