// Dateinamen der erzeugten Rechnung (PDF und XML).
//
// Gesichert wird, woran das Ablegen hängt: Zwei Rechnungen mit verschiedenen Nummern bekommen verschiedene
// Namen (sonst überschreibt die zweite die erste – „2026/001“ und „2026/002“ hießen einmal beide „2026 - …“),
// der Name enthält nichts, was Windows in Dateinamen verbietet, er bleibt auch bei überlangen Nummern kurz
// genug, und die Endungen stimmen.
//
// Geprüft wird das Muster „Nummer - … - Nummer.pdf“, nicht der ganze Name: der Mittelteil darf sich ändern.
// Wie eine Nummer mit Schrägstrich im Namen geschrieben wird („17“, „17-2026“ …), ist frei – nur unterscheidbar
// und zulässig muss das Ergebnis sein.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const {lade, eingabe, JETZT} = require("./kern.js");
const {E, mittel} = lade();

async function namen(mehr) {
  const a = await E.erzeuge(eingabe(mehr), mittel, JETZT);
  assert.equal(a.ok, true, JSON.stringify(a.fehler));
  for (const art of ["pdf", "xml"]) assert.equal(typeof a.namen[art], "string", `Name der ${art}-Datei`);
  return a.namen;
}
// Was Windows in einem Dateinamen nicht zulässt oder stillschweigend ändert
function pruefeZulaessig(name, wozu) {
  assert.equal(typeof name, "string", wozu);
  assert.doesNotMatch(name, /[\\/:*?"<>|]/, `${wozu}: verbotenes Zeichen in „${name}“`);
  assert.doesNotMatch(name, /[\u0000-\u001f\u007f]/, `${wozu}: Steuerzeichen in „${name}“`);
  assert.doesNotMatch(name, /^[ .]|[ .]$/, `${wozu}: „${name}“ beginnt oder endet mit Leerzeichen oder Punkt`);
  assert.doesNotMatch(name, /[ .]\.(?:pdf|xml)$/, `${wozu}: Leerzeichen oder Punkt vor der Endung in „${name}“`);
  assert.doesNotMatch(name.replace(/\.[^.]*$/, ""), /^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)$/i, `${wozu}: unter Windows gesperrter Name`);
  assert.ok(name.length >= 5 && name.length <= 220, `${wozu}: Länge ${name.length} von „${name.slice(0, 60)}…“`);
}

test("Dateiname: „2026/001“ und „2026/002“ ergeben verschiedene Namen", async () => {
  const eins = await namen({nummer: "2026/001"}), zwei = await namen({nummer: "2026/002"});
  assert.notEqual(eins.pdf, zwei.pdf);
  assert.notEqual(eins.xml, zwei.xml);
  for (const n of [eins.pdf, eins.xml]) assert.ok(n.includes("2026") && n.includes("001"), `„${n}“ nennt die ganze Nummer`);
  for (const n of [zwei.pdf, zwei.xml]) assert.ok(n.includes("002"), `„${n}“ nennt die ganze Nummer`);
});

test("Dateiname: auch andere Nummern mit Schrägstrich oder Rückstrich bleiben unterscheidbar", async () => {
  for (const [x, y] of [["RE/2026/5", "RE/2026/6"], ["2026/1/A", "2026/1/B"], ["R\\1", "R\\2"], ["2026/12", "2026/13"], ["A/1", "B/1"]]) {
    const a = await namen({nummer: x}), b = await namen({nummer: y});
    assert.notEqual(a.pdf, b.pdf, `${x} und ${y}`);
    assert.notEqual(a.xml, b.xml, `${x} und ${y}`);
    for (const n of [a.pdf, a.xml, b.pdf, b.xml]) pruefeZulaessig(n, x);
  }
});

test("Dateiname: „17/2026“ ergibt zulässige Namen, die mit der laufenden Nummer 17 beginnen", async () => {
  for (const nummer of ["17/2026", " 17 / 2026 "]) {
    const n = await namen({nummer});
    for (const name of [n.pdf, n.xml]) {
      pruefeZulaessig(name, nummer);
      assert.match(name, /^17(?!\d)/, `${nummer}: „${name}“ beginnt mit der Nummer`);
    }
  }
  assert.notEqual((await namen({nummer: "17/2026"})).pdf, (await namen({nummer: "18/2026"})).pdf);
});

test("Dateiname: gewöhnliche Nummern stehen unverändert vorn und hinten", async () => {
  for (const nummer of ["2026-001", "RE-2026-17", "4711", "R 12.5"]) {
    const n = await namen({nummer});
    assert.ok(n.pdf.startsWith(nummer + " - ") && n.pdf.endsWith(" - " + nummer + ".pdf"), `${nummer}: ${n.pdf}`);
    assert.ok(n.xml.startsWith(nummer + " - ") && n.xml.endsWith(" - " + nummer + ".xml"), `${nummer}: ${n.xml}`);
  }
});

test("Dateiname: überlange Nummern und Namen werden gekürzt", async () => {
  const nummer = "RE-2026-" + "1234567890".repeat(30);
  const n = await namen({nummer, empfaenger: {name: "Überlange Firmenbezeichnung ".repeat(20).trim()}, leistung_von: "2026-09-01", leistung_bis: "2026-11-30"});
  for (const name of [n.pdf, n.xml]) {
    pruefeZulaessig(name, "überlang");
    assert.ok(name.startsWith(nummer.slice(0, 20)), "der Anfang der Nummer bleibt erkennbar");
  }
  // was sich vorn unterscheidet, bleibt verschieden
  const m = await namen({nummer: "RE-2027-" + "1234567890".repeat(30)});
  assert.notEqual(n.xml, m.xml);
});

test("Dateiname: unter Windows unzulässige Zeichen kommen nicht vor", async () => {
  const boese = ['A:B*C?"D"<E>|F\\G/H', "Rechnung\t1\n2", "2026:001", "<17>", "a|b", "Nr. 5.", " 5 "];
  for (const nummer of boese) {
    const n = await namen({nummer});
    pruefeZulaessig(n.pdf, JSON.stringify(nummer));
    pruefeZulaessig(n.xml, JSON.stringify(nummer));
  }
  for (const name of ['A/B: "C" <D>|E?*\\F', "Müller\tund\nSöhne", "Firma.", "CON", "...", "a".repeat(400)]) {
    const n = await namen({empfaenger: {name}});
    pruefeZulaessig(n.pdf, JSON.stringify(name).slice(0, 40));
    pruefeZulaessig(n.xml, JSON.stringify(name).slice(0, 40));
  }
});

test("Dateiname: eine Nummer nur aus Sonderzeichen ergibt trotzdem einen brauchbaren Namen", async () => {
  for (const nummer of ["//", "...", "?", "\\", ": :", "CON", "nul"]) {
    const n = await namen({nummer});
    pruefeZulaessig(n.pdf, JSON.stringify(nummer));
    pruefeZulaessig(n.xml, JSON.stringify(nummer));
    assert.match(n.xml, /^[^ ]+ - .+ - [^ ]+\.xml$/, `${JSON.stringify(nummer)}: der Nummernteil ist nicht leer: „${n.xml}“`);
  }
});

test("Dateiname: Endungen .pdf und .xml, sonst gleicher Anfang; Umlaute und der Name des Empfängers bleiben", async () => {
  const n = await namen({empfaenger: {name: "Müller & Söhne GmbH"}});
  assert.match(n.pdf, /\.pdf$/);
  assert.match(n.xml, /\.xml$/);
  assert.equal(n.pdf.split(" - ")[0], n.xml.split(" - ")[0], "beide Dateien beginnen mit derselben Nummer");
  assert.ok(n.pdf.includes("Müller & Söhne GmbH"), "der Empfänger steht im Namen der PDF: " + n.pdf);
  pruefeZulaessig(n.pdf, "Umlaute");
});

test("Dateiname: beide Profile ergeben zulässige, verschiedene XML-Namen zur selben Nummer", async () => {
  const xr = await namen({}), en = await namen({absender: {telefon: ""}});
  for (const n of [xr.pdf, xr.xml, en.pdf, en.xml]) pruefeZulaessig(n, "Profil");
  assert.match(xr.xml, /^2026-001 - .+ - 2026-001\.xml$/);
  assert.match(en.xml, /^2026-001 - .+ - 2026-001\.xml$/);
  assert.notEqual(xr.xml, en.xml, "der Name sagt, welches Profil die XML hat");
});
