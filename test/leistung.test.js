// SPDX-License-Identifier: MIT OR Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {lade,eingabe,JETZT} = require("./kern.js");
const {E,mittel} = lade();
const basis = {leistung_von:"2026-11-17",leistung:"die Beratung",leistungsart:"standard"};
function brief(mehr) {
  const {r,fehler} = E.aufbereiten(eingabe({...basis,...mehr}),JETZT);
  assert.deepEqual(fehler,[]);
  return E.textbausteine(r);
}

test("Standard setzt das Leistungsdatum genau einmal im Satz", () => {
  const t = brief({datumImText:false});
  assert.equal(t.einleitung,"für die Beratung am 17. November 2026 wird Folgendes berechnet:");
  assert.doesNotMatch(t.kopf.join(" "),/Leistungsdatum|Leistungszeitraum/);
  assert.equal(brief({leistung:"die Beratung am 17. November 2026"}).einleitung,t.einleitung);
  assert.match(brief({leistung_bis:"2026-11-20"}).einleitung,/vom 17. November 2026 bis zum 20. November 2026/);
});

test("Editierbare Vorlage erhält Text und Datum in Rechnung, XML und Entwurf", async () => {
  const e = eingabe({...basis,leistungsart:"vorlage",leistung:"für die Auswertung A & B",
    leistung_nach:"berechne ich folgendes Honorar:",datumImText:true,vonText:"17.11.2026"});
  const t = brief(e);
  assert.equal(t.einleitung,"für die Auswertung A & B am 17. November 2026 berechne ich folgendes Honorar:");
  assert.doesNotMatch(t.kopf.join(" "),/Leistungsdatum/);
  const a = await E.erzeuge(e,mittel,JETZT);
  assert.ok(a.ok && a.pdf && a.docx);
  assert.match(a.xmlText,/Auswertung A &amp; B am 17. November 2026 berechne ich folgendes Honorar:/);
  assert.match(a.xmlText,/>20261117</);
  const druck = E.rechnungsentwurf(e).zeilen.map(z=>z.text).join(" ");
  assert.match(druck,/Auswertung A & B am 17. November 2026/);
  assert.doesNotMatch(druck,/Leistung vom:/);
  const ohne = brief({...e,datumImText:false,leistung_nach:"stelle ich in Rechnung:"});
  assert.equal(ohne.einleitung,"für die Auswertung A & B stelle ich in Rechnung:");
  assert.match(ohne.kopf.join(" "),/Leistungsdatum: 17.11.2026/);
  assert.ok(E.aufbereiten({...e,leistung:"für die "},JETZT).fehler.some(f=>f.startsWith("Leistungsbeschreibung fehlt")));
});

test("Ganz freier Text behält Absätze, Satzzeichen und die gewählte Datumsposition", async () => {
  const e = {...basis,leistungsart:"frei",leistung:"Auftrag A.\nMeine Leistung am",leistung_nach:", wie vereinbart.",datumImText:true};
  assert.equal(brief(e).einleitung,"Auftrag A.\nMeine Leistung am 17. November 2026, wie vereinbart.");
  const a = await E.erzeuge(eingabe(e),mittel,JETZT);
  assert.ok(a.ok && a.pdf && a.docx);
  assert.equal(brief({...e,leistung:"Stand",datumPur:true,leistung_nach:":"}).einleitung,"Stand 17. November 2026:");
  assert.equal(brief({...e,leistung:"the meeting",sprache:"en",leistung_nach:"was cancelled."}).einleitung,
    "the meeting on 17 November 2026 was cancelled.");
  const leer = brief({...e,leistung:"Hier ist der vollständige Text.",leistung_nach:"",datumImText:false});
  assert.equal(leer.einleitung,"Hier ist der vollständige Text.");
  assert.match(leer.kopf.join(" "),/Leistungsdatum: 17.11.2026/);
});
