"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {inflateSync} = require("node:zlib");
const {lade, eingabe, JETZT} = require("./kern.js");
const {E, mittel} = lade();
const rechnung = (format, mehr = {}) => eingabe({format, empfaenger:{referenz:"REF"}, absender:{kontakt:"Verwaltung"}, ...mehr});
const sichtbar = {x: 340, y: 680, w: 180, h: 46, page: 0};
const unsichtbar = {x: 0, y: 0, w: 0, h: 0, page: 0};

function anhang(pdf) {
  const b = Buffer.from(pdf);
  const m = /\/Type \/EmbeddedFile [^\n]+\/Length (\d+) >>\nstream\n/.exec(b.toString("latin1"));
  assert.ok(m);
  const start = m.index + m[0].length;
  const xml = b.subarray(start, start + Number(m[1]));
  return m[0].includes("/FlateDecode") ? inflateSync(xml) : xml;
}

for (const [format, profil] of [["zugferd","en16931"],["hybrid","xrechnung"]]) {
  test("Signaturvorbereitung mit unveränderter XML für " + profil, async () => {
    const e = rechnung(format);
    const normal = await E.erzeuge(e, mittel, JETZT);
    assert.ok(normal.ok);
    assert.equal(normal.profil, profil);
    assert.doesNotMatch(Buffer.from(normal.pdf).toString("latin1"), /\/AcroForm|\/FT \/Sig/);
    for (const [box, rect] of [[sichtbar,"340.00 115.89 520.00 161.89"], [unsichtbar,"0 0 0 0"]]) {
      const a = await E.erzeuge(e, mittel, JETZT, false, true, layout => {
        assert.equal(layout.pages.length, 1);
        assert.equal(layout.passt, true);
        return box;
      });
      assert.ok(a.ok);
      assert.deepEqual(a.xml, normal.xml);
      assert.deepEqual(anhang(a.pdf), Buffer.from(normal.xml));
      const pdf = Buffer.from(a.pdf).toString("latin1");
      assert.match(pdf, /\/AcroForm \d+ 0 R/);
      const feld = /\/Type \/Annot \/Subtype \/Widget \/FT \/Sig \/T \(Unterschrift\) \/F 4 \/Rect \[([^\]]+)\] \/P (\d+) 0 R \/AP << \/N \d+ 0 R/.exec(pdf);
      assert.equal(feld?.[1], rect);
      assert.equal((pdf.match(/\/FT \/Sig\b/g) || []).length, 1);
      assert.match(pdf, new RegExp("\\n" + feld[2] + " 0 obj\\n<< /Type /Page [^\\n]*/Annots \\[\\d+ 0 R\\]"));
      assert.doesNotMatch(pdf, /\/ByteRange|\/Type \/Sig\b/, "Es liegt noch keine Signatur vor");
    }
  });
}

test("Ein einziges Signaturfeld auf der gewählten Rechnungsseite", async () => {
  const e = rechnung("hybrid", {positionen: [{text: "Q".repeat(2500), betrag:"75"}]});
  const a = await E.erzeuge(e, mittel, JETZT, false, true, () => ({...sichtbar, page: 1}));
  assert.equal(a.seiten, 2);
  const pages = Buffer.from(a.pdf).toString("latin1").match(/<< \/Type \/Page [^\n]+/g);
  assert.doesNotMatch(pages[0], /\/Annots/);
  assert.match(pages[1], /\/Annots/);
});

test("Ungültige Koordinaten und nicht vorhandene Signaturseiten werden abgewiesen", async () => {
  const e = rechnung("hybrid");
  for (const ausnahme of [{x:NaN}, {x:-1}, {y:812}, {w:0}, {h:0}, {page:1}, {page:0.5}]) {
    await assert.rejects(E.erzeuge(e, mittel, JETZT, false, true, () => ({...sichtbar,...ausnahme})), /PDF-Signaturfeld/);
  }
});

test("Der reine XML-Export ruft die PDF-Signaturfunktion nie auf", async () => {
  const blockiert = () => assert.fail("Unerwartete Anfrage für ein Signaturfeld");
  const a = await E.erzeuge(rechnung("xml"), mittel, JETZT, false, false, blockiert);
  const b = await E.erzeuge(rechnung("hybrid"), null, JETZT, true, false, blockiert);
  assert.equal(a.ok && b.ok, true);
  assert.deepEqual(a.xml, b.xml);
  assert.ok(!a.pdf && !b.pdf);
});

test("Der lokale Kartenstart erkennt die unveraenderte HTML-Datei", () => {
  const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
  const file = (name) => fs.readFileSync(path.resolve(__dirname, "..", name));
  const digest = crypto.createHash("sha256").update(file("docs/index.html")).digest("hex");
  assert.ok(file("Signatur/start.py").toString().includes("HTML_DIGEST = '" + digest + "'"));
});

test("Kartenstart verwendet nur feste Startlinks und verweist auf das passende Paket", () => {
  const fs = require("node:fs"), path = require("node:path");
  const read = name => fs.readFileSync(path.resolve(__dirname, "..", name), "utf8");
  const html = read("docs/index.html");
  const version = /^const VERSION = "([\d.]+)";$/m.exec(html)[1];
  const scheme = /^SCHEME = '([^']+)'$/m.exec(read("Signatur/Startknopf.py"))[1];
  const url = "https://github.com/Klotzkette/E-Rechnung/releases/download/v" + version + "/E-Rechnung-Signatur.zip";
  for (const id of ["qesLaunchTop", "qesLaunch"]) {
    const link = html.match(new RegExp('<a [^>]*id="' + id + '"[^>]*>'))[0];
    assert.ok(link.includes('href="' + scheme + '://start"'));
  }
  assert.ok(html.includes('href="' + url + '"'));
  assert.ok(read("README.md").includes("(" + url + ")"));
});

test("Kartenstart prüft ohne Auswahlmenü und die Einrichtung bleibt separat", () => {
  const fs = require("node:fs"), path = require("node:path");
  const read = name => fs.readFileSync(path.resolve(__dirname, "..", name), "utf8");
  const main = read("Kartenstart.cmd"), start = read("Signatur/Kartenstart.cmd");
  assert.doesNotMatch(main + start, /\bchoice\b|\bset\s+\/p\b|%\*/i);
  assert.match(main, /Signatur\\Kartenstart\.cmd/);
  assert.match(start, /Startknopf\.py --open/);
  for (const action of ["einrichten", "entfernen"]) {
    assert.ok(read("Signatur/Startknopf-" + action + ".cmd").includes("Kartenstart.cmd " + action));
    assert.ok(read("scripts/signaturpaket.py").includes("Signatur/Startknopf-" + action + ".cmd"));
  }
  const html = read("docs/index.html");
  assert.ok(html.includes('href="https://www.elster.de/eportal/e-rechnung"'));
  assert.doesNotMatch(html, /href="https:\/\/(?:seccommerce\.com|www\.governikus\.de|onlinehilfe\.bnotk\.de)/i);
});
