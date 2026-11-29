// =====================================================================
//  Meteo Campania — backend (Cloud Functions for Firebase, 2a gen.)
//  Raccoglie periodicamente: stazioni MeteoNetwork, radar DPC,
//  previsioni Open-Meteo (ECMWF IFS e NCEP GFS) e le salva in Firestore.
// =====================================================================
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: "europe-west1", maxInstances: 2 });

// ---------------- Parametri di configurazione ----------------
const MNW_TOKEN = defineSecret("MNW_TOKEN");      // token MeteoNetwork STANDARD (mai nel codice!)
// Codici MeteoNetwork delle stazioni da leggere (si trovano nella scheda di ogni stazione).
// Ogni stazione richiede circa 1,5 secondi: restare entro MAX_STAZIONI.
const STAZIONI_ELENCO = [
  // Sannio (BN)
  "cmp187", // Benevento
  "cmp018", // Pontelandolfo
  "cmp087", // Campoli del Monte Taburno
  "cmp119", // San Salvatore Telesino
  "cmp132", // Melizzano
  "cmp176", // Cusano Mutri
  "cmp090", // Baselice
  "cmp108", // San Bartolomeo in Galdo
  // Irpinia (AV)
  "cmp190", // Montoro (S. Pietro)
  "cmp167", // Serino
  "cmp130", // Lauro (Torriello)
  "cmp118", // Montella
  "cmp181", // Montemarano
  "cmp306", // Lioni
  "cmp128", // Caposele
  "cmp111", // Conza della Campania
  // Casertano (CE)
  "cmp140", // Santa Maria a Vico
  "cmp101", // Caiazzo (Cameralunga)
  "cmp063", // Alife
  "cmp120", // Marcianise (San Marco Evangelista)
  "cmp183", // Grazzanise
  "cmp110", // Cellole
  // Napoletano (NA)
  "cmp080", // Napoli Vomero
  "cmp059", // Boscoreale
  "cmp016", // Sorrento (Priora)
  // Salernitano (SA)
  "cmp112", // Salerno
  "cmp186", // Nocera Inferiore (S. Mauro)
  "cmp165", // Tramonti
  "cmp124", // Battipaglia
  "cmp073", // Oliveto Citra (Acquara)
  "cmp075", // Padula (Vallo di Diano)
  "cmp074", // Roscigno
  "cmp109", // Torre Orsaia
];
const MAX_STAZIONI = 60;                           // tetto di sicurezza (tempo massimo 120 s)
const UA = "MeteoCampania-uso-personale/1.0 (oncloudmypage@gmail.com)";
const GIORNI_STORICO = 7;                          // dopo 7 giorni lo storico si cancella (TTL)

const LOCALITA_DEFAULT = [
  { id: "napoli", nome: "Napoli", lat: 40.8518, lon: 14.2681 },
  { id: "salerno", nome: "Salerno", lat: 40.6824, lon: 14.7681 },
  { id: "avellino", nome: "Avellino", lat: 40.9146, lon: 14.7906 },
  { id: "benevento", nome: "Benevento", lat: 41.1298, lon: 14.7826 },
  { id: "caserta", nome: "Caserta", lat: 41.0742, lon: 14.3328 },
  { id: "montesarchio", nome: "Montesarchio", lat: 41.0636, lon: 14.6400 },
];
const VARIABILI = "temperature_2m,relative_humidity_2m,precipitation,cloud_cover," +
                  "pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m";
const MODELLI = { ecmwf: "ecmwf_ifs", gfs: "ncep_gfs_seamless" };

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

// ---------------- 1. Stazioni MeteoNetwork ----------------
function normalizzaStazione(s) {
  return {
    codice: s.station_code,
    nome: s.place || s.name || s.station_code,
    lat: num(s.latitude), lon: num(s.longitude), quota: num(s.altitude),
    ora: s.observation_time_utc || s.observation_time_local || null,
    t: num(s.temperature), ur: num(s.rel_humidity), p: num(s.smlp),
    vento: num(s.wind_speed), raffica: num(s.wind_gust), dir: num(s.wind_direction),
    pioggia: num(s.daily_rain), intensita: num(s.rain_rate),
  };
}

async function scaricaStazioni(token) {
  const headers = { Authorization: "Bearer " + token.trim(), "User-Agent": UA };
  if (STAZIONI_ELENCO.length > MAX_STAZIONI) logger.warn("Elenco troppo lungo: lette solo le prime " + MAX_STAZIONI);
  const out = [];
  for (const codice of STAZIONI_ELENCO.slice(0, MAX_STAZIONI)) {
    const r = await fetch("https://api.meteonetwork.it/v3/data-realtime/" + codice, { headers });
    if (r.ok) {
      const j = await r.json();
      const s = Array.isArray(j) ? j[0] : j;          // la risposta può essere un elenco di un elemento
      if (s) out.push(normalizzaStazione(s));
    } else {
      logger.warn("Stazione " + codice + ": HTTP " + r.status);
    }
    await pausa(1100);                             // rispetto del limite: 1 richiesta al secondo
  }
  return out;
}

async function aggiornaStazioni() {
  const elenco = (await scaricaStazioni(MNW_TOKEN.value()))
    .filter((s) => s.codice && s.lat !== null && s.lon !== null);
  // se nessuna stazione risponde non si sovrascrivono gli ultimi dati validi
  if (elenco.length === 0) throw new Error("Nessuna stazione letta: verificare token e codici (vedi log)");
  const mappa = {};
  for (const s of elenco) mappa[s.codice] = s;
  // (a) UN documento con tutte le stazioni: 1 scrittura ogni 10 minuti
  await db.doc("realtime/campania").set({
    stazioni: mappa, n: elenco.length,
    aggiornato: FieldValue.serverTimestamp(), fonte: "MeteoNetwork (CC BY 4.0)",
  });
  // (b) istantanea oraria per i grafici: un documento per ora, sovrascritto nell'ora
  const adesso = new Date();
  const idOra = adesso.toISOString().slice(0, 13);  // es. "2026-11-28T18" (ora UTC)
  await db.doc("storico/" + idOra).set({
    stazioni: mappa, ora: Timestamp.fromDate(adesso),
    scadenza: Timestamp.fromMillis(adesso.getTime() + GIORNI_STORICO * 86400000),
  });
  logger.info("Stazioni aggiornate: " + elenco.length);
  return elenco.length;
}

// ---------------- 2. Radar della Protezione Civile ----------------
async function aggiornaRadar() {
  const r = await fetch("https://radar-api.protezionecivile.it/findLastProductByType?type=VMI", {
    headers: { origin: "https://radar.protezionecivile.it", "User-Agent": UA },
  });
  if (!r.ok) throw new Error("Radar DPC HTTP " + r.status);
  const j = await r.json();
  const ultimo = j.lastProducts && j.lastProducts[0] ? j.lastProducts[0].time : null;
  if (!ultimo) return 0;
  const frames = [];                               // ultimi 60 minuti, passo 5 minuti
  for (let k = 11; k >= 0; k--) frames.push(new Date(ultimo - k * 300000).toISOString());
  await db.doc("radar/vmi").set({ frames, ultimo: frames[11], aggiornato: FieldValue.serverTimestamp() });
  return frames.length;
}

// ---------------- 3. Previsioni Open-Meteo ----------------
async function previsione(lat, lon, modello) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
    "&hourly=" + VARIABILI + "&models=" + modello + "&forecast_days=10&timezone=Europe%2FRome";
  const r = await fetch(url, { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error("Open-Meteo " + modello + " HTTP " + r.status);
  return (await r.json()).hourly;                  // { time: [...], temperature_2m: [...], ... }
}

async function aggiornaPrevisioni() {
  const cfg = await db.doc("config/localita").get();
  const elenco = cfg.exists && Array.isArray(cfg.data().elenco) ? cfg.data().elenco : LOCALITA_DEFAULT;
  for (const loc of elenco) {
    const dati = {};
    for (const [nome, id] of Object.entries(MODELLI)) {
      dati[nome] = await previsione(loc.lat, loc.lon, id);
      await pausa(300);
    }
    await db.doc("previsioni/" + loc.id).set({
      nome: loc.nome, lat: loc.lat, lon: loc.lon, ...dati,
      aggiornato: FieldValue.serverTimestamp(),
      fonte: "Open-Meteo.com (CC BY 4.0) — modelli ECMWF IFS e NCEP GFS",
    });
  }
  return elenco.length;
}

// Esegue un compito senza far fallire gli altri
async function prova(nome, fn) {
  try { return await fn(); } catch (e) { logger.error(nome + ": " + e.message); return "errore: " + e.message; }
}

// ---------------- Funzioni pianificate ----------------
exports.cronStazioni = onSchedule(
  { schedule: "every 10 minutes", timeZone: "Europe/Rome", secrets: [MNW_TOKEN], timeoutSeconds: 120 },
  async () => { await prova("stazioni", aggiornaStazioni); await prova("radar", aggiornaRadar); }
);

exports.cronPrevisioni = onSchedule(
  { schedule: "every 3 hours", timeZone: "Europe/Rome", timeoutSeconds: 300 },
  async () => { await prova("previsioni", aggiornaPrevisioni); }
);

// ---------------- Aggiornamento manuale (solo amministratore) ----------------
exports.aggiornaOra = onCall({ secrets: [MNW_TOKEN], timeoutSeconds: 300 }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Accesso richiesto.");
  const u = await db.doc("utenti/" + req.auth.uid).get();
  if (!u.exists || u.data().ruolo !== "admin") throw new HttpsError("permission-denied", "Solo l'amministratore.");
  return {
    stazioni: await prova("stazioni", aggiornaStazioni),
    radar: await prova("radar", aggiornaRadar),
    previsioni: await prova("previsioni", aggiornaPrevisioni),
  };
});

