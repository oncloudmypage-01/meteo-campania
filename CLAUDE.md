# Meteo Campania — memoria di progetto per Claude Code

## Scopo
Webapp PERSONALE (non commerciale) con accesso email/password: stazioni meteo della Campania
in tempo reale (MeteoNetwork), radar della Protezione Civile su mappa, previsioni ECMWF/GFS (Open-Meteo).

## Architettura
- docs/       frontend statico pubblicato con GitHub Pages (ramo main, cartella /docs)
- functions/  Cloud Functions 2a gen. (Node), regione europe-west1
- firestore.rules  regole di sicurezza (unica vera protezione dei dati)
- .claude/settings.json  permessi: commit, push e deploy consentiti; lettura del token vietata

## Regole da rispettare SEMPRE
- Il token MeteoNetwork è il secret MNW_TOKEN: non leggerlo, non stamparlo, non scriverlo in alcun file.
  Se serve cambiarlo, chiedi all'utente di farlo lui (comando secrets:set con --data-file).
- I dati meteo li scrivono solo le Cloud Functions; il frontend li legge e basta.
- Un solo documento realtime/campania con tutte le stazioni (contenere le scritture).
- In onAuthStateChanged il caricamento si nasconde sempre nel blocco finally.
- Rispettare i limiti delle fonti: MeteoNetwork max 1 richiesta/s e un solo processo; Open-Meteo < 10.000/giorno.
- Citare le fonti nella scheda Info (CC BY 4.0 MeteoNetwork e Open-Meteo, DPC, OpenStreetMap).
- Non fare modifiche non richieste; spiega all'utente in italiano semplice cosa hai fatto.

## Procedura di rilascio (da seguire a ogni modifica, quando l'utente dice "pubblica")
1. Controlla la sintassi: `node --check functions/index.js` e dei file in docs/js se modificati.
2. Se hai modificato docs/: incrementa CACHE in docs/sw.js e il numero di versione nella scheda Info di docs/index.html.
3. Se è installato il plugin Codex, esegui /codex:review e correggi solo i problemi fondati.
4. `git add -A`, `git commit -m "<messaggio chiaro in italiano>"`, `git push`
   → GitHub Pages ripubblica docs/ entro 1-2 minuti.
5. Se hai modificato functions/ o firestore.rules: `firebase deploy --only functions,firestore:rules`.
6. Verifica: per il backend leggi `firebase functions:log` dopo il primo ciclo (10 minuti);
   per il frontend indica all'utente l'indirizzo https://<utente>.github.io/meteo-campania/ e cosa controllare.
