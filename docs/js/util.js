// util.js — funzioni di calcolo pure (senza Firebase né mappa): facili da collaudare

// Scale di colore per ciascuna grandezza: [minimo, massimo, unità, decimali]
export const GRANDEZZE = {
  t:       { min: -5,  max: 40,   unita: "°C",   dec: 1, nome: "Temperatura" },
  vento:   { min: 0,   max: 60,   unita: "km/h", dec: 0, nome: "Vento" },
  raffica: { min: 0,   max: 90,   unita: "km/h", dec: 0, nome: "Raffica" },
  pioggia: { min: 0,   max: 50,   unita: "mm",   dec: 1, nome: "Pioggia oggi" },
  ur:      { min: 0,   max: 100,  unita: "%",    dec: 0, nome: "Umidità" },
  p:       { min: 990, max: 1035, unita: "hPa",  dec: 1, nome: "Pressione" },
};

// Colore da blu (valori bassi) a rosso (valori alti), interpolando la tonalità HSL.
// Toni chiari: il testo scuro sopra resta sempre leggibile.
export function colore(valore, min, max) {
  if (valore === null || valore === undefined || Number.isNaN(valore)) return "#cccccc";
  const x = Math.min(1, Math.max(0, (valore - min) / (max - min)));
  const tonalita = Math.round(230 * (1 - x));       // 230 = blu, 0 = rosso
  return `hsl(${tonalita}, 80%, 72%)`;
}

// Sfumatura CSS della scala di colore (per la legenda della mappa)
export function sfumatura(min, max) {
  const passi = [0, 0.25, 0.5, 0.75, 1].map((f) => colore(min + f * (max - min), min, max) + " " + f * 100 + "%");
  return "linear-gradient(90deg, " + passi.join(", ") + ")";
}

// Direzione del vento in gradi → punto cardinale (16 settori), es. 200 → "SSO"
export function cardinale(gradi) {
  if (gradi === null || gradi === undefined || Number.isNaN(Number(gradi))) return "";
  const nomi = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
  return nomi[Math.round(((Number(gradi) % 360) + 360) % 360 / 22.5) % 16];
}

export function formatta(valore, dec) {
  return valore === null || valore === undefined ? "–" : Number(valore).toFixed(dec);
}

// Una stazione è "vecchia" se il dato ha più di 90 minuti
export function datoRecente(oraUtc, adesso = Date.now()) {
  if (!oraUtc) return false;
  const t = Date.parse(String(oraUtc).replace(" ", "T") + (String(oraUtc).endsWith("Z") ? "" : "Z"));
  return !Number.isNaN(t) && adesso - t < 90 * 60000;   // ogni stazione si rilegge ogni ~55 min
}

// Allinea le serie dei due modelli sullo stesso asse dei tempi
export function serieAllineate(ecmwf, gfs, variabile) {
  const tempi = ecmwf && ecmwf.time ? ecmwf.time : (gfs && gfs.time ? gfs.time : []);
  const mappaGfs = new Map();
  if (gfs && gfs.time) gfs.time.forEach((t, i) => mappaGfs.set(t, gfs[variabile] ? gfs[variabile][i] : null));
  return {
    etichette: tempi.map((t) => t.slice(8, 10) + "/" + t.slice(5, 7) + " " + t.slice(11, 13) + ":00"),
    ecmwf: tempi.map((t, i) => (ecmwf && ecmwf[variabile] ? ecmwf[variabile][i] : null)),
    gfs: tempi.map((t) => (mappaGfs.has(t) ? mappaGfs.get(t) : null)),
  };
}

// ---------------- Previsioni: finestre, notti, riepiloghi ----------------
const GIORNI_SETT = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];

// Ora attuale a Roma nel formato delle previsioni Open-Meteo: "2026-11-30T13:00"
export function oraRoma(adesso = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(adesso).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:00`;
}

// "2026-11-30" → ["lun", "30"]
export function nomeGiorno(data) {
  const [a, m, g] = data.slice(0, 10).split("-").map(Number);
  return [GIORNI_SETT[new Date(Date.UTC(a, m - 1, g)).getUTCDay()], String(g)];
}

// Ora legale in Italia: dall'ultima domenica di marzo all'ultima di ottobre
function oraLegale(a, m, g) {
  const ultimaDomenica = (mese) => { const d = new Date(Date.UTC(a, mese, 0)); return d.getUTCDate() - d.getUTCDay(); };
  if (m < 3 || m > 10) return false;
  if (m > 3 && m < 10) return true;
  return m === 3 ? g >= ultimaDomenica(3) : g < ultimaDomenica(10);
}

// Notte sì/no per un orario locale "AAAA-MM-GGTHH:00" (sorgere e tramonto calcolati per lat/lon)
export function eNotte(t, lat, lon) {
  const [a, m, g] = t.slice(0, 10).split("-").map(Number);
  const ora = Number(t.slice(11, 13)) + 0.5;                    // metà dell'ora
  const n = Math.round((Date.UTC(a, m - 1, g) - Date.UTC(a, 0, 0)) / 86400000);
  const rad = Math.PI / 180;
  const decl = 23.44 * Math.sin(2 * Math.PI * (284 + n) / 365);
  const cosH = -Math.tan(lat * rad) * Math.tan(decl * rad);
  const H = Math.acos(Math.min(1, Math.max(-1, cosH))) / rad / 15; // ore dal mezzogiorno solare
  const B = 2 * Math.PI * (n - 81) / 364;
  const eqTempo = (9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B)) / 60;
  const mezzogiorno = 12 + (15 - lon) / 15 - eqTempo + (oraLegale(a, m, g) ? 1 : 0);
  return ora < mezzogiorno - H || ora > mezzogiorno + H;
}

// Indici della finestra mostrata: da mezzanotte di oggi per "giorni" giorni
export function finestra(tempi, giorni, adesso = oraRoma()) {
  const oggi = adesso.slice(0, 10);
  let inizio = tempi.findIndex((t) => t.startsWith(oggi));
  if (inizio < 0) inizio = 0;
  return { inizio, fine: Math.min(tempi.length, inizio + giorni * 24), ora: tempi.indexOf(adesso) };
}

// Pioggia di un'ora (mm): pioggia + rovesci; per previsioni salvate prima del 30/11/2026, precipitazione totale
export function pioggiaOraria(serie, i) {
  if (!serie) return null;
  if (serie.rain || serie.showers) {
    const r = serie.rain ? serie.rain[i] : null, s = serie.showers ? serie.showers[i] : null;
    return r === null && s === null ? null : (r || 0) + (s || 0);
  }
  return serie.precipitation ? serie.precipitation[i] : null;
}

// Valori giornalieri di un modello: { "2026-11-30": { max, min, pioggia, neve } }
export function giornaliero(serie) {
  const out = {};
  if (!serie || !serie.time) return out;
  serie.time.forEach((t, i) => {
    const g = t.slice(0, 10);
    const d = out[g] || (out[g] = { max: null, min: null, pioggia: 0, neve: 0 });
    const v = serie.temperature_2m ? serie.temperature_2m[i] : null;
    if (v !== null && v !== undefined) {
      d.max = d.max === null ? v : Math.max(d.max, v);
      d.min = d.min === null ? v : Math.min(d.min, v);
    }
    d.pioggia += pioggiaOraria(serie, i) || 0;
    const n = serie.snowfall ? serie.snowfall[i] : null;
    if (n) d.neve += n;
  });
  return out;
}

// Estremi di un elenco ignorando i valori mancanti
export function massimo(v) { const x = v.filter((n) => n !== null && n !== undefined); return x.length ? Math.max(...x) : null; }
export function minimo(v) { const x = v.filter((n) => n !== null && n !== undefined); return x.length ? Math.min(...x) : null; }
export function somma(v) { return v.reduce((s, n) => s + (n || 0), 0); }

// Serie storica di una stazione a partire dalle istantanee orarie
export function serieStazione(istantanee, codice, grandezza) {
  return istantanee
    .filter((d) => d.stazioni && d.stazioni[codice])
    .sort((a, b) => a.ms - b.ms)
    .map((d) => ({ x: d.ms, y: d.stazioni[codice][grandezza] }));
}
