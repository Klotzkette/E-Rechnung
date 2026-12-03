// Die Seite docs/index.html als Ganzes: Sie muss eigenständig bleiben.
//
// Gesichert wird das Versprechen des Projekts – eine einzige Datei, die per Doppelklick läuft und nichts aus
// dem Netz nachlädt: keine fremden Skripte, Stile, Schriften oder Bilder; die beiden Schriften und das
// Farbprofil stecken als base64 in der Seite und sind lesbar; die Marke, an der die Windows-App ihr Kennwort
// einsetzt, kommt genau einmal vor; der Kern lässt sich ohne Browser laden und nennt seine Version.
//
// Geprüft wird der Aufbau der Seite, nicht ihr Wortlaut oder Aussehen.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs");
const {SEITE, BLOECKE, lade} = require("./kern.js");

const html = fs.readFileSync(SEITE, "utf8");
// Die base64-Blöcke sind für die Suche nach Verweisen ohne Belang und machen sie nur langsam
const ohneBloecke = html.replace(/(<script type="application\/octet-stream"[^>]*>)[\s\S]*?(<\/script>)/g, "$1$2");
const skripte = [...ohneBloecke.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map(m => ({kopf: m[1], inhalt: m[2]}));
const stile = [...ohneBloecke.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join("\n")
  + [...ohneBloecke.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map(m => m[1]).join("\n");
const AUSSEN = /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i;                                 // http://…, https://… oder //host/…

test("Seite: ein HTML-Dokument in UTF-8", () => {
  assert.match(html.slice(0, 200), /^(?:\ufeff)?<!doctype html>/i);
  assert.match(html.slice(0, 600), /<meta\s+charset\s*=\s*["']?utf-8/i);
  assert.equal(html.split(/<html\b/i).length - 1, 1);
  assert.ok(!html.includes("\ufffd"), "kein Ersatzzeichen – die Datei ist gültiges UTF-8");
});

test("Seite: keine von außen geladenen Skripte, Stile, Schriften oder Bilder", () => {
  // Skripte stehen in der Seite; ein src-Attribut gibt es nicht
  assert.ok(skripte.length >= 2, "Kern und Oberfläche stehen als Skripte in der Seite");
  for (const s of skripte) assert.doesNotMatch(s.kopf, /\bsrc\s*=/i, "Skript wird nachgeladen: <script" + s.kopf + ">");
  assert.doesNotMatch(ohneBloecke, /<base\b/i, "<base> würde alle Verweise umlenken");
  // Jedes Element mit src, href und Verwandten: nur Verweise in die Seite selbst oder data:. Ausnahme: gewöhnliche Verweise <a href>.
  const ohneSkripte = ohneBloecke.replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, "$1$2");
  for (const m of ohneSkripte.matchAll(/<([a-zA-Z][\w:-]*)\b([^>]*)>/g)) {
    for (const a of m[2].matchAll(/\b(src|srcset|href|xlink:href|poster|data|action|formaction|background|manifest)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const name = a[1].toLowerCase(), wert = a[2] ?? a[3] ?? a[4];
      if (m[1].toLowerCase() === "a" && name === "href") continue;
      assert.match(wert, /^\s*(?:data:|#|$)/i, `<${m[1]} ${name}="${wert.slice(0, 60)}"> lädt etwas von außerhalb der Seite`);
    }
  }
  // In den Skripten zusammengesetztes HTML darf ebenfalls nichts nachladen
  for (const s of skripte) assert.doesNotMatch(s.inhalt, /<(?:script|link|img|iframe|video|audio|source|embed|object)\b[^>]*\b(?:src|href|data)\s*=\s*\\?["'`]\s*(?:https?:)?\/\//i,
    "ein Skript setzt HTML zusammen, das etwas von außen lädt");
  // Stile: kein @import, url(…) nur mit data: oder Verweis in die Seite
  assert.doesNotMatch(stile, /@import/i, "Stil wird nachgeladen");
  for (const m of stile.matchAll(/url\(\s*["']?([^"')]*)/gi)) assert.match(m[1], /^(?:data:|#)/i, `url(${m[1].slice(0, 60)}) lädt etwas von außen`);
  for (const s of skripte) for (const m of s.inhalt.matchAll(/url\(\s*\\?["']?\s*((?:https?:)?\/\/[^"')]*)/gi)) assert.fail(`url(${m[1].slice(0, 60)}) in einem Skript lädt etwas von außen`);
});

test("Seite: die Skripte holen nichts aus dem Netz – nur die eigene Windows-App wird angesprochen", () => {
  for (const s of skripte) {
    assert.doesNotMatch(s.inhalt, /\bXMLHttpRequest\b|\bimportScripts\s*\(|\bnew\s+(?:WebSocket|EventSource|SharedWorker)\b|(?<![.\w$])import\s*\(/, "Nachladen über eine andere Schnittstelle als fetch");
    // fetch und sendBeacon nur mit einem festen Pfad der eigenen App ("/…"), nie mit einer Adresse im Netz
    for (const m of s.inhalt.matchAll(/\b(?:fetch|sendBeacon)\s*\(\s*([^\s)]{0,12})/g))
      assert.match(m[1], /^["'`]\/(?!\/)/, `Aufruf ${JSON.stringify(m[0])} soll mit einem festen Pfad der eigenen App beginnen`);
    for (const m of s.inhalt.matchAll(/\.(?:src|href)\s*=\s*["'`]([^"'`]*)/g)) assert.doesNotMatch(m[1], AUSSEN, `Zuweisung ${JSON.stringify(m[0].slice(0, 60))} lädt etwas von außen`);
  }
});

test("Seite: die drei base64-Blöcke (zwei Schriften, Farbprofil) sind da, je einmal, und lassen sich lesen", () => {
  const bloecke = [...html.matchAll(/<script type="application\/octet-stream" id="([^"]*)">([\s\S]*?)<\/script>/g)];
  for (const id of BLOECKE) assert.equal(bloecke.filter(m => m[1] === id).length, 1, `Block „${id}“ genau einmal`);
  // weitere Blöcke wären kein Fehler – aber jeder muss in der Schreibweise dastehen, die Kern und Tests lesen
  assert.equal(html.split('type="application/octet-stream"').length - 1, bloecke.length, "ein Block in anderer Schreibweise würde nicht gefunden");
  const bytes = {};
  for (const [, id, inhalt] of bloecke) {
    const b64 = inhalt.replace(/\s+/g, "");
    assert.match(b64, /^[A-Za-z0-9+/]+={0,2}$/, `${id}: nur base64-Zeichen`);
    assert.equal(b64.length % 4, 0, `${id}: Länge ein Vielfaches von vier`);
    bytes[id] = Buffer.from(b64, "base64");
    assert.equal(bytes[id].toString("base64"), b64, `${id}: lässt sich verlustfrei lesen und wieder schreiben`);
  }
  for (const id of ["schrift-normal", "schrift-fett"]) {
    const b = bytes[id];
    assert.ok(b.length > 10000, `${id}: eine ganze Schrift`);
    assert.equal(b.readUInt32BE(0), 0x00010000, `${id}: TrueType`);
    const tabellen = Array.from({length: b.readUInt16BE(4)}, (_, i) => b.toString("latin1", 12 + 16 * i, 16 + 16 * i));
    for (const t of ["cmap", "glyf", "head", "hhea", "hmtx", "loca", "maxp"]) assert.ok(tabellen.includes(t), `${id}: Tabelle ${t}`);
  }
  assert.notDeepEqual(bytes["schrift-normal"], bytes["schrift-fett"], "normale und fette Schrift sind verschiedene Dateien");
  const icc = bytes.farbprofil;
  assert.equal(icc.readUInt32BE(0), icc.length, "Farbprofil: die Länge im Kopf stimmt");
  assert.equal(icc.toString("latin1", 36, 40), "acsp", "Farbprofil: ICC-Kennzeichen");
  assert.equal(icc.toString("latin1", 16, 20), "RGB ", "Farbprofil: RGB");
  // der Lader liefert genau diese Bytes
  const {mittel} = lade();
  assert.deepEqual(Buffer.from(mittel.normal), bytes["schrift-normal"]);
  assert.deepEqual(Buffer.from(mittel.fett), bytes["schrift-fett"]);
  assert.deepEqual(Buffer.from(mittel.icc), icc);
});

test("Seite: der Platzhalter @@APP_TOKEN@@ kommt genau einmal vor", () => {
  assert.equal(html.split("@@APP_TOKEN@@").length - 1, 1);
  assert.equal(skripte.filter(s => s.inhalt.includes("@@APP_TOKEN@@")).length, 1, "… und zwar in einem Skript, wo die App ihn ersetzt");
});

test("Seite: der Kern lässt sich ohne Browser laden und nennt eine VERSION", () => {
  const {E} = lade();
  assert.equal(typeof E.VERSION, "string");
  assert.match(E.VERSION, /^\d+(\.\d+)+$/);
  for (const f of ["erzeuge", "vorschau", "aufbereiten", "xmlBauen", "dez", "geld", "ibanGueltig", "ibanSchoen"]) assert.equal(typeof E[f], "function", `der Kern stellt ${f}() bereit`);
  assert.equal(skripte.filter(s => /const ERechnung\s*=/.test(s.inhalt)).length, 1, "genau ein Kern in der Seite");
  // zweimal geladen ergibt zwei unabhängige Kerne mit demselben Stand
  assert.equal(lade(SEITE).E.VERSION, E.VERSION);
});
