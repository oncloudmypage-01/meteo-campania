// Test automatici delle regole di sicurezza Firestore (firestore.rules).
// Girano SOLO sull'emulatore locale, con un progetto fittizio "demo-…": nessun dato reale è toccato.
// Avvio (dalla cartella del progetto):  npm --prefix test-regole test
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, setLogLevel } from "firebase/firestore";

setLogLevel("silent");                      // i rifiuti attesi non devono riempire lo schermo

let amb;
const ADMIN = "uid-admin", UTENTE = "uid-utente", ESTRANEO = "uid-estraneo";   // estraneo: account senza utenti/{uid}
const DATI_METEO = ["realtime/campania", "storico/2026-11-30T12", "radar/vmi", "previsioni/napoli"];

before(async () => {
  amb = await initializeTestEnvironment({
    projectId: "demo-meteo-regole",
    firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(async () => { await amb.cleanup(); });

// Stato di partenza scritto "di nascosto" (senza regole), come farebbero l'amministratore e le Cloud Functions
beforeEach(async () => {
  await amb.clearFirestore();
  await amb.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "utenti", ADMIN), { ruolo: "admin" });
    await setDoc(doc(db, "utenti", UTENTE), { ruolo: "utente" });
    for (const p of DATI_METEO) await setDoc(doc(db, p), { prova: 1 });
    await setDoc(doc(db, "config/localita"), { elenco: [] });
    await setDoc(doc(db, "sistema/stazioni"), { cursore: 0 });
  });
});

const db = (uid) => (uid ? amb.authenticatedContext(uid) : amb.unauthenticatedContext()).firestore();

// ---------------- Dati meteo ----------------
test("chi non ha fatto l'accesso non legge i dati meteo", async () => {
  for (const p of DATI_METEO) await assertFails(getDoc(doc(db(null), p)));
});

test("un account non abilitato (senza documento utenti) non legge i dati meteo", async () => {
  for (const p of DATI_METEO) await assertFails(getDoc(doc(db(ESTRANEO), p)));
});

test("utente abilitato e amministratore leggono i dati meteo", async () => {
  for (const uid of [UTENTE, ADMIN]) for (const p of DATI_METEO) await assertSucceeds(getDoc(doc(db(uid), p)));
});

test("utente abilitato legge lo storico con la stessa interrogazione dell'app", async () => {
  await assertSucceeds(getDocs(query(collection(db(UTENTE), "storico"), where("ora", ">=", 0))));
});

test("nessuno, neanche l'amministratore, scrive o cancella i dati meteo dal browser", async () => {
  for (const uid of [null, ESTRANEO, UTENTE, ADMIN]) {
    for (const p of DATI_METEO) {
      await assertFails(setDoc(doc(db(uid), p), { falso: true }));
      await assertFails(deleteDoc(doc(db(uid), p)));
    }
  }
});

// ---------------- Profili utente ----------------
test("ognuno legge il proprio profilo, non quello degli altri", async () => {
  await assertSucceeds(getDoc(doc(db(UTENTE), "utenti", UTENTE)));
  await assertFails(getDoc(doc(db(UTENTE), "utenti", ADMIN)));
  await assertFails(getDoc(doc(db(ESTRANEO), "utenti", UTENTE)));
});

test("l'amministratore legge tutti i profili", async () => {
  await assertSucceeds(getDoc(doc(db(ADMIN), "utenti", UTENTE)));
});

test("un utente non può diventare amministratore né modificare il proprio profilo", async () => {
  await assertFails(updateDoc(doc(db(UTENTE), "utenti", UTENTE), { ruolo: "admin" }));
  await assertFails(setDoc(doc(db(UTENTE), "utenti", UTENTE), { ruolo: "admin" }));
});

test("un account non abilitato non può abilitarsi da solo", async () => {
  await assertFails(setDoc(doc(db(ESTRANEO), "utenti", ESTRANEO), { ruolo: "utente" }));
  await assertFails(setDoc(doc(db(ESTRANEO), "utenti", ESTRANEO), { ruolo: "admin" }));
});

test("l'amministratore può abilitare un nuovo utente", async () => {
  await assertSucceeds(setDoc(doc(db(ADMIN), "utenti", ESTRANEO), { ruolo: "utente" }));
});

test("nessuno può elencare tutti gli utenti, tranne l'amministratore", async () => {
  await assertFails(getDocs(collection(db(UTENTE), "utenti")));
  await assertSucceeds(getDocs(collection(db(ADMIN), "utenti")));
});

// ---------------- Configurazione ----------------
test("utente abilitato legge config ma non la modifica; l'amministratore sì", async () => {
  await assertSucceeds(getDoc(doc(db(UTENTE), "config/localita")));
  await assertFails(setDoc(doc(db(UTENTE), "config/localita"), { elenco: [] }));
  await assertFails(getDoc(doc(db(ESTRANEO), "config/localita")));
  await assertSucceeds(setDoc(doc(db(ADMIN), "config/localita"), { elenco: [] }));
});

// ---------------- Dati interni delle funzioni ----------------
test("nessuno legge o scrive sistema/stazioni (blocco e cursore delle funzioni)", async () => {
  for (const uid of [null, ESTRANEO, UTENTE, ADMIN]) {
    await assertFails(getDoc(doc(db(uid), "sistema/stazioni")));
    await assertFails(setDoc(doc(db(uid), "sistema/stazioni"), { scadenza: 0 }));
  }
});

test("una collezione non prevista dalle regole è vietata a tutti", async () => {
  for (const uid of [UTENTE, ADMIN]) {
    await assertFails(setDoc(doc(db(uid), "qualsiasi/doc"), { x: 1 }));
    await assertFails(getDoc(doc(db(uid), "qualsiasi/doc")));
  }
});
