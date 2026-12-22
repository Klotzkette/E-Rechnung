"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {lade, eingabe, JETZT} = require("./kern.js");
const {E, mittel} = lade();

// Teile über das zentrale ZIP-Verzeichnis und den jeweiligen lokalen Dateikopf lesen.
function paket(bytes) {
  const zip = Buffer.from(bytes);
  const ende = zip.length - 22;
  assert.equal(zip.readUInt32LE(ende), 0x06054b50);
  let zeiger = zip.readUInt32LE(ende + 16);
  const dateien = new Map();
  for (let n = 0; n < zip.readUInt16LE(ende + 10); n++) {
    assert.equal(zip.readUInt32LE(zeiger), 0x02014b50);
    const lokal = zip.readUInt32LE(zeiger + 42), laenge = zip.readUInt32LE(zeiger + 24);
    const nameLaenge = zip.readUInt16LE(zeiger + 28);
    const name = zip.toString("utf8", zeiger + 46, zeiger + 46 + nameLaenge);
    assert.equal(zip.readUInt32LE(lokal), 0x04034b50);
    const methode = zip.readUInt16LE(lokal + 8), gepackt = zip.readUInt32LE(lokal + 18);
    assert.ok(methode === 0 || methode === 8);
    assert.equal(methode, zip.readUInt16LE(zeiger + 10));
    assert.equal(gepackt, zip.readUInt32LE(zeiger + 20));
    assert.equal(laenge, zip.readUInt32LE(lokal + 22));
    const anfang = lokal + 30 + zip.readUInt16LE(lokal + 26) + zip.readUInt16LE(lokal + 28);
    const daten = zip.subarray(anfang, anfang + gepackt);
    const roh = methode === 8 ? require("node:zlib").inflateRawSync(daten) : daten;
    assert.equal(roh.length, laenge);
    dateien.set(name, roh);
    zeiger += 46 + nameLaenge + zip.readUInt16LE(zeiger + 30) + zip.readUInt16LE(zeiger + 32);
  }
  assert.equal(zeiger, ende);
  return dateien;
}

for (const sprache of ["de", "en"]) {
  test("DOCX/XLSX (" + sprache + "): Brief, Datum, bearbeitbare Positionen und Rechnungsliste", async () => {
    const en = sprache === "en";
    const e = eingabe({sprache, nummer: "0007/2026", empfaenger: {name: "=1+2 & Partner"},
      positionen: [{text: "=TEST(_x0041_)", stunden: "1.25", satz: "12.1234"}, {text: "<Pauschale>", betrag: "8.77"}]});
    const a = await E.erzeuge(e, mittel, JETZT);
    assert.ok(a.ok, a.fehler?.join("\n"));
    const word = paket(a.docx), excel = paket(a.xlsx);
    assert.ok(word.get("_rels/.rels").includes("word/document.xml"));
    assert.ok(word.get("[Content_Types].xml").includes("wordprocessingml.document.main+xml"));
    assert.equal(word.has("word/media/signature.jpg"), false);
    const brief = word.get("word/document.xml").toString();
    assert.match(brief, /<w:t xml:space="preserve">=1\+2 &amp; Partner<\/w:t>/);
    assert.ok(brief.includes(en ? "2 December 2026" : "2. Dezember 2026"));
    assert.ok(brief.includes(en ? "28.46" : "28,46"));
    assert.ok(brief.includes('<w:u w:val="single"/>'));
    assert.ok(word.get("word/styles.xml").includes(en ? "en-GB" : "de-DE"));
    assert.ok(excel.get("[Content_Types].xml").includes("spreadsheetml.sheet.main+xml"));
    const book = excel.get("xl/workbook.xml").toString();
    assert.ok(book.includes(en ? 'name="Invoice ledger"' : 'name="Rechnungsliste"'));
    const overview = excel.get("xl/worksheets/sheet1.xml").toString();
    assert.ok(overview.includes(en ? "Invoice date" : "Rechnungsdatum"));
    assert.match(overview, /r="A2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>0007\/2026</);
    assert.match(overview, /r="B2" s="2"><v>46358<\/v>/);
    assert.match(overview, /r="C2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>=1\+2 &amp; Partner/);
    assert.match(overview, /r="D2"[^>]*><f>(?:Invoice|Rechnung)!F13<\/f><v>28\.46<\/v>/);
    assert.match(overview, /r="E2"[^>]*><f>(?:Invoice|Rechnung)!F11<\/f><v>23\.92<\/v>/);
    assert.match(overview, /r="F2"[^>]*><f>(?:Invoice|Rechnung)!F12<\/f><v>4\.54<\/v>/);
    assert.ok(overview.includes('<c r="G2" s="2"/>'));
    assert.match(overview, /<f>ROUND\(D2-E2-F2,2\)<\/f><v>0<\/v>/);
    const details = excel.get("xl/worksheets/sheet2.xml").toString();
    assert.ok(details.includes('t="inlineStr"><is><t xml:space="preserve">=TEST(_x005F_x0041_)</t>'));
    assert.ok(details.includes('&lt;Pauschale&gt;'));
    assert.ok(details.includes('<c r="E9" s="5"><v>12.1234</v>'));
    assert.match(details, /<f>ROUND\(C9\*E9,2\)<\/f><v>15.15<\/v>/);
    assert.match(details, /<f>ROUND\(F11\*E12,2\)<\/f><v>4.54<\/v>/);
  });
}

test("Auch zur reinen XRechnung entstehen die beiden Office-Kopien mit allen Briefseiten", async () => {
  const positionen = Array.from({length: 80}, (_, i) => ({text: "Posten " + (i + 1), betrag: "12"}));
  const e = eingabe({format: "xml", absender: {kontakt: "Buchhaltung"}, empfaenger: {referenz: "REF-08"}, positionen});
  const a = await E.erzeuge(e, mittel, JETZT);
  assert.ok(a.ok, a.fehler?.join("\n"));
  assert.equal(a.pdf, null);
  assert.equal(a.seiten, 3);
  const word = paket(a.docx).get("word/document.xml").toString();
  for (let i = 1; i <= 3; i++) assert.ok(word.includes("Seite " + i + " von 3"));
  assert.equal((word.match(/<w:pageBreakBefore\/>/g) || []).length, 2);
  assert.ok(paket(a.xlsx).get("xl/worksheets/sheet2.xml").includes(">Posten 80<"));
});

test("Ein lokal gewähltes Bild wird in Word eingebettet und intern referenziert", async () => {
  // Synthetisches einfarbiges RGB-Bild, 3 mal 2 Pixel.
  const bytes = Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/" +
    "2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/" +
    "8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKYBQY//2Q==", "base64");
  const e = eingabe({signatur: {width: 3, height: 2, bytes}});
  const a = await E.erzeuge(e, mittel, JETZT);
  assert.ok(a.ok, a.fehler?.join("\n"));
  const doc = paket(a.docx), box = a.layout.pages[0].signature;
  assert.deepEqual(doc.get("word/media/signature.jpg"), bytes);
  assert.ok(doc.get("word/document.xml").includes('<wp:extent cx="' + Math.round(box.width * 12700) + '" cy="' + Math.round(box.height * 12700) + '"/>'));
  assert.ok(doc.get("word/_rels/document.xml.rels").includes('Target="media/signature.jpg"'));
});

test("Word übernimmt Schriftwahl und verschobene Felder als editierbaren Text an den Briefkoordinaten", async () => {
  for (const [schrift, name, halbpunkt] of [["times", "Times New Roman", 22], ["arial", "Arial", 20]]) {
    const e = eingabe({schrift, leistung: 'Leistung "A" & B', layoutPositionen: {
      leistung: {dx: 18, dy: 2}, brutto: {dx: 16, dy: 2}
    }});
    const a = await E.erzeuge(e, mittel, JETZT);
    assert.ok(a.ok, a.fehler?.join("\n"));
    const word = paket(a.docx), styles = word.get("word/styles.xml").toString();
    assert.ok(styles.includes('<w:rFonts w:ascii="' + name + '"'));
    assert.ok(styles.includes('<w:sz w:val="' + halbpunkt + '"/>'));
    const doc = word.get("word/document.xml").toString();
    const anchors = [...doc.matchAll(/<wp:anchor\b[\s\S]*?<\/wp:anchor>/g)].map(m => m[0]);
    assert.equal(anchors.length, 2);
    assert.ok(doc.includes("&quot;A&quot; &amp; B"));
    for (const id of ["leistung", "brutto"]) {
      const page = a.layout.pages[0], field = page.blocks.find(b => b.id === id);
      assert.equal(field.dx, e.layoutPositionen[id].dx);
      const lines = page.lines.filter(line => line.block === id);
      const x = Math.min(...lines.flatMap(line => line.parts.map(part => part.x)));
      const anchor = anchors.find(xml => xml.includes('<wp:positionH relativeFrom="page"><wp:posOffset>' + Math.round(x * 12700) + '</wp:posOffset>'));
      assert.ok(anchor, id);
      assert.ok(anchor.includes('<wps:txbx><w:txbxContent><w:p>'));
      assert.ok(anchor.includes('<w:sz w:val="' + halbpunkt + '"/>'));
      assert.match(anchor, /<wp:positionV relativeFrom="page"><wp:posOffset>\d+<\/wp:posOffset>/);
    }
  }
});

test("Override: unvollständige Angaben exportieren einen Entwurf ohne Rechnungs-XML", async () => {
  const e = eingabe({sprache: "en", nummer: "", empfaenger: {name: "Example Studio"},
    positionen: [{text: "Design consultation", betrag: "TBD"}]});
  const rechnung = await E.erzeuge(e, mittel, JETZT);
  assert.equal(rechnung.ok, false);

  const entwurf = E.rechnungsentwurf(e);
  const pdf = Buffer.from(await E.briefdatei(entwurf, mittel, "pdf"));
  assert.equal(pdf.toString("ascii", 0, 5), "%PDF-");
  assert.doesNotMatch(pdf.toString("latin1"), /\/EmbeddedFiles\b|\bfactur-x\.xml\b|\bxrechnung\.xml\b/i);
  const word = paket(await E.briefdatei(entwurf, mittel, "docx"));
  const text = word.get("word/document.xml").toString("utf8");
  assert.match(text, /draft/i);
  assert.match(text, /Example Studio/);
  assert.match(text, /Design consultation/);
  assert.match(text, /TBD/);
});

test("ZIP nutzt DEFLATE nur bei Platzgewinn und funktioniert auch ohne CompressionStream", async t => {
  const inhalt = "Grüße aus Bonn. ".repeat(200), teile = [["Rechnungen/Übung.xml", inhalt], ["a.bin", Uint8Array.of(12)]];
  const a = await E.officeZip(teile);
  const stream = globalThis.CompressionStream;
  t.after(() => { globalThis.CompressionStream = stream; });
  globalThis.CompressionStream = undefined;
  const b = await E.officeZip(teile);
  assert.equal(Buffer.from(b).readUInt16LE(8), 0);
  assert.deepEqual(paket(a), paket(b));
  assert.equal(paket(a).get(teile[0][0]).toString(), inhalt);
  let kannDeflate = false;
  try { kannDeflate = !!new stream("deflate-raw"); } catch { /* Ältere Node-Version. */ }
  if (kannDeflate) assert.ok(a.length < b.length / 2);
});
