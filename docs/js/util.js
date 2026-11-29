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

// Colore da blu (valori bassi) a rosso (valori alti), interpolando la tonalità HSL
export function colore(valore, min, max) {
  if (valore === null || valore === undefined || Number.isNaN(valore)) return "#cccccc";
  const x = Math.min(1, Math.max(0, (valore - min) / (max - min)));
  const tonalita = Math.round(240 * (1 - x));       // 240 = blu, 0 = rosso
  return `hsl(${tonalita}, 85%, 60%)`;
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

// Serie storica di una stazione a partire dalle istantanee orarie
export function serieStazione(istantanee, codice, grandezza) {
  return istantanee
    .filter((d) => d.stazioni && d.stazioni[codice])
    .sort((a, b) => a.ms - b.ms)
    .map((d) => ({ x: d.ms, y: d.stazioni[codice][grandezza] }));
}
