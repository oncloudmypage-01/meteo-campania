// app.js — avvio, accesso, schede e collegamento ai dati Firestore
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, sendPasswordResetEmail, onAuthStateChanged, signOut, connectAuthEmulator }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocs, collection, query, where, orderBy, onSnapshot, Timestamp, connectFirestoreEmulator }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { getFunctions, httpsCallable, connectFunctionsEmulator }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-functions.js";
import { firebaseConfig, REGIONE_FUNZIONI } from "./config.js";
import { creaMappa, disegnaStazioni, mostraRadar, impostaOraRadar, animaRadar, aggiornaLegenda } from "./mappa.js";
import { disegnaPrevisione, disegnaStoricoStazione } from "./previsioni.js";
import { compilaCartaStazione } from "./stazione.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const funzioni = getFunctions(app, REGIONE_FUNZIONI);

// In locale, con ?emu nell'indirizzo, si usano gli emulatori invece del cloud
if (location.hostname === "localhost" && location.search.includes("emu")) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectFunctionsEmulator(funzioni, "127.0.0.1", 5001);
}

const $ = (id) => document.getElementById(id);
let ascolti = [];                 // funzioni per interrompere gli ascolti attivi
let ultimeStazioni = {};
let framesRadar = [];
let mappaCreata = false;
let grandezza = "t";              // grandezza mostrata sulla mappa
let giorniPrev = 3;               // periodo delle previsioni: 3 o 10 giorni
let ultimaPrevisione = null;

// ---------------- Accesso ----------------
$("formAccesso").onsubmit = async (ev) => {
  ev.preventDefault();
  $("msgAccesso").textContent = "";
  try { await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value); }
  catch (e) { $("msgAccesso").textContent = "Accesso non riuscito (" + e.code + ")"; }
};
$("btnRecupera").onclick = async () => {
  const email = $("email").value.trim();
  if (!email) { $("msgAccesso").textContent = "Scrivi prima la tua email."; return; }
  try { await sendPasswordResetEmail(auth, email); $("msgAccesso").textContent = "Email di reimpostazione inviata."; }
  catch (e) { $("msgAccesso").textContent = "Errore: " + e.code; }
};
$("btnEsci").onclick = () => signOut(auth);

onAuthStateChanged(auth, async (user) => {
  try {
    ascolti.forEach((stop) => stop()); ascolti = [];
    $("btnEsci").hidden = !user;
    document.body.classList.toggle("fuori", !user);
    if (!user) { $("accesso").hidden = false; $("app").hidden = true; return; }
    const profilo = await getDoc(doc(db, "utenti", user.uid));
    if (!profilo.exists()) {                       // account non abilitato dall'amministratore
      $("msgAccesso").textContent = "Account non abilitato. Contatta l'amministratore.";
      document.body.classList.add("fuori");
      await signOut(auth); return;
    }
    $("accesso").hidden = true; $("app").hidden = false;
    $("pannelloAdmin").hidden = profilo.data().ruolo !== "admin";
    avviaApp();
  } catch (e) {
    console.error(e);
    $("msgAccesso").textContent = "Errore di avvio: " + e.message;
  } finally {
    $("caricamento").hidden = true;                // SEMPRE, anche in caso di errore
  }
});

// ---------------- Avvio dopo l'accesso ----------------
function avviaApp() {
  if (!mappaCreata) { creaMappa("mappa"); mappaCreata = true; aggiornaLegenda(grandezza); }

  // Stazioni in tempo reale: un solo documento con tutte le stazioni
  ascolti.push(onSnapshot(doc(db, "realtime", "campania"), (snap) => {
    if (!snap.exists()) { $("statoDati").textContent = "Nessun dato ancora"; return; }
    const d = snap.data();
    ultimeStazioni = d.stazioni || {};
    const agg = d.aggiornato ? d.aggiornato.toDate().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) : "–";
    $("statoDati").textContent = d.n + " stazioni · aggiornato alle " + agg;
    disegnaStazioni(ultimeStazioni, grandezza, apriStoricoStazione);
  }, (err) => { $("statoDati").textContent = "Errore dati: " + err.code; }));

  // Fotogrammi del radar
  ascolti.push(onSnapshot(doc(db, "radar", "vmi"), (snap) => {
    framesRadar = snap.exists() ? snap.data().frames || [] : [];
    $("btnAnima").disabled = framesRadar.length === 0;
    if ($("chkRadar").checked && framesRadar.length) impostaOraRadar(framesRadar[framesRadar.length - 1], $("oraRadar"));
  }));

  caricaElencoLocalita();
}

// Pulsanti della grandezza mostrata sulla mappa
document.querySelectorAll("#chipGrandezze button").forEach((b) => {
  b.onclick = () => {
    grandezza = b.dataset.g;
    document.querySelectorAll("#chipGrandezze button").forEach((x) => x.classList.toggle("attiva", x === b));
    aggiornaLegenda(grandezza);
    disegnaStazioni(ultimeStazioni, grandezza, apriStoricoStazione);
  };
});
$("chkRadar").onchange = () => {
  mostraRadar($("chkRadar").checked);
  if ($("chkRadar").checked && framesRadar.length) impostaOraRadar(framesRadar[framesRadar.length - 1], $("oraRadar"));
  else $("oraRadar").textContent = "";
};
$("btnAnima").onclick = () => {
  if (!$("chkRadar").checked) { $("chkRadar").checked = true; mostraRadar(true); }
  animaRadar(framesRadar, $("oraRadar"));
};

// ---------------- Storico di una stazione ----------------
// Carta d'identità della stazione + grafico delle ultime 48 ore
async function apriStoricoStazione(stazione) {
  compilaCartaStazione(stazione);
  $("pannelloStazione").hidden = false;
  $("btnChiudiStazione").focus();
  const da = Timestamp.fromMillis(Date.now() - 48 * 3600000);
  const q = query(collection(db, "storico"), where("ora", ">=", da), orderBy("ora"));
  const snap = await getDocs(q);
  const istantanee = snap.docs.map((d) => ({ ms: d.data().ora.toMillis(), stazioni: d.data().stazioni }));
  disegnaStoricoStazione(istantanee, stazione);
}
$("btnChiudiStazione").onclick = () => { $("pannelloStazione").hidden = true; };
// chiusura anche toccando lo sfondo scuro o con il tasto Esc
$("pannelloStazione").onclick = (e) => { if (e.target === $("pannelloStazione")) $("pannelloStazione").hidden = true; };
$("pannelloStazione").onkeydown = (e) => { if (e.key === "Escape") $("pannelloStazione").hidden = true; };

// ---------------- Previsioni ----------------
async function caricaElencoLocalita() {
  const snap = await getDocs(collection(db, "previsioni"));
  const sel = $("selLocalita");
  sel.innerHTML = "";
  snap.docs.sort((a, b) => a.data().nome.localeCompare(b.data().nome)).forEach((d) => {
    const o = document.createElement("option"); o.value = d.id; o.textContent = d.data().nome; sel.appendChild(o);
  });
  if (sel.options.length) mostraPrevisione(sel.value);
}
async function mostraPrevisione(id) {
  const snap = await getDoc(doc(db, "previsioni", id));
  if (!snap.exists()) return;
  const d = snap.data();
  $("aggPrev").textContent = "Aggiornato: " + (d.aggiornato ? d.aggiornato.toDate().toLocaleString("it-IT") : "–") + " · " + d.fonte;
  ultimaPrevisione = d;
  disegnaPrevisione(d, giorniPrev);
}
// Periodo: 3 o 10 giorni
document.querySelectorAll(".segmenti button").forEach((b) => {
  b.onclick = () => {
    giorniPrev = Number(b.dataset.giorni);
    document.querySelectorAll(".segmenti button").forEach((x) => x.classList.toggle("attiva", x === b));
    if (ultimaPrevisione) disegnaPrevisione(ultimaPrevisione, giorniPrev);
  };
});
$("selLocalita").onchange = () => mostraPrevisione($("selLocalita").value);

// ---------------- Schede ----------------
document.querySelectorAll("nav button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("attiva", x === b));
    document.querySelectorAll(".scheda").forEach((s) => { s.hidden = s.id !== b.dataset.scheda; });
    if (b.dataset.scheda === "schedaMappa") window.dispatchEvent(new Event("resize")); // Leaflet ricalcola le dimensioni
  };
});

// ---------------- Amministrazione ----------------
$("btnAggiorna").onclick = async () => {
  $("btnAggiorna").disabled = true;
  mostraEsito({ stato: "Aggiornamento in corso…" });
  try {
    const r = await httpsCallable(funzioni, "aggiornaOra")();
    mostraEsito(r.data);
    caricaElencoLocalita();
  } catch (e) { mostraEsito({ errore: "Errore: " + e.message }); }
  finally { $("btnAggiorna").disabled = false; }
};

// Esito dell'aggiornamento manuale: una casella per ciascuna fonte
function mostraEsito(dati) {
  const box = $("esitoAggiorna");
  box.innerHTML = "";
  const nomi = { stazioni: "Stazioni", radar: "Radar", previsioni: "Previsioni", errore: "Esito", stato: "Esito" };
  for (const [chiave, valore] of Object.entries(dati || {})) {
    const testo = typeof valore === "number"
      ? (chiave === "radar" ? valore + " istanti" : chiave === "previsioni" ? valore + " località" : String(valore))
      : String(valore);
    const el = document.createElement("div");
    const problema = /errore|saltato|nessun/i.test(testo);
    el.className = "esito" + (problema ? " attenzione" : "") + (testo.length > 40 || chiave === "stato" ? " messaggio" : "");
    const titolo = document.createElement("small"); titolo.textContent = nomi[chiave] || chiave;
    const corpo = document.createElement("span"); corpo.textContent = testo;
    el.append(titolo, corpo);
    box.appendChild(el);
  }
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
