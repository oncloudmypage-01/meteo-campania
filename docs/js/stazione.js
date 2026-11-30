// stazione.js — «carta d'identità» di una stazione: valori attuali, scheda tecnica, collegamento a MeteoNetwork
import { formatta, datoRecente, cardinale } from "./util.js";

const $ = (id) => document.getElementById(id);

// Data/ora dell'ultima misura, letta come UTC e mostrata nell'ora italiana
function oraMisura(ora) {
  if (!ora) return null;
  const t = Date.parse(String(ora).replace(" ", "T") + (String(ora).endsWith("Z") ? "" : "Z"));
  if (Number.isNaN(t)) return null;
  return new Date(t).toLocaleString("it-IT", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function casella(titolo, valore, unita, nota) {
  const el = document.createElement("div");
  el.className = "valore";
  const t = document.createElement("small"); t.textContent = titolo;
  const v = document.createElement("strong"); v.textContent = valore;
  if (unita && valore !== "–") { const u = document.createElement("span"); u.textContent = unita; v.appendChild(u); }
  el.append(t, v);
  if (nota) { const n = document.createElement("em"); n.textContent = nota; el.appendChild(n); }
  return el;
}

function riga(dl, termine, valore, link) {
  const dt = document.createElement("dt"); dt.textContent = termine;
  const dd = document.createElement("dd");
  if (link) { const a = document.createElement("a"); a.href = link; a.target = "_blank"; a.rel = "noopener"; a.textContent = valore; dd.appendChild(a); }
  else dd.textContent = valore;
  dl.append(dt, dd);
}

export function compilaCartaStazione(s) {
  $("titoloStazione").textContent = s.nome || s.localita || s.codice;
  const luogo = [s.localita && s.localita !== s.nome ? s.localita : null, s.prov ? "(" + s.prov + ")" : null, s.regione].filter(Boolean).join(" ");
  $("sottotitoloStazione").textContent = luogo;

  const recente = datoRecente(s.ora);
  const quando = oraMisura(s.ora);
  const stato = $("statoStazione");
  stato.textContent = quando ? (recente ? "Dato aggiornato · " : "Dato non recente · ") + quando : "Ora della misura non disponibile";
  stato.classList.toggle("vecchio", !recente);

  const valori = $("valoriStazione");
  valori.innerHTML = "";
  const dir = s.dir !== null && s.dir !== undefined ? "da " + cardinale(s.dir) + " (" + formatta(s.dir, 0) + "°)" : "";
  valori.append(
    casella("Temperatura", formatta(s.t, 1), "°C"),
    casella("Umidità", formatta(s.ur, 0), "%"),
    casella("Pressione", formatta(s.p, 1), "hPa", "al livello del mare"),
    casella("Vento", formatta(s.vento, 0), "km/h", dir),
    casella("Raffica", formatta(s.raffica, 0), "km/h"),
    casella("Pioggia oggi", formatta(s.pioggia, 1), "mm", s.intensita ? "ora " + formatta(s.intensita, 1) + " mm/h" : ""),
  );

  const dl = $("schedaStazione");
  dl.innerHTML = "";
  riga(dl, "Codice", s.codice);
  riga(dl, "Quota", s.quota !== null && s.quota !== undefined ? formatta(s.quota, 0) + " m s.l.m." : "–");
  riga(dl, "Coordinate", s.lat !== null && s.lon !== null
    ? Number(s.lat).toFixed(4) + "° N, " + Number(s.lon).toFixed(4) + "° E" + (s.coordRiserva ? " (approssimate)" : "") : "–");
  riga(dl, "Posizione", "Apri in OpenStreetMap", `https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lon}#map=14/${s.lat}/${s.lon}`);
  riga(dl, "Rete", "MeteoNetwork · dati CC BY 4.0");

  $("linkStazione").href = "https://www.meteonetwork.eu/it/weather-station/" + encodeURIComponent(s.codice);
}
