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
  // Base OpenStreetMap, con colori attenuati da CSS (.leaflet-tile-pane) perché le etichette risaltino
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18, attribution: "© OpenStreetMap contributors",
  }).addTo(mappa);
  stratoStazioni = L.layerGroup().addTo(mappa);
  stratoRadar = L.tileLayer.wms("https://radar-geowebcache.protezionecivile.it/service/wms", {
    layers: "radar:vmi", format: "image/png", transparent: true, version: "1.1.1",
    tiled: true, opacity: 0.6, attribution: "Radar © Dipartimento della Protezione Civile",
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
    const m = L.marker([s.lat, s.lon], { icon: icona }).addTo(stratoStazioni);
    m.bindPopup(
      `<b>${s.nome}</b>${s.quota !== null ? " (" + s.quota + " m)" : ""}<br>` +
      `Ora dato (UTC): ${s.ora || "–"}${recente ? "" : " <i>(non recente)</i>"}<br>` +
      `T ${formatta(s.t, 1)} °C · UR ${formatta(s.ur, 0)} % · P ${formatta(s.p, 1)} hPa<br>` +
      `Vento ${formatta(s.vento, 0)} km/h (raffica ${formatta(s.raffica, 0)}) da ${formatta(s.dir, 0)}°<br>` +
      `Pioggia oggi ${formatta(s.pioggia, 1)} mm<br>` +
      `<button class="btnGrafico" data-codice="${s.codice}">Grafico delle ultime 48 ore</button>`
    );
    m.on("popupopen", (e) => {
      const b = e.popup.getElement().querySelector(".btnGrafico");
      if (b) b.onclick = () => alClickGrafico(s);
    });
  }
}

// Radar: acceso/spento
export function mostraRadar(attivo) {
  if (attivo) stratoRadar.addTo(mappa); else { fermaAnimazione(); mappa.removeLayer(stratoRadar); }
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
