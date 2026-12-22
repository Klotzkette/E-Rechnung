// Lader für die Tests: holt den Rechenkern („const ERechnung“), die eingebetteten Schriften und das Farbprofil
// aus docs/index.html und stellt eine vollständige, gültige Beispieleingabe bereit.
//
// Warum so: Die Seite ist eine einzige Datei ohne Bausystem. Die Tests sollen genau den Code prüfen, der
// ausgeliefert wird – also wird er aus der Seite herausgelesen, nicht kopiert. Gebraucht wird dafür nur Node
// (ab 20), keine fremden Pakete, kein Browser.
//
// Die Datei enthält selbst keine Tests. Ältere Node-Fassungen führen sie bei „node --test test/“ trotzdem
// einmal aus; das ist harmlos, weil hier nur Funktionen bereitgestellt werden.
"use strict";
const fs = require("node:fs"), path = require("node:path");

const SEITE = path.join(__dirname, "..", "docs", "index.html");

// Fester Zeitpunkt für alle Tests (2. Dezember 2026, 10:30 Uhr Ortszeit): Kein Test darf vom heutigen Datum
// oder von der Zeitzone des Rechners abhängen. Über die Ortszeit angelegt, ist „heute“ überall der 2.12.2026.
const JETZT = new Date(2026, 11, 2, 10, 30, 0);

const BLOECKE = ["schrift-normal", "schrift-fett", "farbprofil", "sans-normal", "sans-fett"];

// Inhalt eines eingebetteten base64-Blocks als Bytes
function block(html, id) {
  const m = new RegExp(`<script type="application/octet-stream" id="${id}">([\\s\\S]*?)</script>`).exec(html);
  if (!m) throw new Error(`docs/index.html: Block „${id}“ fehlt`);
  return Uint8Array.from(Buffer.from(m[1].replace(/\s+/g, ""), "base64"));
}

// Liest eine Seite und führt ihren Kern aus → {E: der Kern, mittel: {normal, fett, icc}, html}
function ladeSeite(pfad) {
  const html = fs.readFileSync(pfad, "utf8");
  const m = /<script>\s*(\/\* E-Rechnung-Formular – Kern\.[\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error("docs/index.html: Der Skriptblock des Kerns (Kommentar „E-Rechnung-Formular – Kern.“) wurde nicht gefunden");
  const modul = {exports: {}};
  new Function("module", m[1])(modul);
  const [normal, fett, icc, sansNormal, sansFett] = BLOECKE.map(id => {
    const bytes = block(html, id);
    return id === "farbprofil" || !modul.exports.schriftDaten ? bytes : modul.exports.schriftDaten(bytes);
  });
  return {E: modul.exports, mittel: {normal, fett, icc, arial: {normal: sansNormal, fett: sansFett}}, html};
}

let geladen = null;                      // die Seite des Repositorys nur einmal lesen, auch wenn mehrere Testdateien sie brauchen
function lade(pfad) {
  if (pfad) return ladeSeite(pfad);
  return geladen || (geladen = ladeSeite(SEITE));
}

// Vollständige gültige Eingabe: alle Angaben da, also Profil XRECHNUNG, zwei Positionen (nach Zeit und fest).
// „mehr“ überschreibt einzelne Angaben; absender und empfaenger werden feldweise ergänzt, alles andere ersetzt.
const ABSENDER = {name: "Max Mustermann", zusatz: "Unternehmensberater", strasse: "Musterstraße 1", plz: "12345", ort: "Musterstadt",
  land: "DE", steuernummer: "12/345/67890", ustid: "", ustsatz: "19", form: "ich", iban: "DE89 3704 0044 0532 0130 00", bic: "",
  bank: "", kontoinhaber: "", kontakt: "", telefon: "030 1234567", email: "max@mustermann.example", zahlungsziel: "30",
  ortszeile: "", unterzeile: "elektronisch unterzeichnet"};
const EMPFAENGER = {name: "Beispiel GmbH", zusatz: "Buchhaltung", strasse: "Hauptstraße 5", plz: "10115", ort: "Berlin", land: "DE",
  email: "rechnung@beispiel-gmbh.example", referenz: ""};
function eingabe(mehr = {}) {
  const {absender, empfaenger, ...rest} = mehr;
  return {absender: {...ABSENDER, ...absender}, empfaenger: {...EMPFAENGER, ...empfaenger},
    nummer: "2026-001", datum: "2026-12-02", anrede: "", leistung: "meine Beratung am 2. Dezember 2026", leistung_von: "2026-12-02",
    leistung_bis: "", zahlungsziel_tage: "30",
    positionen: [{text: "Honorar", stunden: "2,5", satz: "120"}, {text: "Fahrtkosten", betrag: "38,40"}], ...rest};
}

module.exports = {SEITE, JETZT, BLOECKE, lade, eingabe};
