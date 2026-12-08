// previsioni.js — grafici di confronto ECMWF / GFS con Chart.js (stile «Bollettino»)
import { serieAllineate, serieStazione, eNotte, finestra, nomeGiorno, giornaliero, massimo, minimo, somma, oraRoma, pioggiaOraria } from "./util.js";

const COLORI = { ecmwf: "#1F5FA8", gfs: "#D9622B" };
const NOTTE = "#E4E9F0", SEPARATORE = "#8D9AAB", ORA = "#0F1B2D", SOTTOZERO = "rgba(186, 214, 247, 0.55)";
let grafici = {};

if (window.Chart) {
  Chart.defaults.font.family = "Inter, system-ui, sans-serif";
  Chart.defaults.font.size = 12;
  Chart.defaults.color = "#4A5668";
}

// Disegna sotto le linee: notti ombreggiate, zona sotto zero, separatori dei giorni, linea «ora»
const sfondo = {
  id: "sfondo",
  beforeDatasetsDraw(chart, _args, o) {
    if (!o || !o.notti) return;
    const { ctx, chartArea: a, scales: { x, y } } = chart;
    const n = o.notti.length;
    if (!n) return;
    const passo = n > 1 ? x.getPixelForValue(1) - x.getPixelForValue(0) : a.width;
    ctx.save();
    ctx.fillStyle = NOTTE;
    o.notti.forEach((notte, i) => {
      if (notte) ctx.fillRect(x.getPixelForValue(i) - passo / 2, a.top, passo + 0.5, a.bottom - a.top);
    });
    if (o.zero && y.min < 0) {
      const y0 = Math.max(a.top, Math.min(a.bottom, y.getPixelForValue(0)));
      ctx.fillStyle = SOTTOZERO;
      ctx.fillRect(a.left, y0, a.right - a.left, a.bottom - y0);
      ctx.strokeStyle = "#16467D"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(a.left, y0); ctx.lineTo(a.right, y0); ctx.stroke();
    }
    ctx.strokeStyle = SEPARATORE; ctx.lineWidth = 1;
    o.separatori.forEach((i) => {
      const px = Math.round(x.getPixelForValue(i) - passo / 2) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke();
    });
    if (o.ora >= 0) {
      const px = x.getPixelForValue(o.ora);
      ctx.strokeStyle = ORA; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ORA; ctx.font = "600 11px Inter, sans-serif";
      ctx.fillText("ora", Math.min(px + 4, a.right - 20), a.top + 11);
    }
    ctx.restore();
  },
};

function nuovoGrafico(id, config) {
  const el = document.getElementById(id);
  if (!el) return;
  if (grafici[id]) grafici[id].destroy();          // evita grafici sovrapposti
  config.plugins = [sfondo];
  grafici[id] = new Chart(el, config);
}

function opzioni(asse, unita, extra = {}) {
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    layout: { padding: { right: 4 } },
    plugins: {
      legend: { display: false },
      sfondo: { ...asse, ...extra },
      tooltip: {
        backgroundColor: "#0F1B2D", padding: 10, cornerRadius: 10, boxPadding: 4, usePointStyle: true,
        titleFont: { weight: "600" },
        callbacks: {
          title: (it) => it.length ? asse.titoli[it[0].dataIndex] : "",
          label: (c) => " " + c.dataset.label + ": " + (c.parsed.y === null ? "–" : c.parsed.y.toFixed(1).replace(".", ",") + " " + unita),
        },
      },
    },
    scales: {
      x: {
        grid: { display: false }, border: { color: "#C9D3DF" },
        ticks: {
          autoSkip: false, maxRotation: 0, font: { weight: "600" }, color: "#2B3A4F",
          callback: (_v, i) => asse.etichette[i] || "",
        },
      },
      y: {
        grid: { color: "#E1E6ED" }, border: { display: false },
        ticks: { maxTicksLimit: 6, padding: 6 },
        ...(extra.y || {}),
      },
    },
  };
}

function linea(etichetta, dati, colore, tratteggio = false) {
  return {
    label: etichetta, data: dati, borderColor: colore, backgroundColor: colore,
    borderWidth: tratteggio ? 1.8 : 2.5, pointRadius: 0, pointHoverRadius: 4, borderDash: tratteggio ? [5, 4] : [],
    spanGaps: true, tension: 0.25,
  };
}

const gradi = (v) => (v === null ? "–" : Math.round(v) + "°");
const numero = (v, dec = 0) => (v === null ? "–" : v.toFixed(dec).replace(".", ","));

// doc: documento previsioni/{località}; giorni: 3 oppure 10
export function disegnaPrevisione(doc, giorni = 3) {
  const tempi = (doc.ecmwf && doc.ecmwf.time) || (doc.gfs && doc.gfs.time) || [];
  const adesso = oraRoma();
  const f = finestra(tempi, giorni, adesso);
  const t = tempi.slice(f.inizio, f.fine);
  const taglia = (s) => ({ ecmwf: s.ecmwf.slice(f.inizio, f.fine), gfs: s.gfs.slice(f.inizio, f.fine) });
  // pioggia oraria (pioggia + rovesci) aggiunta a ciascun modello come serie "_pioggia"
  const conPioggia = (m) => (m && m.time ? { ...m, _pioggia: m.time.map((_, i) => pioggiaOraria(m, i)) } : m);
  const ec = conPioggia(doc.ecmwf), gf = conPioggia(doc.gfs);
  const serie = (v) => taglia(serieAllineate(ec, gf, v));

  // asse dei tempi comune: nome del giorno a mezzogiorno, separatori a mezzanotte
  const asse = {
    etichette: t.map((x) => (x.slice(11, 13) === "12" ? nomeGiorno(x) : "")),
    titoli: t.map((x) => { const [g, n] = nomeGiorno(x); return g + " " + n + ", " + x.slice(11, 16); }),
    notti: t.map((x) => eNotte(x, doc.lat, doc.lon)),
    separatori: t.map((x, i) => (i > 0 && x.slice(11, 13) === "00" ? i : -1)).filter((i) => i > 0),
    ora: f.ora >= f.inizio && f.ora < f.fine ? f.ora - f.inizio : -1,
  };
  const etichette = t.map((x) => x);

  // ---- riepilogo in alto e giorni ----
  const ge = giornaliero(doc.ecmwf), gg = giornaliero(doc.gfs);
  const oggi = adesso.slice(0, 10);
  const domani = Object.keys(ge).sort().find((g) => g > oggi);
  const tAdesso = serie("temperature_2m");
  const iOra = asse.ora;
  const valoreOra = iOra >= 0 ? (tAdesso.ecmwf[iOra] ?? tAdesso.gfs[iOra]) : null;
  scrivi("rLuogo", doc.nome + " · adesso");
  scrivi("rAdesso", gradi(valoreOra));
  scrivi("rEcmwf", ge[oggi] ? gradi(ge[oggi].max) + " / " + gradi(ge[oggi].min) : "–");
  scrivi("rGfs", gg[oggi] ? gradi(gg[oggi].max) + " / " + gradi(gg[oggi].min) : "–");
  scrivi("rEcmwfP", ge[oggi] ? "pioggia " + numero(ge[oggi].pioggia) + " mm" : "");
  scrivi("rGfsP", gg[oggi] ? "pioggia " + numero(gg[oggi].pioggia) + " mm" : "");
  const strip = document.getElementById("giorni");
  if (strip) {
    strip.innerHTML = "";
    Object.keys(ge).sort().filter((g) => g >= oggi).slice(0, 10).forEach((g) => {
      const d = ge[g];
      const el = document.createElement("div");
      el.className = "giorno" + (g === oggi ? " oggi" : "");
      const [nome, num] = nomeGiorno(g);
      el.innerHTML = `<span class="g">${g === oggi ? "oggi" : nome + " " + num}</span>` +
        `<span class="max">${gradi(d.max)}</span><span class="min">${gradi(d.min)}</span>` +
        `<span class="mm">${d.pioggia >= 0.5 ? numero(d.pioggia) + " mm" : "—"}</span>` +
        (d.neve >= 0.5 ? `<span class="neve">neve ${numero(d.neve)} cm</span>` : "");
      strip.appendChild(el);
    });
  }

  // ---- 1. temperatura a 2 m ----
  nuovoGrafico("gTemp", { type: "line", options: opzioni(asse, "°C"),
    data: { labels: etichette, datasets: [linea("ECMWF", tAdesso.ecmwf, COLORI.ecmwf), linea("GFS", tAdesso.gfs, COLORI.gfs)] } });
  scrivi("sTemp", domani && ge[domani] && gg[domani]
    ? "Massima di domani: " + gradi(ge[domani].max) + " (ECMWF) · " + gradi(gg[domani].max) + " (GFS)" : "");

  // ---- 2. temperatura a 850 hPa ----
  const t850 = serie("temperature_850hPa");
  const c850 = t850.ecmwf.some((v) => v !== null) || t850.gfs.some((v) => v !== null);
  const min850 = minimo([...t850.ecmwf, ...t850.gfs]), max850 = massimo([...t850.ecmwf, ...t850.gfs]);
  nuovoGrafico("gT850", { type: "line",
    options: opzioni(asse, "°C", { zero: true, y: c850 ? { suggestedMin: Math.min(-2, Math.floor((min850 ?? 0) - 1)), suggestedMax: Math.max(2, Math.ceil((max850 ?? 0) + 1)) } : {} }),
    data: { labels: etichette, datasets: [linea("ECMWF", t850.ecmwf, COLORI.ecmwf), linea("GFS", t850.gfs, COLORI.gfs)] } });
  scrivi("sT850", c850
    ? "Minima nel periodo: " + gradi(minimo(t850.ecmwf)) + " (ECMWF) · " + gradi(minimo(t850.gfs)) + " (GFS)."
    : "Dato in arrivo con il prossimo aggiornamento delle previsioni (ogni 3 ore).");

  // ---- 3. pioggia (pioggia + rovesci) ----
  const pr = serie("_pioggia");
  nuovoGrafico("gPioggia", { type: "bar", options: opzioni(asse, "mm/h", { y: { beginAtZero: true, suggestedMax: 2 } }),
    data: { labels: etichette, datasets: [
      { label: "ECMWF", data: pr.ecmwf, backgroundColor: COLORI.ecmwf, barPercentage: 1, categoryPercentage: 0.9, borderRadius: 1 },
      { label: "GFS", data: pr.gfs, backgroundColor: COLORI.gfs, barPercentage: 1, categoryPercentage: 0.9, borderRadius: 1 }] } });
  scrivi("sPioggia", "Totale in " + giorni + " giorni: " + numero(somma(pr.ecmwf)) + " mm (ECMWF) · " + numero(somma(pr.gfs)) + " mm (GFS)");

  // ---- 4. neve fresca (cm): barre orarie e linea dell'accumulo ----
  const ne = serie("snowfall");
  const cNeve = ne.ecmwf.some((v) => v !== null) || ne.gfs.some((v) => v !== null);
  const cumulata = (v) => { let t = 0; return v.map((x) => (t += x || 0)); };
  const totNeve = Math.max(somma(ne.ecmwf), somma(ne.gfs));
  const opzNeve = opzioni(asse, "cm", { y: { beginAtZero: true, suggestedMax: 1 } });
  opzNeve.scales.y2 = { position: "right", beginAtZero: true, suggestedMax: Math.max(2, Math.ceil(totNeve)),
    grid: { drawOnChartArea: false }, border: { display: false }, ticks: { maxTicksLimit: 4, padding: 2 } };
  nuovoGrafico("gNeve", { type: "bar", options: opzNeve,
    data: { labels: etichette, datasets: [
      { label: "ECMWF", data: ne.ecmwf, backgroundColor: COLORI.ecmwf, barPercentage: 1, categoryPercentage: 0.9, borderRadius: 1 },
      { label: "GFS", data: ne.gfs, backgroundColor: COLORI.gfs, barPercentage: 1, categoryPercentage: 0.9, borderRadius: 1 },
      { ...linea("ECMWF totale", cumulata(ne.ecmwf), COLORI.ecmwf), type: "line", yAxisID: "y2", tension: 0 },
      { ...linea("GFS totale", cumulata(ne.gfs), COLORI.gfs), type: "line", yAxisID: "y2", tension: 0 }] } });
  scrivi("sNeve", !cNeve ? "Dato in arrivo con il prossimo aggiornamento delle previsioni (ogni 3 ore)."
    : totNeve < 0.1 ? "Nessuna nevicata prevista in " + giorni + " giorni."
    : "Totale in " + giorni + " giorni: " + numero(somma(ne.ecmwf), 1) + " cm (ECMWF) · " + numero(somma(ne.gfs), 1) + " cm (GFS)");

  // ---- 5. vento e raffiche ----
  const ve = serie("wind_speed_10m"), ra = serie("wind_gusts_10m");
  nuovoGrafico("gVento", { type: "line", options: opzioni(asse, "km/h", { y: { beginAtZero: true } }),
    data: { labels: etichette, datasets: [
      linea("ECMWF vento", ve.ecmwf, COLORI.ecmwf), linea("GFS vento", ve.gfs, COLORI.gfs),
      linea("ECMWF raffica", ra.ecmwf, COLORI.ecmwf, true), linea("GFS raffica", ra.gfs, COLORI.gfs, true)] } });
  scrivi("sVento", "Raffica massima: " + numero(massimo(ra.ecmwf)) + " km/h (ECMWF) · " + numero(massimo(ra.gfs)) + " km/h (GFS)");

  // ---- 6. pressione ----
  const pa = serie("pressure_msl");
  nuovoGrafico("gPress", { type: "line", options: opzioni(asse, "hPa"),
    data: { labels: etichette, datasets: [linea("ECMWF", pa.ecmwf, COLORI.ecmwf), linea("GFS", pa.gfs, COLORI.gfs)] } });
  const valide = pa.ecmwf.filter((v) => v !== null);
  const delta = valide.length > 1 ? valide[valide.length - 1] - valide[0] : 0;
  scrivi("sPress", Math.abs(delta) < 3 ? "Andamento: stabile nel periodo (ECMWF)"
    : "Andamento: " + (delta < 0 ? "in calo" : "in aumento") + " di " + numero(Math.abs(delta)) + " hPa nel periodo (ECMWF)");
}

function scrivi(id, testo) { const el = document.getElementById(id); if (el) el.textContent = testo; }

// Grafico delle ultime 48 ore di una stazione (temperatura e umidità)
// Grafici delle ultime 48 ore di una stazione: temperatura e umidità, vento e raffica, pressione, pioggia
export function disegnaStoricoStazione(istantanee, stazione) {
  const g = (v) => serieStazione(istantanee, stazione.codice, v).map((p) => p.y);
  const punti = serieStazione(istantanee, stazione.codice, "t");      // un punto per ogni istantanea oraria
  const locali = punti.map((p) => oraRoma(new Date(p.x)));
  const asse = {
    // nome del giorno a mezzogiorno, separatori a mezzanotte, notti ombreggiate (come nelle previsioni)
    etichette: locali.map((x) => (x.slice(11, 13) === "12" ? nomeGiorno(x) : "")),
    titoli: punti.map((p) => new Date(p.x).toLocaleString("it-IT", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })),
    notti: stazione.lat !== null && stazione.lat !== undefined ? locali.map((x) => eNotte(x, stazione.lat, stazione.lon)) : [],
    separatori: locali.map((x, i) => (i > 0 && x.slice(11, 13) === "00" ? i : -1)).filter((i) => i > 0),
    ora: -1,
  };
  const etichette = asse.titoli;
  const conDati = (v) => v.some((x) => x !== null && x !== undefined);
  const nota = (id, ...serie) => scrivi(id, serie.some(conDati) ? "" : "Nessun dato registrato per questa grandezza nelle ultime 48 ore.");
  // legenda con campioni di linea (piena / tratteggiata), non pallini: si distinguono vento e raffica
  const legenda = { display: true, position: "bottom", labels: { usePointStyle: false, boxWidth: 22, boxHeight: 3 } };

  // 1. temperatura e umidità (due scale)
  const t = g("t"), ur = g("ur");
  const o1 = opzioni(asse, "");
  o1.plugins.legend = legenda;
  o1.plugins.tooltip.callbacks.label = (c) => " " + c.dataset.label + ": " + (c.parsed.y === null ? "–" : c.parsed.y.toFixed(1).replace(".", ","));
  o1.scales.y.title = { display: true, text: "°C" };
  o1.scales.y2 = { position: "right", min: 0, max: 100, grid: { drawOnChartArea: false }, border: { display: false }, title: { display: true, text: "%" } };
  nuovoGrafico("gStazione", { type: "line", options: o1,
    data: { labels: etichette, datasets: [
      linea("Temperatura (°C)", t, "#C2410C"),
      { ...linea("Umidità (%)", ur, COLORI.ecmwf), yAxisID: "y2" }] } });
  nota("nStazioneT", t, ur);

  // 2. vento medio e raffica
  const ve = g("vento"), ra = g("raffica");
  const o2 = opzioni(asse, "km/h", { y: { beginAtZero: true } });
  o2.plugins.legend = legenda;
  nuovoGrafico("gStazioneVento", { type: "line", options: o2,
    data: { labels: etichette, datasets: [linea("Vento medio", ve, "#0F766E"), linea("Raffica", ra, "#0F766E", true)] } });
  nota("nStazioneVento", ve, ra);

  // 3. pressione al livello del mare
  const pr = g("p");
  nuovoGrafico("gStazionePress", { type: "line", options: opzioni(asse, "hPa"),
    data: { labels: etichette, datasets: [linea("Pressione", pr, "#5B3FA0")] } });
  nota("nStazionePress", pr);

  // 4. pioggia: intensità (barre) e pioggia caduta da mezzanotte (linea, scala a destra)
  const it = g("intensita"), pg = g("pioggia");
  const o4 = opzioni(asse, "", { y: { beginAtZero: true, suggestedMax: 2 } });
  o4.plugins.legend = legenda;
  o4.plugins.tooltip.callbacks.label = (c) => " " + c.dataset.label + ": " + (c.parsed.y === null ? "–" : c.parsed.y.toFixed(1).replace(".", ",")) + (c.dataset.yAxisID === "y2" ? " mm" : " mm/h");
  o4.scales.y.title = { display: true, text: "mm/h" };
  o4.scales.y2 = { position: "right", beginAtZero: true, suggestedMax: 5, grid: { drawOnChartArea: false }, border: { display: false }, title: { display: true, text: "mm" } };
  nuovoGrafico("gStazionePioggia", { type: "bar", options: o4,
    data: { labels: etichette, datasets: [
      { label: "Intensità", data: it, backgroundColor: COLORI.ecmwf, barPercentage: 1, categoryPercentage: 0.9 },
      { ...linea("Caduta da mezzanotte", pg, "#16467D"), type: "line", yAxisID: "y2", tension: 0 }] } });
  nota("nStazionePioggia", it, pg);
}
