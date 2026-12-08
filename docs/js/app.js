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
// Località fisse: documenti previsioni/{id} (aggiornati ogni 3 ore dalle funzioni).
// Località cercate: calcolate al momento dalla funzione previsioneLocalita; le ultime 6 restano
// nel menu su questo dispositivo (localStorage, solo come comodità).
let localitaFisse = [];
const CHIAVE_RECENTI = "italmeteo-localita-recenti";
// L'elenco vive in memoria (recentiMem) e, quando possibile, anche nel browser: se il browser non
// permette di salvare (es. navigazione privata) il menu resta comunque coerente durante la sessione.
let recentiMem = null;
function leggiRecenti() {
  if (recentiMem) return recentiMem;
  try { const v = JSON.parse(localStorage.getItem(CHIAVE_RECENTI) || "[]"); recentiMem = Array.isArray(v) ? v : []; }
  catch { recentiMem = []; }
  return recentiMem;
}
function salvaRecente(loc) {
  recentiMem = [loc, ...leggiRecenti().filter((x) => !(Math.abs(x.lat - loc.lat) < 1e-4 && Math.abs(x.lon - loc.lon) < 1e-4))].slice(0, 6);
  try { localStorage.setItem(CHIAVE_RECENTI, JSON.stringify(recentiMem)); } catch { /* resta solo in memoria */ }
}

function riempiMenuLocalita(selezionata) {
  const sel = $("selLocalita");
  sel.innerHTML = "";
  const gruppo = (titolo) => { const g = document.createElement("optgroup"); g.label = titolo; sel.appendChild(g); return g; };
  const opzione = (g, valore, testo) => { const o = document.createElement("option"); o.value = valore; o.textContent = testo; g.appendChild(o); };
  if (localitaFisse.length) {
    const g = gruppo("Aggiornate ogni 3 ore");
    localitaFisse.forEach((l) => opzione(g, "f:" + l.id, l.nome));
  }
  const recenti = leggiRecenti();
  if (recenti.length) {
    const g = gruppo("Cercate di recente");
    recenti.forEach((l, i) => opzione(g, "r:" + i, l.nome + (l.zona ? " · " + l.zona.split(",")[0] : "")));
  }
  if (selezionata) sel.value = selezionata;
}

async function caricaElencoLocalita() {
  const snap = await getDocs(collection(db, "previsioni"));
  localitaFisse = snap.docs.map((d) => ({ id: d.id, nome: d.data().nome })).sort((a, b) => a.nome.localeCompare(b.nome));
  riempiMenuLocalita();
  if ($("selLocalita").options.length) scegliLocalita($("selLocalita").value);
}

function scegliLocalita(valore) {
  if (valore.startsWith("f:")) return mostraPrevisione(valore.slice(2));
  const loc = leggiRecenti()[Number(valore.slice(2))];
  if (loc) return mostraPrevisioneLibera(loc);
}

// Ogni richiesta di previsione riceve un numero: si disegna solo la risposta dell'ultima richiesta,
// così una risposta lenta non sovrascrive la località scelta dopo.
let richiestaPrev = 0;

async function mostraPrevisione(id) {
  const mia = ++richiestaPrev;
  const snap = await getDoc(doc(db, "previsioni", id));
  if (mia !== richiestaPrev || !snap.exists()) return;
  const d = snap.data();
  $("aggPrev").textContent = "Aggiornato: " + (d.aggiornato ? d.aggiornato.toDate().toLocaleString("it-IT") : "–") + " · " + d.fonte;
  ultimaPrevisione = d;
  disegnaPrevisione(d, giorniPrev);
}

// Previsione calcolata al momento per una località qualsiasi
async function mostraPrevisioneLibera(loc) {
  const stato = $("statoCerca");
  stato.classList.remove("errore-cerca");
  stato.textContent = "Calcolo la previsione per " + loc.nome + "…";
  const mia = ++richiestaPrev;
  try {
    const r = await httpsCallable(funzioni, "previsioneLocalita")({ lat: loc.lat, lon: loc.lon, nome: loc.nome });
    if (mia !== richiestaPrev) return;             // nel frattempo è stata scelta un'altra località
    const d = r.data;
    stato.textContent = "";
    $("aggPrev").textContent = "Calcolata alle " + new Date(d.aggiornatoIso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) +
      " per " + d.nome + (loc.zona ? " (" + loc.zona + ")" : "") + " · " + d.fonte;
    ultimaPrevisione = d;
    disegnaPrevisione(d, giorniPrev);
  } catch (e) {
    if (mia !== richiestaPrev) return;
    stato.classList.add("errore-cerca");
    stato.textContent = "Previsione non disponibile: " + e.message;
  }
}

// Ricerca per nome (geocodifica Open-Meteo tramite la funzione cercaLocalita)
$("formCerca").onsubmit = async (ev) => {
  ev.preventDefault();
  const nome = $("cercaLocalita").value.trim();
  const stato = $("statoCerca"), lista = $("risultatiCerca");
  stato.classList.remove("errore-cerca");
  lista.hidden = true; lista.innerHTML = "";
  if (nome.length < 2) { stato.textContent = "Scrivi almeno 2 lettere."; return; }
  stato.textContent = "Cerco «" + nome + "»…";
  $("btnCerca").disabled = true;
  try {
    const r = await httpsCallable(funzioni, "cercaLocalita")({ nome });
    const risultati = r.data || [];
    if (!risultati.length) { stato.textContent = "Nessuna località trovata con questo nome."; return; }
    stato.textContent = "Scegli la località:";
    risultati.forEach((l) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = l.nome;
      const dett = document.createElement("span");
      dett.textContent = [l.zona, l.quota !== null && l.quota !== undefined ? Math.round(l.quota) + " m" : null].filter(Boolean).join(" · ");
      b.appendChild(dett);
      b.onclick = () => {
        lista.hidden = true; lista.innerHTML = "";
        $("cercaLocalita").value = "";
        salvaRecente(l);
        riempiMenuLocalita("r:0");
        mostraPrevisioneLibera(l);
      };
      li.appendChild(b);
      lista.appendChild(li);
    });
    lista.hidden = false;
  } catch (e) {
    stato.classList.add("errore-cerca");
    stato.textContent = "Ricerca non riuscita: " + e.message;
  } finally {
    $("btnCerca").disabled = false;
  }
};
// Periodo: 3 o 10 giorni
document.querySelectorAll(".segmenti button").forEach((b) => {
  b.onclick = () => {
    giorniPrev = Number(b.dataset.giorni);
    document.querySelectorAll(".segmenti button").forEach((x) => x.classList.toggle("attiva", x === b));
    if (ultimaPrevisione) disegnaPrevisione(ultimaPrevisione, giorniPrev);
  };
});
$("selLocalita").onchange = () => scegliLocalita($("selLocalita").value);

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

// ---------------- Service worker e avviso di nuova versione ----------------
// Quando viene pubblicata una versione nuova (CACHE diverso in sw.js), il nuovo service worker prende
// il controllo e qui compare l'avviso «È disponibile una nuova versione» con il pulsante Aggiorna.
if ("serviceWorker" in navigator) {
  const giaControllata = !!navigator.serviceWorker.controller;   // alla prima installazione niente avviso
  navigator.serviceWorker.register("sw.js").then((reg) => {
    // controlla se c'è una versione nuova anche quando si torna sull'app (es. app installata sul telefono)
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  }).catch((e) => console.warn("Service worker non registrato:", e));
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (giaControllata) $("avvisoVersione").hidden = false;
  });
  $("btnRicarica").onclick = () => location.reload();
}
