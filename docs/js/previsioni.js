// previsioni.js — grafici di confronto ECMWF / GFS con Chart.js
import { serieAllineate, serieStazione } from "./util.js";

const COLORI = { ecmwf: "#1F3A5F", gfs: "#E07B39" };
let grafici = {};

function nuovoGrafico(id, config) {
  if (grafici[id]) grafici[id].destroy();          // evita grafici sovrapposti
  grafici[id] = new Chart(document.getElementById(id), config);
}

function opzioni(titolo, unita) {
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: { title: { display: true, text: titolo }, legend: { position: "bottom" } },
    scales: { x: { ticks: { maxTicksLimit: 10 } }, y: { title: { display: true, text: unita } } },
  };
}

function linea(etichetta, dati, colore, tratteggio = false) {
  return { label: etichetta, data: dati, borderColor: colore, backgroundColor: colore,
           borderWidth: 2, pointRadius: 0, borderDash: tratteggio ? [6, 4] : [], spanGaps: true };
}

export function disegnaPrevisione(doc) {
  const tm = serieAllineate(doc.ecmwf, doc.gfs, "temperature_2m");
  nuovoGrafico("gTemp", { type: "line", options: opzioni("Temperatura a 2 m — " + doc.nome, "°C"),
    data: { labels: tm.etichette, datasets: [linea("ECMWF IFS", tm.ecmwf, COLORI.ecmwf), linea("GFS", tm.gfs, COLORI.gfs)] } });

  const pr = serieAllineate(doc.ecmwf, doc.gfs, "precipitation");
  nuovoGrafico("gPioggia", { type: "bar", options: opzioni("Precipitazione oraria", "mm/h"),
    data: { labels: pr.etichette, datasets: [
      { label: "ECMWF IFS", data: pr.ecmwf, backgroundColor: COLORI.ecmwf },
      { label: "GFS", data: pr.gfs, backgroundColor: COLORI.gfs }] } });

  const ve = serieAllineate(doc.ecmwf, doc.gfs, "wind_speed_10m");
  const ra = serieAllineate(doc.ecmwf, doc.gfs, "wind_gusts_10m");
  nuovoGrafico("gVento", { type: "line", options: opzioni("Vento medio (continuo) e raffiche (tratteggio)", "km/h"),
    data: { labels: ve.etichette, datasets: [
      linea("ECMWF vento", ve.ecmwf, COLORI.ecmwf), linea("GFS vento", ve.gfs, COLORI.gfs),
      linea("ECMWF raffica", ra.ecmwf, COLORI.ecmwf, true), linea("GFS raffica", ra.gfs, COLORI.gfs, true)] } });

  const pa = serieAllineate(doc.ecmwf, doc.gfs, "pressure_msl");
  nuovoGrafico("gPress", { type: "line", options: opzioni("Pressione al livello del mare", "hPa"),
    data: { labels: pa.etichette, datasets: [linea("ECMWF IFS", pa.ecmwf, COLORI.ecmwf), linea("GFS", pa.gfs, COLORI.gfs)] } });
}

// Grafico delle ultime 48 ore di una stazione (temperatura e umidità)
export function disegnaStoricoStazione(istantanee, stazione) {
  const t = serieStazione(istantanee, stazione.codice, "t");
  const ur = serieStazione(istantanee, stazione.codice, "ur");
  const etichette = t.map((p) => new Date(p.x).toLocaleString("it-IT", { day: "2-digit", hour: "2-digit", minute: "2-digit" }));
  const opz = opzioni(stazione.nome + " — ultime 48 ore", "°C");
  opz.scales.y2 = { position: "right", min: 0, max: 100, grid: { drawOnChartArea: false }, title: { display: true, text: "%" } };
  nuovoGrafico("gStazione", { type: "line", options: opz,
    data: { labels: etichette, datasets: [
      linea("Temperatura (°C)", t.map((p) => p.y), "#C0392B"),
      { ...linea("Umidità (%)", ur.map((p) => p.y), "#2E6DB4"), yAxisID: "y2" }] } });
}
