// =====================================================================
//  ItalMeteo (ex Meteo Campania) — backend (Cloud Functions for Firebase, 2a gen.)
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
// Stazioni MeteoNetwork da leggere. Nome e coordinate servono come RISERVA quando
// l'API non li fornisce (fonte: LiveMap MeteoNetwork, selezione del 29/11/2026).
const STAZIONI_ELENCO = [
  // Sannio (BN)
  { codice: "cmp187", nome: "Benevento", lat: 41.1340, lon: 14.7734, prov: "BN" },
  { codice: "cmp018", nome: "Pontelandolfo", lat: 41.2880, lon: 14.6757, prov: "BN" },
  { codice: "cmp087", nome: "Campoli del Monte Taburno", lat: 41.1322, lon: 14.6453, prov: "BN" },
  { codice: "cmp119", nome: "San Salvatore Telesino", lat: 41.2469, lon: 14.4728, prov: "BN" },
  { codice: "cmp132", nome: "Melizzano", lat: 41.1611, lon: 14.5042, prov: "BN" },
  { codice: "cmp176", nome: "Cusano Mutri", lat: 41.3372, lon: 14.5133, prov: "BN" },
  { codice: "cmp090", nome: "Baselice", lat: 41.3936, lon: 14.9716, prov: "BN" },
  { codice: "cmp108", nome: "San Bartolomeo in Galdo", lat: 41.4222, lon: 15.0408, prov: "BN" },
  // Irpinia (AV)
  { codice: "cmp190", nome: "Montoro (S. Pietro)", lat: 40.8183, lon: 14.7814, prov: "AV" },
  { codice: "cmp167", nome: "Serino", lat: 40.8925, lon: 14.8444, prov: "AV" },
  { codice: "cmp130", nome: "Lauro (Torriello)", lat: 40.8586, lon: 14.6156, prov: "AV" },
  { codice: "cmp118", nome: "Montella", lat: 40.8386, lon: 15.0394, prov: "AV" },
  { codice: "cmp181", nome: "Montemarano", lat: 40.9122, lon: 15.0053, prov: "AV" },
  { codice: "cmp306", nome: "Lioni", lat: 40.8793, lon: 15.1799, prov: "AV" },
  { codice: "cmp128", nome: "Caposele", lat: 40.8136, lon: 15.2264, prov: "AV" },
  { codice: "cmp111", nome: "Conza della Campania", lat: 40.8619, lon: 15.2819, prov: "AV" },
  // Casertano (CE)
  { codice: "cmp140", nome: "Santa Maria a Vico", lat: 41.0275, lon: 14.4861, prov: "CE" },
  { codice: "cmp101", nome: "Caiazzo (Cameralunga)", lat: 41.1944, lon: 14.3588, prov: "CE" },
  { codice: "cmp063", nome: "Alife", lat: 41.3292, lon: 14.3299, prov: "CE" },
  { codice: "cmp120", nome: "Marcianise (S. Marco Evangelista)", lat: 41.0225, lon: 14.3358, prov: "CE" },
  { codice: "cmp183", nome: "Grazzanise", lat: 41.0926, lon: 14.1056, prov: "CE" },
  { codice: "cmp110", nome: "Cellole", lat: 41.1964, lon: 13.8383, prov: "CE" },
  // Napoletano (NA)
  { codice: "cmp080", nome: "Napoli Vomero", lat: 40.8411, lon: 14.2291, prov: "NA" },
  { codice: "cmp059", nome: "Boscoreale", lat: 40.7892, lon: 14.5158, prov: "NA" },
  { codice: "cmp016", nome: "Sorrento (Priora)", lat: 40.6187, lon: 14.3576, prov: "NA" },
  // Salernitano (SA)
  { codice: "cmp112", nome: "Salerno", lat: 40.6439, lon: 14.8367, prov: "SA" },
  { codice: "cmp186", nome: "Nocera Inferiore (S. Mauro)", lat: 40.7633, lon: 14.6272, prov: "SA" },
  { codice: "cmp165", nome: "Tramonti", lat: 40.6964, lon: 14.6456, prov: "SA" },
  { codice: "cmp124", nome: "Battipaglia", lat: 40.6036, lon: 14.9747, prov: "SA" },
  { codice: "cmp073", nome: "Oliveto Citra (Acquara)", lat: 40.6930, lon: 15.2009, prov: "SA" },
  { codice: "cmp075", nome: "Padula (Vallo di Diano)", lat: 40.3522, lon: 15.6179, prov: "SA" },
  { codice: "cmp074", nome: "Roscigno", lat: 40.3992, lon: 15.3473, prov: "SA" },
  { codice: "cmp109", nome: "Torre Orsaia", lat: 40.1319, lon: 15.4586, prov: "SA" },
  // Riserve Campania (aggiunte il 30/11/2026; coordinate dall'elenco stazioni di meteonetwork.eu)
  { codice: "cmp121", nome: "Rocca d'Evandro", lat: 41.4247, lon: 13.8803, prov: "CE" },
  { codice: "cmp150", nome: "Letino", lat: 41.4539, lon: 14.2531, prov: "CE" },
  { codice: "cmp096", nome: "Fisciano (Oasi di Frassineto)", lat: 40.7613, lon: 14.8340, prov: "SA" },
  { codice: "cmp078", nome: "Altavilla Silentina", lat: 40.5283, lon: 15.1303, prov: "SA" },
  { codice: "cmp116", nome: "Postiglione", lat: 40.5619, lon: 15.2369, prov: "SA" },
  { codice: "cmp117", nome: "Montesano sulla Marcellana", lat: 40.2556, lon: 15.6603, prov: "SA" },
  { codice: "cmp151", nome: "Sanza", lat: 40.2442, lon: 15.5533, prov: "SA" },
  { codice: "cmp155", nome: "San Mauro La Bruca", lat: 40.1281, lon: 15.2886, prov: "SA" },
  { codice: "cmp180", nome: "Auletta", lat: 40.5493, lon: 15.4359, prov: "SA" },
  { codice: "cmp182", nome: "Sicignano degli Alburni (Castelluccio)", lat: 40.5797, lon: 15.3361, prov: "SA" },
  { codice: "cmp189", nome: "Eboli (Persano Sele)", lat: 40.5383, lon: 15.0309, prov: "SA" },
  { codice: "cmp294", nome: "Palomonte", lat: 40.6602, lon: 15.2860, prov: "SA" },
  // Molise (aggiunte il 30/11/2026; coordinate dall'elenco stazioni di meteonetwork.eu)
  { codice: "mls001", nome: "Campobasso Nord", lat: 41.5700, lon: 14.6800, prov: "CB" },
  { codice: "mls072", nome: "Isernia (San Leucio)", lat: 41.5970, lon: 14.2434, prov: "IS" },
  { codice: "mls017", nome: "Termoli Porto", lat: 42.0062, lon: 15.0010, prov: "CB" },
  { codice: "mls026", nome: "Agnone", lat: 41.8062, lon: 14.3668, prov: "IS" },
  { codice: "mls012", nome: "Capracotta", lat: 41.8343, lon: 14.2656, prov: "IS" },
  { codice: "mls065", nome: "Bojano (Loc. Massari)", lat: 41.5018, lon: 14.5021, prov: "CB" },
  { codice: "mls006", nome: "Campitello Matese", lat: 41.4633, lon: 14.3954, prov: "CB" },
  { codice: "mls011", nome: "Colletorto", lat: 41.6625, lon: 14.9688, prov: "CB" },
  { codice: "mls039", nome: "Riccia", lat: 41.4864, lon: 14.8363, prov: "CB" },
  { codice: "mls024", nome: "Trivento", lat: 41.7801, lon: 14.5520, prov: "CB" },
];
const MAX_STAZIONI = 60;                           // tetto di sicurezza sull'elenco
// LIMITE REALE MeteoNetwork (token STANDARD), misurato il 29/11/2026 dagli header della risposta:
// "x-ratelimit-limit: 3" su una finestra di circa 5 minuti (lo swagger indica 5/minuto, ma il server
// accetta 3 richieste, poi risponde 429 senza Retry-After fino al termine della finestra).
// Strategia: ogni 5 minuti si leggono 3 stazioni a rotazione; le stazioni senza dati via API restano in pausa
// per 6 ore, quindi un giro completo dura circa (stazioni disponibili / 3) × 5 minuti.
const RICHIESTE_PER_FINESTRA = 3;                  // valore di riserva; si usa x-ratelimit-limit se presente
const FINESTRA_MS = 5 * 60000;
const MARGINE_FINESTRA_MS = 5000;                  // margine per non partire un attimo prima del rinnovo
const ATTESA_MAX_INIZIO_MS = 30000;                // si attende al più 30 s il rinnovo, altrimenti si salta
const PAUSA_TRA_RICHIESTE_MS = 1500;               // comunque mai più di 1 richiesta al secondo
const RETRY_AFTER_MAX_MS = 20000;                  // dopo un 429 si riprova una volta solo se Retry-After ≤ 20 s
const TIMEOUT_RICHIESTA_MS = 10000;                // tempo massimo per una singola richiesta HTTP
const DURATA_BLOCCO_MS = 110000;                   // il blocco scade da solo entro il timeout di 120 s
const RIPROVA_INDISPONIBILE_MS = 6 * 3600000;      // stazione senza dati via API: si ricontrolla dopo 6 ore
const SCADENZA_DATO_MS = 24 * 3600000;             // una stazione non letta da 24 ore esce dalla mappa
const DOC_STATO = "sistema/stazioni";              // blocco anti-concorrenza, cursore e finestra del limite
const UA = "ItalMeteo-uso-personale/1.4";      // User-Agent generico (nessun dato personale nel codice pubblico)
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
                  "pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_850hPa," +
                  "rain,showers,snowfall";        // pioggia e rovesci in mm, neve fresca in cm
const MODELLI = { ecmwf: "ecmwf_ifs", gfs: "ncep_gfs_seamless" };
// ecmwf_ifs (alta risoluzione) non fornisce i livelli di pressione: la temperatura a 850 hPa
// di ECMWF si prende dal modello ecmwf_ifs025 (0,25°) con una chiamata in più (verificato il 30/11/2026)
const MODELLO_ECMWF_850 = "ecmwf_ifs025";

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

// ---------------- 1. Stazioni MeteoNetwork ----------------
// Coordinata valida: numero diverso da zero (alcune stazioni pubblicano 0 o vuoto)
const coord = (v) => { const n = num(v); return n === null || n === 0 ? null : n; };

// Converte la risposta MeteoNetwork (nomi dei campi dallo swagger v3) nei nomi brevi usati dall'app.
// "rif" è la voce di STAZIONI_ELENCO: fornisce nome e coordinate di riserva.
function normalizzaStazione(s, rif) {
  const lat = coord(s.latitude), lon = coord(s.longitude);
  const riserva = lat === null || lon === null;
  return {
    codice: rif.codice,
    nome: s.name || s.place || rif.nome,
    localita: rif.nome, prov: rif.prov || null,
    regione: rif.codice.startsWith("mls") ? "Molise" : "Campania",
    lat: riserva ? rif.lat : lat, lon: riserva ? rif.lon : lon,
    coordRiserva: riserva,
    quota: num(s.altitude),
    ora: s.observation_time_utc || s.observation_time_local || null,
    t: num(s.temperature), ur: num(s.rh ?? s.rel_humidity), p: num(s.smlp),
    vento: num(s.wind_speed), raffica: num(s.wind_gust),
    dir: num(s.wind_direction_degree ?? s.wind_direction),   // wind_direction può essere "NNE"
    pioggia: num(s.daily_rain), intensita: num(s.rain_rate),
  };
}

// Header Retry-After: secondi ("30") oppure data HTTP ("Sun, 29 Nov 2026 12:00:00 GMT") → millisecondi
function leggiRetryAfter(v) {
  if (!v) return null;
  const sec = Number(v);
  if (Number.isFinite(sec)) return sec > 0 ? sec * 1000 : null;
  const ms = Date.parse(v) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

// Una richiesta a data-realtime; esito: { stato: "ok", dati, limite, rimaste } | { stato: "vuota" } | { stato: "http", codice, retryAfter }
async function richiestaStazione(codice, headers) {
  const r = await fetch("https://api.meteonetwork.it/v3/data-realtime/" + codice, {
    headers, signal: AbortSignal.timeout(TIMEOUT_RICHIESTA_MS),
  });
  const limite = num(r.headers.get("x-ratelimit-limit"));
  const rimaste = num(r.headers.get("x-ratelimit-remaining"));
  if (r.status === 204) return { stato: "vuota", limite, rimaste };
  if (!r.ok) return { stato: "http", codice: r.status, limite, rimaste, retryAfter: leggiRetryAfter(r.headers.get("retry-after")) };
  const testo = await r.text();
  const j = testo ? JSON.parse(testo) : null;
  // Stazione senza dati o con licenza che non ne consente la distribuzione: MeteoNetwork risponde
  // HTTP 200 con {"error":true,"status_code":204,"message":"No results found or the weather station
  // license does not allow the distribution of weather data"}
  if (j && !Array.isArray(j) && j.error) return { stato: "vuota", motivo: j.message, limite, rimaste };
  const s = Array.isArray(j) ? j[0] : j;            // la risposta è un elenco di un elemento
  return s ? { stato: "ok", dati: s, limite, rimaste } : { stato: "vuota", limite, rimaste };
}

// Blocco anti-concorrenza su sistema/stazioni, acquisito in transazione.
// Restituisce { ok: true, id, cursore, inizioFinestra, indisponibili } oppure { ok: false, motivo }.
async function acquisisciBlocco(origine, durataMs) {
  const ref = db.doc(DOC_STATO);
  const id = origine + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  return db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    const st = d.exists ? d.data() : {};
    const ora = Date.now();
    if (st.scadenza && st.scadenza.toMillis() > ora) {
      return { ok: false, motivo: "aggiornamento stazioni già in corso (" + (st.origine || "?") +
        ", termina entro le " + st.scadenza.toDate().toISOString().slice(11, 19) + " UTC)" };
    }
    tx.set(ref, { id, origine, inizio: Timestamp.fromMillis(ora),
      scadenza: Timestamp.fromMillis(ora + durataMs) }, { merge: true });
    return { ok: true, id, cursore: st.cursore || 0,
      inizioFinestra: st.inizioFinestra ? st.inizioFinestra.toMillis() : 0,
      indisponibili: st.indisponibili || {} };      // { codice: ms fino a cui non si richiede }
  });
}

async function rilasciaBlocco(id, cursore, inizioFinestra, indisponibili) {
  const ref = db.doc(DOC_STATO);
  await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    if (!d.exists || d.data().id !== id) return;   // il blocco è scaduto ed è passato a un altro: non toccarlo
    tx.update(ref, { scadenza: Timestamp.now(), cursore,
      inizioFinestra: Timestamp.fromMillis(inizioFinestra || 0), indisponibili });
  });
}

// Legge le prossime stazioni consentite dal limite MeteoNetwork, ripartendo da dove si era fermato il giro precedente.
async function aggiornaStazioni({ origine }) {
  const elenco = STAZIONI_ELENCO.slice(0, MAX_STAZIONI);
  if (STAZIONI_ELENCO.length > MAX_STAZIONI) logger.warn("Elenco troppo lungo: lette solo le prime " + MAX_STAZIONI);
  const blocco = await acquisisciBlocco(origine, DURATA_BLOCCO_MS);
  if (!blocco.ok) {
    logger.info("Stazioni (" + origine + ") saltate: " + blocco.motivo);
    return "saltato: " + blocco.motivo;
  }
  let indice = blocco.cursore % elenco.length, tentate = 0, interrotto = null;
  let cursoreDaSalvare = indice;                     // avanza solo se i dati letti sono stati salvati
  let inizioFinestra = blocco.inizioFinestra;
  const lette = {}, scartate = [], erroriHttp = {};
  // stazioni senza dati via API: escluse fino alla data di ricontrollo (risparmiano richieste)
  const indisponibili = {};
  for (const [c, fino] of Object.entries(blocco.indisponibili)) if (fino > Date.now()) indisponibili[c] = fino;
  const disponibili = elenco.filter((s) => !indisponibili[s.codice]).length;
  const segnaIndisponibile = (codice, motivo) => {
    indisponibili[codice] = Date.now() + RIPROVA_INDISPONIBILE_MS;
    scartate.push(codice + " (" + motivo + ")");
  };
  try {
    // la finestra precedente del limite deve essere terminata
    const attesa = inizioFinestra + FINESTRA_MS + MARGINE_FINESTRA_MS - Date.now();
    if (attesa > ATTESA_MAX_INIZIO_MS) {
      const quando = new Date(Date.now() + attesa).toISOString().slice(11, 19);
      logger.info("Stazioni (" + origine + ") saltate: limite MeteoNetwork in uso, nuova finestra alle " + quando + " UTC");
      return "saltato: limite MeteoNetwork (3 richieste ogni 5 minuti) già usato, riprova dopo le " + quando + " UTC";
    }
    if (attesa > 0) await pausa(attesa);

    const headers = { Authorization: "Bearer " + MNW_TOKEN.value().trim(), "User-Agent": UA };
    let consentite = RICHIESTE_PER_FINESTRA;
    while (tentate < Math.min(consentite, disponibili)) {
      // salta le stazioni in pausa (non costano richieste)
      let giri = 0;
      while (indisponibili[elenco[indice].codice] && giri++ < elenco.length) indice = (indice + 1) % elenco.length;
      if (indisponibili[elenco[indice].codice]) break;
      const rif = elenco[indice];
      if (tentate > 0) await pausa(PAUSA_TRA_RICHIESTE_MS);
      const istante = Date.now();
      let esito;
      try { esito = await richiestaStazione(rif.codice, headers); } catch (e) { esito = { stato: "rete", msg: e.message }; }
      if (esito.stato === "http" && esito.codice === 429) {
        if (tentate === 0) inizioFinestra = istante;   // finestra occupata da altri: si riprova fra 5 minuti
        if (esito.retryAfter && esito.retryAfter <= RETRY_AFTER_MAX_MS) {
          logger.warn("Stazione " + rif.codice + ": HTTP 429, nuovo tentativo tra " + Math.ceil(esito.retryAfter / 1000) + " s");
          await pausa(esito.retryAfter);
          try { esito = await richiestaStazione(rif.codice, headers); } catch (e) { esito = { stato: "rete", msg: e.message }; }
        }
        if (esito.stato === "http" && esito.codice === 429) {
          erroriHttp[rif.codice] = 429;
          interrotto = "HTTP 429: limite MeteoNetwork raggiunto";
          break;                                   // la stazione verrà letta per prima al prossimo giro
        }
      }
      if (tentate === 0 && esito.stato !== "rete") inizioFinestra = istante;   // anche un errore HTTP consuma quota
      if (esito.limite) consentite = esito.limite;   // il server dichiara quante richieste concede
      if (esito.stato === "ok") {
        const st = normalizzaStazione(esito.dati, rif);
        if (st.ora === null && st.t === null) segnaIndisponibile(rif.codice, "nessuna misura");
        else lette[rif.codice] = { ...st, letto: Date.now() };
      } else if (esito.stato === "vuota") {
        segnaIndisponibile(rif.codice, /license/i.test(esito.motivo || "") ? "nessun dato o licenza non distribuibile" : "nessun dato");
      }
      else if (esito.stato === "http") { erroriHttp[rif.codice] = esito.codice; scartate.push(rif.codice + " (HTTP " + esito.codice + ")"); }
      else scartate.push(rif.codice + " (rete: " + esito.msg + ")");
      tentate++;
      indice = (indice + 1) % elenco.length;
      if (esito.rimaste === 0) break;              // il server dice che la finestra è esaurita
    }

    const nLette = Object.keys(lette).length;
    const riserva = Object.values(lette).filter((s) => s.coordRiserva).map((s) => s.codice);
    logger.info("Riepilogo stazioni (" + origine + "): lette " + nLette + " su " + tentate + " tentate" +
      (riserva.length ? "; coordinate di riserva per " + riserva.join(", ") : "") +
      (scartate.length ? "; scartate: " + scartate.join(", ") : "") +
      (Object.keys(erroriHttp).length ? "; errori HTTP: " + JSON.stringify(erroriHttp) : "") +
      (interrotto ? "; interrotto: " + interrotto : "") +
      "; in pausa (senza dati via API): " + (Object.keys(indisponibili).sort().join(", ") || "nessuna"));
    if (nLette === 0) {
      // nessun dato nuovo: non si sovrascrivono gli ultimi dati validi
      cursoreDaSalvare = indice;                     // nessun dato da salvare: si passa comunque oltre
      if (Object.values(erroriHttp).some((c) => c === 401 || c === 403)) {
        throw new Error("MeteoNetwork rifiuta il token (HTTP 401/403): verificare il secret MNW_TOKEN");
      }
      return "nessuna stazione nuova" + (interrotto ? " (" + interrotto + ")" : "");
    }

    // Unione con i dati già presenti: le stazioni non lette in questo giro conservano l'ultimo valore
    const precedente = await db.doc("realtime/campania").get();
    const vecchie = precedente.exists && precedente.data().stazioni ? precedente.data().stazioni : {};
    const codiciValidi = new Set(elenco.map((s) => s.codice));
    const mappa = {};
    for (const [c, s] of Object.entries(vecchie)) {
      if (codiciValidi.has(c) && !indisponibili[c] && (s.t !== null || s.ora !== null) &&
          s.letto && Date.now() - s.letto < SCADENZA_DATO_MS) mappa[c] = s;
    }
    Object.assign(mappa, lette);
    const n = Object.keys(mappa).length;

    // (a) UN documento con tutte le stazioni + (b) istantanea oraria per i grafici
    // (un documento per ora, sovrascritto nell'ora), scritti insieme in un'unica operazione atomica
    const adesso = new Date();
    const idOra = adesso.toISOString().slice(0, 13);  // es. "2026-11-28T18" (ora UTC)
    const scrittura = db.batch();
    scrittura.set(db.doc("realtime/campania"), {
      stazioni: mappa, n, lette: nLette,
      aggiornato: FieldValue.serverTimestamp(), fonte: "MeteoNetwork (CC BY 4.0)",
    });
    scrittura.set(db.doc("storico/" + idOra), {
      stazioni: mappa, ora: Timestamp.fromDate(adesso),
      scadenza: Timestamp.fromMillis(adesso.getTime() + GIORNI_STORICO * 86400000),
    });
    await scrittura.commit();
    cursoreDaSalvare = indice;
    logger.info("Stazioni aggiornate: " + nLette + " lette ora, " + n + " in mappa");
    return nLette + " lette ora, " + n + " in mappa" + (interrotto ? " (" + interrotto + ")" : "");
  } finally {
    // il blocco si rilascia solo DOPO il salvataggio: nessun altro giro può sovrascrivere questi dati
    await rilasciaBlocco(blocco.id, cursoreDaSalvare, inizioFinestra, indisponibili);
  }
}

// ---------------- 2. Radar della Protezione Civile ----------------
async function aggiornaRadar() {
  const r = await fetch("https://radar-api.protezionecivile.it/findLastProductByType?type=VMI", {
    headers: { origin: "https://radar.protezionecivile.it", "User-Agent": UA },
    signal: AbortSignal.timeout(15000),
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
async function previsione(lat, lon, modello, variabili = VARIABILI) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
    "&hourly=" + variabili + "&models=" + modello + "&forecast_days=10&timezone=Europe%2FRome";
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("Open-Meteo " + modello + " HTTP " + r.status);
  return (await r.json()).hourly;                  // { time: [...], temperature_2m: [...], ... }
}

// Previsione completa di un punto: ECMWF IFS e GFS, con la T 850 hPa di ECMWF integrata da ecmwf_ifs025
async function scaricaPrevisione(lat, lon, etichetta) {
  const dati = {};
  for (const [nome, id] of Object.entries(MODELLI)) {
    dati[nome] = await previsione(lat, lon, id);
    await pausa(300);
  }
  const e = dati.ecmwf;
  if (e && Array.isArray(e.time) && !(e.temperature_850hPa || []).some((v) => v !== null)) {
    try {
      const q = await previsione(lat, lon, MODELLO_ECMWF_850, "temperature_850hPa");
      const perOra = new Map((q.time || []).map((t, i) => [t, q.temperature_850hPa[i]]));
      e.temperature_850hPa = e.time.map((t) => (perOra.has(t) ? perOra.get(t) : null));
    } catch (err) {
      logger.warn("T850 ECMWF non disponibile per " + etichetta + ": " + err.message);
    }
  }
  return dati;
}

const FONTE_PREVISIONI = "Open-Meteo.com (CC BY 4.0) — modelli ECMWF IFS e NCEP GFS";

async function aggiornaPrevisioni() {
  const cfg = await db.doc("config/localita").get();
  const elenco = cfg.exists && Array.isArray(cfg.data().elenco) ? cfg.data().elenco : LOCALITA_DEFAULT;
  for (const loc of elenco) {
    const dati = await scaricaPrevisione(loc.lat, loc.lon, loc.id);
    await pausa(300);
    await db.doc("previsioni/" + loc.id).set({
      nome: loc.nome, lat: loc.lat, lon: loc.lon, ...dati,
      aggiornato: FieldValue.serverTimestamp(), fonte: FONTE_PREVISIONI,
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
  {
    schedule: "every 5 minutes", timeZone: "Europe/Rome", secrets: [MNW_TOKEN],
    timeoutSeconds: 120, retryCount: 0, maxInstances: 1,
    cpu: "gcf_gen1", memory: "256MiB",           // lavoro leggero: CPU frazionaria, entro la quota gratuita
  },
  async () => {
    await prova("stazioni", () => aggiornaStazioni({ origine: "cron" }));
    await prova("radar", aggiornaRadar);
  }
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
    // Stesso limite del cron (3 richieste ogni 5 minuti): se la finestra è già usata, le stazioni si saltano.
    stazioni: await prova("stazioni", () => aggiornaStazioni({ origine: "manuale" })),
    radar: await prova("radar", aggiornaRadar),
    previsioni: await prova("previsioni", aggiornaPrevisioni),
  };
});

// ---------------- Previsioni per qualunque località (utenti abilitati) ----------------
// Il browser non chiama Open-Meteo direttamente: passa da queste funzioni, che controllano l'utente.
// Ogni ricerca costa 1 chiamata di geocodifica; ogni previsione 3 chiamate (limite Open-Meteo: 10.000/giorno).
async function utenteAbilitato(req) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Accesso richiesto.");
  const u = await db.doc("utenti/" + req.auth.uid).get();
  if (!u.exists) throw new HttpsError("permission-denied", "Account non abilitato.");
}

// Tetto giornaliero per utente: protegge la quota di Open-Meteo e i costi da usi anomali.
// Contatori in sistema/uso-{uid} (non leggibile né scrivibile dal browser), azzerati ogni giorno.
const LIMITI_GIORNALIERI = { ricerche: 200, previsioni: 100 };
async function contaUso(uid, tipo) {
  const ref = db.doc("sistema/uso-" + uid);
  const oggi = new Date().toISOString().slice(0, 10);
  await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    const st = d.exists && d.data().giorno === oggi ? d.data() : { giorno: oggi };
    const n = (st[tipo] || 0) + 1;
    if (n > LIMITI_GIORNALIERI[tipo]) {
      throw new HttpsError("resource-exhausted", "Limite giornaliero raggiunto (" + LIMITI_GIORNALIERI[tipo] + " " + tipo + "). Riprova domani.");
    }
    tx.set(ref, { ...st, [tipo]: n });
  });
}

exports.cercaLocalita = onCall({ timeoutSeconds: 30 }, async (req) => {
  await utenteAbilitato(req);
  const nome = String((req.data && req.data.nome) || "").trim();
  if (nome.length < 2 || nome.length > 80) throw new HttpsError("invalid-argument", "Scrivi da 2 a 80 caratteri.");
  await contaUso(req.auth.uid, "ricerche");
  const url = "https://geocoding-api.open-meteo.com/v1/search?count=8&language=it&format=json&name=" + encodeURIComponent(nome);
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new HttpsError("unavailable", "Servizio di ricerca non raggiungibile (HTTP " + r.status + ").");
  const j = await r.json();
  return (j.results || []).map((x) => ({
    nome: x.name, lat: x.latitude, lon: x.longitude,
    zona: [x.admin2, x.admin1, x.country].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", "),
    quota: x.elevation ?? null,
  }));
});

exports.previsioneLocalita = onCall({ timeoutSeconds: 60 }, async (req) => {
  await utenteAbilitato(req);
  const lat = Number(req.data && req.data.lat), lon = Number(req.data && req.data.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new HttpsError("invalid-argument", "Coordinate non valide.");
  }
  const nome = String((req.data && req.data.nome) || "").slice(0, 80) || lat.toFixed(2) + ", " + lon.toFixed(2);
  await contaUso(req.auth.uid, "previsioni");
  try {
    const dati = await scaricaPrevisione(lat, lon, nome);
    return { nome, lat, lon, ...dati, aggiornatoIso: new Date().toISOString(), fonte: FONTE_PREVISIONI };
  } catch (e) {
    logger.warn("previsioneLocalita " + nome + ": " + e.message);
    throw new HttpsError("unavailable", "Previsione non disponibile in questo momento: " + e.message);
  }
});

