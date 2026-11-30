// mappa.js — mappa Leaflet: base OpenStreetMap, etichette delle stazioni, radar DPC
import { GRANDEZZE, colore, formatta, datoRecente, sfumatura } from "./util.js";

// Legenda della scala di colore della grandezza scelta
export function aggiornaLegenda(grandezza) {
  const g = GRANDEZZE[grandezza];
  document.getElementById("legendaMin").textContent = g.min + " " + g.unita;
  document.getElementById("legendaMax").textContent = g.max + " " + g.unita;
  document.getElementById("legendaBarra").style.background = sfumatura(g.min, g.max);
}

let mappa, stratoStazioni, stratoRadar, timerAnimazione = null;

export function creaMappa(idDiv) {
  mappa = L.map(idDiv).setView([40.85, 14.75], 8);           // centro sulla Campania, zoom regionale
  // Base OpenStreetMap, con colori attenuati da CSS (classe .base-osm) perché etichette e radar risaltino
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18, attribution: "© OpenStreetMap contributors", className: "base-osm",
  }).addTo(mappa);
  stratoStazioni = L.layerGroup().addTo(mappa);
  // Radar in un piano proprio sopra la cartina: colori pieni e ravvivati da CSS (classe .strato-radar)
  mappa.createPane("radar").style.zIndex = 350;
  stratoRadar = L.tileLayer.wms("https://radar-geowebcache.protezionecivile.it/service/wms", {
    layers: "radar:vmi", format: "image/png", transparent: true, version: "1.1.1",
    tiled: true, opacity: 0.9, pane: "radar", className: "strato-radar",
    attribution: "Radar © Dipartimento della Protezione Civile",
  });
  return mappa;
}

// Ridisegna le stazioni con il valore della grandezza scelta
export function disegnaStazioni(stazioni, grandezza, alClickGrafico) {
  const g = GRANDEZZE[grandezza];
  stratoStazioni.clearLayers();
  for (const s of Object.values(stazioni || {})) {
    const v = s[grandezza];
    if (v === null || v === undefined) continue;
    const recente = datoRecente(s.ora);
    const icona = L.divIcon({
      className: "etichetta",
      html: `<span style="background:${colore(v, g.min, g.max)};opacity:${recente ? 1 : 0.45}">${formatta(v, g.dec)}</span>`,
      iconSize: [0, 0],
    });
    // un tocco sull'etichetta apre la carta d'identità della stazione
    const m = L.marker([s.lat, s.lon], { icon: icona, title: s.nome, alt: s.nome, keyboard: true }).addTo(stratoStazioni);
    m.on("click", () => alClickGrafico(s));
  }
}

// Radar: acceso/spento
export function mostraRadar(attivo) {
  if (attivo) stratoRadar.addTo(mappa); else { fermaAnimazione(); mappa.removeLayer(stratoRadar); }
  mappa.getContainer().classList.toggle("radar-attivo", attivo);   // cartina in grigio: le echi risaltano
}

// Imposta un istante preciso (formato ISO, es. 2026-11-28T18:15:00.000Z)
export function impostaOraRadar(iso, etichettaEl) {
  stratoRadar.setParams({ time: iso });
  if (etichettaEl) etichettaEl.textContent = "istante " + new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}

// Animazione dei fotogrammi dell'ultima ora, poi si ferma sull'ultimo
export function animaRadar(frames, etichettaEl) {
  fermaAnimazione();
  let i = 0;
  timerAnimazione = setInterval(() => {
    impostaOraRadar(frames[i], etichettaEl);
    i++;
    if (i >= frames.length) fermaAnimazione();
  }, 1200);
}

export function fermaAnimazione() {
  if (timerAnimazione) { clearInterval(timerAnimazione); timerAnimazione = null; }
}
