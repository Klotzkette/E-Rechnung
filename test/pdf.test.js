// Die PDF der Rechnung (PDF/A-3 mit eingebetteter XML, ZUGFeRD/Factur-X): der Teil, den Menschen lesen und
// den Programme als Träger der XML öffnen.
//
// Gesichert wird der Aufbau, an dem Lesbarkeit und Anerkennung hängen: Kopf und Ende der Datei, eine
// Querverweistabelle, die auf echte Objekte zeigt, genau ein Anhang mit dem vorgeschriebenen Namen und
// bytegleich der XML, die Metadaten (PDF/A-3 B, Profil, Dateiname), das Ausgabefarbprofil, eingebettete
// Schriften. Dazu der Satz: Seitenzahl, Seitenzeile mehrseitiger Rechnungen, und dass auch sehr lange Texte
// und Wörter ohne Leerzeichen auf dem Blatt bleiben, ohne dass der Satz hängt.
//
// Gelesen wird die PDF mit einem eigenen kleinen Leser (nur node:zlib). Geprüft werden Aufbau und Lage des
// Textes, kein Abzug der ganzen Datei – Wortlaut und Feinheiten des Satzes dürfen sich ändern.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const zlib = require("node:zlib");
const {Worker} = require("node:worker_threads");
const {lade, eingabe, JETZT} = require("./kern.js");
const {E, mittel} = lade();

// ---------------------------------------------------------------------------------------------- kleiner PDF-Leser
// Liest die Datei über ihre Querverweistabelle und prüft dabei, dass jeder Eintrag auf sein Objekt zeigt.
// → {s: Datei als Latin-1-Text, objekte: Map Nummer → {nr, dict, daten}, trailer, anzahl}
function pdfLies(pdf) {
  const b = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength), s = b.toString("latin1");
  const ende = /startxref\r?\n(\d+)\r?\n%%EOF\r?\n?$/.exec(s);
  assert.ok(ende, "die Datei endet mit startxref, der Stelle der Tabelle und %%EOF");
  const stelle = +ende[1], kopf = /^xref\r?\n0 (\d+)\r?\n/.exec(s.slice(stelle, stelle + 40));
  assert.ok(kopf, "startxref zeigt auf die Querverweistabelle");
  const anzahl = +kopf[1], erster = stelle + kopf[0].length, objekte = new Map(), stellen = [];
  for (let i = 0; i < anzahl; i++) {
    const zeile = s.slice(erster + 20 * i, erster + 20 * i + 20), m = /^(\d{10}) (\d{5}) ([nf])(?: \n| \r|\r\n)$/.exec(zeile);
    assert.ok(m, `Eintrag ${i} der Querverweistabelle hat genau 20 Bytes: ${JSON.stringify(zeile)}`);
    if (i === 0) { assert.deepEqual([m[2], m[3]], ["65535", "f"], "Eintrag 0 ist der freie Eintrag"); continue; }
    assert.equal(m[3], "n", `Eintrag ${i} ist belegt`);
    stellen.push([+m[1], i]);
  }
  const trailerText = s.slice(erster + 20 * anzahl);
  const trailer = /^trailer\s*(<<[\s\S]*>>)\s*startxref/.exec(trailerText);
  assert.ok(trailer, "nach der Tabelle folgt der Trailer");
  stellen.sort((x, y) => x[0] - y[0]);
  stellen.forEach(([von, nr], j) => {
    const bis = j + 1 < stellen.length ? stellen[j + 1][0] : stelle, anfang = new RegExp(`^${nr} 0 obj\\s`).exec(s.slice(von, von + 24));
    assert.ok(anfang, `Eintrag ${nr} zeigt auf „${nr} 0 obj“, gefunden: ${JSON.stringify(s.slice(von, von + 16))}`);
    assert.match(s.slice(bis - 12, bis), /endobj\s*$/, `Objekt ${nr} reicht bis zum nächsten Objekt und endet mit endobj`);
    const koerper = von + anfang[0].length, strom = />>\s*stream\r?\n/.exec(s.slice(koerper, bis));
    const o = {nr, dict: s.slice(koerper, bis).replace(/\s*endobj\s*$/, ""), daten: null};
    if (strom && /\/Length \d+/.test(s.slice(koerper, koerper + strom.index + 2))) {
      o.dict = s.slice(koerper, koerper + strom.index + 2);
      const laenge = +/\/Length (\d+)/.exec(o.dict)[1], ab = koerper + strom.index + strom[0].length;
      assert.match(s.slice(ab + laenge, ab + laenge + 12), /^\r?\n?endstream/, `Objekt ${nr}: /Length stimmt mit dem Strom überein`);
      const roh = b.subarray(ab, ab + laenge);
      o.daten = /\/Filter\s*\/FlateDecode/.test(o.dict) ? zlib.inflateSync(roh) : roh;
    }
    objekte.set(nr, o);
  });
  return {s, objekte, trailer: trailer[1], anzahl, erstesObjekt: stellen[0][0]};
}
const finde = (p, re) => [...p.objekte.values()].filter(o => re.test(o.dict));
const verweis = (p, dict, name) => { const m = new RegExp(`/${name}\\s+(\\d+) 0 R`).exec(dict); return m ? p.objekte.get(+m[1]) : null; };
const katalog = p => { const k = verweis(p, p.trailer, "Root"); assert.match(k.dict, /\/Type\s*\/Catalog/); return k; };
const seitenObjekte = p => { const baum = verweis(p, katalog(p).dict, "Pages"); return [.../\/Kids\s*\[([^\]]*)\]/.exec(baum.dict)[1].matchAll(/(\d+) 0 R/g)].map(m => p.objekte.get(+m[1])); };
const anhangName = profil => profil === "xrechnung" ? "xrechnung.xml" : "factur-x.xml";

// Text jeder Seite mit seiner Lage: je Seite eine Liste {x, y, w, gr, text}. Liest die Zeichen über /ToUnicode
// und die Breiten über /W der eingebetteten Schrift – also das, was ein PDF-Betrachter auch benutzt.
function seitenTexte(p) {
  const schriften = new Map();
  const schrift = nr => {
    if (schriften.has(nr)) return schriften.get(nr);
    const f = p.objekte.get(nr), zeichen = new Map(), breiten = new Map();
    for (const m of verweis(p, f.dict, "ToUnicode").daten.toString("latin1").matchAll(/<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]+)>/g))
      zeichen.set(parseInt(m[1], 16), String.fromCharCode(...m[2].match(/.{4}/g).map(h => parseInt(h, 16))));
    const cid = p.objekte.get(+/\/DescendantFonts\s*\[\s*(\d+) 0 R/.exec(f.dict)[1]);
    for (const m of /\/W\s*\[([\s\S]*?)\]\s*\//.exec(cid.dict)[1].matchAll(/(\d+)\s*\[\s*(\d+)\s*\]/g)) breiten.set(+m[1], +m[2]);
    const fertig = {zeichen, breiten, standard: +(/\/DW (\d+)/.exec(cid.dict) || [0, 1000])[1]};
    schriften.set(nr, fertig);
    return fertig;
  };
  return seitenObjekte(p).map(seite => {
    const mittelDerSeite = (verweis(p, seite.dict, "Resources") || seite).dict;
    const namen = Object.fromEntries([.../\/Font\s*<<([^>]*)>>/.exec(mittelDerSeite)[1].matchAll(/\/(\w+)\s+(\d+) 0 R/g)].map(m => [m[1], schrift(+m[2])]));
    const inhalt = verweis(p, seite.dict, "Contents").daten.toString("latin1"), zeilen = [], stapel = [];
    let f = null, gr = 0, x = 0, y = 0;
    const zeige = teile => {
      let text = "", w = 0;
      for (const t of teile) {
        if (typeof t === "number") { w -= t * gr / 1000; continue; }
        for (const h of t.match(/.{4}/g) || []) { const g = parseInt(h, 16); text += f.zeichen.get(g) ?? "\ufffd"; w += (f.breiten.get(g) ?? f.standard) * gr / 1000; }
      }
      zeilen.push({x, y, w, gr, text});
    };
    for (const m of inhalt.matchAll(/<([0-9A-Fa-f]*)>|(\[)|(\])|\/(\w+)|([-+]?\d*\.?\d+)|([A-Za-z*]+)/g)) {
      if (m[1] !== undefined) stapel.push({hex: m[1]});
      else if (m[2]) stapel.push("[");
      else if (m[3]) stapel.push({feld: stapel.splice(stapel.lastIndexOf("[")).slice(1)});
      else if (m[4]) stapel.push({name: m[4]});
      else if (m[5]) stapel.push(+m[5]);
      else {
        const op = m[6];
        if (op === "BT") { x = 0; y = 0; }
        else if (op === "Tf") { gr = stapel.pop(); f = namen[stapel.pop().name]; assert.ok(f, "Schrift der Seite ist in ihren Mitteln vereinbart"); }
        else if (op === "Td") { const dy = stapel.pop(), dx = stapel.pop(); x += dx; y += dy; }
        else if (op === "Tj") zeige([stapel.pop().hex]);
        else if (op === "TJ") zeige(stapel.pop().feld.map(t => typeof t === "number" ? t : t.hex));
        stapel.length = 0;
      }
    }
    return zeilen;
  });
}
const ganzerText = seiten => seiten.map(z => z.map(t => t.text).join("\n")).join("\n");
const anzahlZeichen = (seiten, zeichen) => ganzerText(seiten).split(zeichen).length - 1;

// Nichts läuft aus dem Blatt: mindestens 2 cm Rand links und rechts, 1 cm oben und unten; und in einer Zeile
// überdeckt kein Textstück das nächste (ein zu langes Wort überdruckte sonst den Betrag).
function pruefeLage(p, wozu) {
  const seiten = seitenTexte(p), objekte = seitenObjekte(p);
  seiten.forEach((zeilen, i) => {
    const [, , breite, hoehe] = /\/MediaBox\s*\[([^\]]*)\]/.exec(objekte[i].dict)[1].trim().split(/\s+/).map(Number);
    assert.ok(zeilen.length > 0, `${wozu}: Seite ${i + 1} ist nicht leer`);
    for (const z of zeilen) {
      const wo = `${wozu}, Seite ${i + 1}, „${z.text.slice(0, 40)}“ bei x ${z.x.toFixed(1)} bis ${(z.x + z.w).toFixed(1)}, y ${z.y.toFixed(1)}`;
      assert.ok(z.x >= 56.6 && z.x + z.w <= breite - 56.6, "Text läuft seitlich aus dem Blatt: " + wo);
      assert.ok(z.y >= 28.3 && z.y + z.gr <= hoehe - 28.3, "Text läuft oben oder unten aus dem Blatt: " + wo);
    }
    const jeZeile = new Map();
    for (const z of zeilen) { const k = z.y.toFixed(1); jeZeile.set(k, [...(jeZeile.get(k) || []), z]); }
    for (const stuecke of jeZeile.values()) stuecke.sort((a, b) => a.x - b.x).forEach((z, j) => {
      if (j) assert.ok(z.x >= stuecke[j - 1].x + stuecke[j - 1].w - 0.5, `${wozu}, Seite ${i + 1}: „${stuecke[j - 1].text.slice(0, 30)}“ und „${z.text.slice(0, 30)}“ überdecken sich`);
    });
  });
  return seiten;
}

// ---------------------------------------------------------------------------------------------- Beispiele
const VIELE = Array.from({length: 45}, (_, i) => ({text: `Position ${i + 1} mit einer langen Bezeichnung, die umbrochen werden muss, weil sie nicht in eine Zeile passt`, betrag: `${100 + i},99`}));
const FAELLE = {
  kurz: eingabe(),
  en16931: eingabe({absender: {telefon: ""}}),
  lang: eingabe({nummer: "2026-002", positionen: VIELE}),
};
const erzeugt = {};
async function rechnung(name) {                                                    // jede Beispielrechnung nur einmal erzeugen
  const a = await (erzeugt[name] ||= E.erzeuge(FAELLE[name], mittel, JETZT));
  assert.equal(a.ok, true, `${name}: ${JSON.stringify(a.fehler)}`);
  return {a, p: pdfLies(a.pdf)};
}

// Erzeugt die Rechnung in einem eigenen Faden und bricht ihn nach der Zeitgrenze ab. Nur so fällt auch ein Satz
// auf, der in einer Endlosschleife hängt – die Zeitgrenze des Testläufers greift bei rechnendem Code nicht.
const FADEN = `
const {parentPort, workerData} = require("node:worker_threads");
const {lade} = require(workerData.kern);
const {E, mittel} = lade();
E.erzeuge(workerData.eingabe, mittel, new Date(workerData.jetzt)).then(a => parentPort.postMessage(a),
  x => parentPort.postMessage({ok: false, fehler: ["wirft: " + (x && x.stack || x)]}));`;
function erzeugeMitZeitgrenze(e, ms) {
  return new Promise((fertig, abbruch) => {
    const faden = new Worker(FADEN, {eval: true, workerData: {kern: require.resolve("./kern.js"), eingabe: e, jetzt: JETZT.getTime()}});
    const uhr = setTimeout(() => { faden.terminate(); abbruch(new Error(`nach ${ms} ms noch keine PDF – der Satz hängt`)); }, ms);
    faden.once("message", a => { clearTimeout(uhr); faden.terminate(); fertig(a); });
    faden.once("error", x => { clearTimeout(uhr); abbruch(x); });
  });
}

// ---------------------------------------------------------------------------------------------- Aufbau der Datei
for (const name of Object.keys(FAELLE)) test(`PDF ${name}: beginnt mit %PDF-1.7, endet mit %%EOF, die Querverweistabelle zeigt auf echte Objekte`, async () => {
  const {a, p} = await rechnung(name);
  const kopf = Buffer.from(a.pdf.buffer, a.pdf.byteOffset, 16);
  assert.equal(kopf.subarray(0, 8).toString("latin1"), "%PDF-1.7");
  assert.ok(kopf[9] === 0x25 && kopf.subarray(10, 14).every(byte => byte > 127), "zweite Zeile: Kommentar mit vier Bytes über 127 (Kennzeichen einer Binärdatei)");
  assert.match(p.s.slice(-8), /%%EOF\r?\n?$/);
  // pdfLies hat jeden Eintrag der Tabelle gegen sein Objekt geprüft; dazu: Größe, Wurzel, Kennung, nichts Unerlaubtes
  assert.equal(+/\/Size (\d+)/.exec(p.trailer)[1], p.anzahl, "/Size im Trailer = Zahl der Einträge");
  assert.equal(p.objekte.size, p.anzahl - 1);
  assert.ok(p.erstesObjekt < 32, "das erste Objekt folgt unmittelbar auf den Dateikopf");
  assert.match(katalog(p).dict, /\/Type\s*\/Catalog/);
  assert.match(p.trailer, /\/ID\s*\[\s*<[0-9A-Fa-f]{32}>\s*<[0-9A-Fa-f]{32}>\s*\]/, "Kennung der Datei (für PDF/A Pflicht)");
  assert.ok(verweis(p, p.trailer, "Info"), "Angaben zum Dokument");
  assert.doesNotMatch(p.s.slice(p.s.lastIndexOf("trailer")), /\/Encrypt/, "nicht verschlüsselt");
  for (const o of p.objekte.values()) assert.doesNotMatch(o.dict, /\/JavaScript|\/JS\b|\/Launch|\/LZWDecode/, `Objekt ${o.nr}: in PDF/A unzulässig`);
});

test("PDF: gleiche Eingabe und gleiche Zeit ergeben dieselbe Datei; die übergebene Zeit steht in den Metadaten", async () => {
  const [a, b] = [await E.erzeuge(eingabe(), mittel, JETZT), await E.erzeuge(eingabe(), mittel, JETZT)];
  assert.deepEqual(Buffer.from(a.pdf), Buffer.from(b.pdf));
  const p = pdfLies(a.pdf);
  assert.ok(verweis(p, katalog(p).dict, "Metadata").daten.toString("utf8").includes("2026-12-02T10:30:00"), "XMP nennt die übergebene Zeit, nicht die Uhr des Rechners");
  assert.match(verweis(p, p.trailer, "Info").dict, /\/CreationDate\s*\(D:20261202103000/);
});

// ---------------------------------------------------------------------------------------------- Anhang
for (const name of Object.keys(FAELLE)) test(`PDF ${name}: genau ein Anhang mit dem richtigen Namen, entpackt bytegleich die XML`, async () => {
  const {a, p} = await rechnung(name), datei = anhangName(a.profil);
  assert.equal(datei, name === "en16931" ? "factur-x.xml" : "xrechnung.xml");
  const anhaenge = finde(p, /\/Type\s*\/Filespec/), eingebettet = finde(p, /\/Type\s*\/EmbeddedFile/);
  assert.equal(anhaenge.length, 1, "genau eine Dateiangabe");
  assert.equal(eingebettet.length, 1, "genau eine eingebettete Datei");
  const fs = anhaenge[0];
  assert.match(fs.dict, new RegExp(`/F\\s*\\(${datei.replace(".", "\\.")}\\)`), "Dateiname /F");
  assert.match(fs.dict, new RegExp(`/UF\\s*\\(${datei.replace(".", "\\.")}\\)`), "Dateiname /UF");
  const ef = /\/EF\s*<<([^>]*)>>/.exec(fs.dict)[1];
  assert.equal(verweis(p, ef, "F"), eingebettet[0], "/EF /F zeigt auf die eingebettete Datei");
  assert.equal(verweis(p, ef, "UF") || eingebettet[0], eingebettet[0]);
  assert.match(eingebettet[0].dict, /\/Subtype\s*\/(?:text|application)#2Fxml/, "Art der Datei: XML");
  assert.deepEqual(Buffer.from(eingebettet[0].daten), Buffer.from(a.xml), "der entpackte Anhang ist bytegleich die XML");
  const groesse = /\/Size (\d+)/.exec(eingebettet[0].dict);
  if (groesse) assert.equal(+groesse[1], a.xml.length, "/Size nennt die Länge der XML");
  // der Namensbaum des Dokuments führt den Anhang unter demselben Namen
  const namen = /\/EmbeddedFiles\s*<<\s*\/Names\s*\[([^\]]*)\]/.exec(katalog(p).dict);
  assert.ok(namen, "Namensbaum /EmbeddedFiles im Katalog");
  assert.match(namen[1], new RegExp(`^\\s*\\(${datei.replace(".", "\\.")}\\)\\s*${fs.nr} 0 R\\s*$`), "genau ein Eintrag im Namensbaum");
});

for (const name of ["kurz", "en16931"]) test(`PDF ${name}: der Anhang ist als /Alternative mit dem Dokument verknüpft`, async () => {
  const {p} = await rechnung(name), fs = finde(p, /\/Type\s*\/Filespec/)[0];
  assert.match(fs.dict, /\/AFRelationship\s*\/Alternative/);
  assert.match(katalog(p).dict, new RegExp(`/AF\\s*\\[\\s*${fs.nr} 0 R\\s*\\]`), "/AF im Katalog zeigt auf den Anhang");
});

// ---------------------------------------------------------------------------------------------- Metadaten, Farbprofil, Schriften
for (const name of ["kurz", "en16931"]) test(`PDF ${name}: XMP nennt PDF/A-3 B, das Profil und den Dateinamen`, async () => {
  const {a, p} = await rechnung(name), md = verweis(p, katalog(p).dict, "Metadata");
  assert.ok(md && md.daten, "Metadatenstrom im Katalog");
  assert.match(md.dict, /\/Type\s*\/Metadata/);
  assert.match(md.dict, /\/Subtype\s*\/XML/);
  const xmp = md.daten.toString("utf8");
  assert.match(xmp, /<pdfaid:part>3<\/pdfaid:part>|pdfaid:part="3"/, "PDF/A Teil 3");
  assert.match(xmp, /<pdfaid:conformance>B<\/pdfaid:conformance>|pdfaid:conformance="B"/, "Stufe B");
  const fx = tag => (new RegExp(`<fx:${tag}>([^<]*)</fx:${tag}>`).exec(xmp) || [])[1];
  assert.equal(fx("ConformanceLevel"), a.profil === "xrechnung" ? "XRECHNUNG" : "EN 16931", "Profil");
  assert.equal(fx("DocumentFileName"), anhangName(a.profil), "Dateiname des Anhangs");
  assert.equal(fx("DocumentType"), "INVOICE");
  assert.match(fx("Version") || "", /^\d/);
  assert.ok(xmp.includes("urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"), "Namensraum der Factur-X-Angaben");
  assert.ok(xmp.includes(a.nummer), "die Rechnungsnummer steht im Titel");
});

test("PDF: Sonderzeichen in Nummer und Namen verderben die Metadaten nicht", async () => {
  const a = await E.erzeuge(eingabe({nummer: "R&D <7>", absender: {name: "Müller & Söhne"}, empfaenger: {name: `Bau "Nord" & <Süd>`}}), mittel, JETZT);
  assert.equal(a.ok, true, JSON.stringify(a.fehler));
  const p = pdfLies(a.pdf), xmp = verweis(p, katalog(p).dict, "Metadata").daten.toString("utf8");
  assert.doesNotMatch(xmp, /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/, "kein loses & in den Metadaten");
  assert.ok(xmp.includes("R&amp;D &lt;7"), "die Nummer steht maskiert im Titel");
  assert.doesNotMatch(xmp, /<7>/);
});

test("PDF: Ausgabefarbprofil vorhanden und eingebettet", async () => {
  const {p} = await rechnung("kurz");
  const absicht = /\/OutputIntents\s*\[\s*(\d+) 0 R\s*\]/.exec(katalog(p).dict);
  assert.ok(absicht, "/OutputIntents im Katalog");
  const oi = p.objekte.get(+absicht[1]);
  assert.match(oi.dict, /\/Type\s*\/OutputIntent/);
  assert.match(oi.dict, /\/S\s*\/GTS_PDFA1/);
  const profil = verweis(p, oi.dict, "DestOutputProfile");
  assert.ok(profil && profil.daten, "Farbprofil als Strom");
  assert.match(profil.dict, /\/N 3\b/, "drei Farbkanäle (RGB)");
  assert.equal(profil.daten.subarray(36, 40).toString("latin1"), "acsp", "ICC-Kennzeichen");
  assert.deepEqual(Buffer.from(profil.daten), Buffer.from(mittel.icc), "das Profil der Seite, unverändert");
});

for (const name of ["kurz", "lang"]) test(`PDF ${name}: Schriften eingebettet, mit Zeichenzuordnung`, async () => {
  const {p} = await rechnung(name);
  const schriften = finde(p, /\/Type\s*\/Font\b/), zusammengesetzt = schriften.filter(o => /\/Subtype\s*\/Type0/.test(o.dict));
  assert.equal(zusammengesetzt.length, 2, "normale und fette Schrift");
  assert.equal(schriften.length, 4, "nur diese beiden Schriften, je mit ihrer Unterschrift – keine Standardschrift ohne Einbettung");
  for (const f of zusammengesetzt) {
    assert.ok(verweis(p, f.dict, "ToUnicode")?.daten, "Zuordnung der Zeichen (/ToUnicode), damit sich Text markieren und suchen lässt");
    const cid = p.objekte.get(+/\/DescendantFonts\s*\[\s*(\d+) 0 R/.exec(f.dict)[1]);
    assert.match(cid.dict, /\/Subtype\s*\/CIDFontType2/);
    const datei = verweis(p, verweis(p, cid.dict, "FontDescriptor").dict, "FontFile2");
    assert.ok(datei && datei.daten.length > 1000, "Schriftdatei eingebettet");
    assert.equal(datei.daten.readUInt32BE(0), 0x00010000, "TrueType");
    const namen = [f, cid, verweis(p, cid.dict, "FontDescriptor")].map(o => /\/(?:BaseFont|FontName)\s*\/(\S+)/.exec(o.dict)[1]);
    assert.ok(namen.every(n => n === namen[0]), "derselbe Schriftname in allen drei Einträgen");
    assert.match(namen[0], /^[A-Z]{6}\+/, "Teilschrift mit sechs Buchstaben vor dem Namen");
  }
  // jede Seite benutzt nur Schriften, die sie vereinbart (seitenTexte prüft das beim Lesen)
  assert.ok(seitenTexte(p).every(z => z.length > 0));
});

test("PDF: ohne Verdichtung im Browser (kein CompressionStream) entsteht dieselbe Rechnung unverdichtet", async () => {
  const merk = Object.getOwnPropertyDescriptor(globalThis, "CompressionStream");
  let a;
  try {
    Object.defineProperty(globalThis, "CompressionStream", {value: undefined, configurable: true, writable: true});
    a = await E.erzeuge(eingabe(), mittel, JETZT);
  } finally {
    if (merk) Object.defineProperty(globalThis, "CompressionStream", merk); else delete globalThis.CompressionStream;
  }
  assert.equal(a.ok, true, JSON.stringify(a.fehler));
  const p = pdfLies(a.pdf), {a: b, p: q} = await rechnung("kurz");
  assert.equal(finde(p, /\/FlateDecode/).length, 0, "kein verdichteter Strom");
  assert.ok(finde(q, /\/FlateDecode/).length > 0, "mit CompressionStream wird verdichtet");
  assert.deepEqual(Buffer.from(finde(p, /\/Type\s*\/EmbeddedFile/)[0].daten), Buffer.from(b.xml), "derselbe Anhang");
  assert.equal(ganzerText(seitenTexte(p)), ganzerText(seitenTexte(q)), "derselbe Text");
});

// ---------------------------------------------------------------------------------------------- Schriften als Buffer
test("PDF: Schriften als Node-Buffer und als Uint8Array ergeben dieselbe PDF, die übergebenen Schriften bleiben unverändert", async () => {
  const alsBuffer = {normal: Buffer.from(mittel.normal), fett: Buffer.from(mittel.fett), icc: Buffer.from(mittel.icc)};
  const a = await E.erzeuge(eingabe(), mittel, JETZT), b = await E.erzeuge(eingabe(), alsBuffer, JETZT);
  assert.equal(b.ok, true, JSON.stringify(b.fehler));
  assert.ok(Buffer.compare(Buffer.from(a.pdf), Buffer.from(b.pdf)) === 0, "die PDF aus Buffer-Schriften weicht ab");
  for (const k of ["normal", "fett", "icc"]) assert.ok(Buffer.compare(alsBuffer[k], Buffer.from(mittel[k])) === 0, `die übergebene Datei „${k}“ wurde verändert`);
  // und ein zweiter Lauf mit denselben Buffern ergibt wieder dasselbe
  const c = await E.erzeuge(eingabe(), alsBuffer, JETZT);
  assert.ok(Buffer.compare(Buffer.from(a.pdf), Buffer.from(c.pdf)) === 0, "zweiter Lauf mit denselben Buffern weicht ab");
});

// ---------------------------------------------------------------------------------------------- Seiten und Text
test("Seiten: eine kurze Rechnung hat eine Seite im Format A4, ohne Seitenzeile", async () => {
  const {a, p} = await rechnung("kurz"), seiten = seitenObjekte(p);
  assert.equal(a.seiten, 1);
  assert.equal(seiten.length, 1);
  assert.equal(finde(p, /\/Type\s*\/Page\b(?!s)/).length, 1);
  assert.match(verweis(p, katalog(p).dict, "Pages").dict, /\/Count 1\b/);
  const [x0, y0, b, h] = /\/MediaBox\s*\[([^\]]*)\]/.exec(seiten[0].dict)[1].trim().split(/\s+/).map(Number);
  assert.deepEqual([x0, y0, Math.round(b), Math.round(h)], [0, 0, 595, 842], "A4 in Punkt");
  const zeilen = pruefeLage(p, "kurz")[0], unterste = zeilen.reduce((u, z) => z.y < u.y ? z : u);
  assert.ok(!unterste.text.includes(a.nummer), "einseitig: keine Seitenzeile unter dem Brief");
});

test("Seiten: Der Brief nennt Nummer, Empfänger, Beträge und IBAN – dieselben Beträge wie die XML", async () => {
  const {a, p} = await rechnung("kurz"), text = ganzerText(seitenTexte(p));
  for (const teil of [a.nummer, "Beispiel GmbH", "Hauptstraße 5", "10115 Berlin", "Max Mustermann", "DE89 3704 0044 0532 0130 00", "12/345/67890",
    a.summen.netto, a.summen.steuer, a.summen.brutto, "300,00", "38,40"]) assert.ok(text.includes(teil), `im Brief fehlt „${teil}“`);
  assert.ok(!text.includes("\ufffd"), "jedes gesetzte Zeichen lässt sich über /ToUnicode zurücklesen");
  assert.deepEqual([a.summen.netto, a.summen.steuer, a.summen.brutto], ["338,40", "64,30", "402,70"]);
});

test("Seiten: eine sehr lange Rechnung läuft über mehrere Seiten, nichts geht verloren", async () => {
  const {a, p} = await rechnung("lang"), seiten = seitenObjekte(p);
  assert.ok(a.seiten > 1, "mehr als eine Seite");
  assert.equal(seiten.length, a.seiten);
  assert.equal(finde(p, /\/Type\s*\/Page\b(?!s)/).length, a.seiten);
  assert.match(verweis(p, katalog(p).dict, "Pages").dict, new RegExp(`/Count ${a.seiten}\\b`));
  assert.equal(new Set(seiten.map(s => verweis(p, s.dict, "Contents").nr)).size, a.seiten, "jede Seite hat ihren eigenen Inhalt");
  const texte = pruefeLage(p, "lang"), text = ganzerText(texte);
  for (let i = 0; i < VIELE.length; i++) assert.ok(text.includes(`${100 + i},99`), `Betrag der Position ${i + 1} steht im Brief`);
  assert.ok(text.includes(a.summen.brutto), "Gesamtbetrag steht im Brief");
});

test("Seiten: mehrseitig trägt jede Seite unten eine Zeile mit Rechnungsnummer und Seitenzahl", async () => {
  const {a, p} = await rechnung("lang"), texte = seitenTexte(p);
  texte.forEach((zeilen, i) => {
    const unterste = zeilen.reduce((u, z) => z.y < u.y ? z : u);
    assert.ok(unterste.text.includes(a.nummer), `Seite ${i + 1}: unterste Zeile „${unterste.text}“ nennt die Rechnungsnummer ${a.nummer} nicht`);
    assert.match(unterste.text.replace(a.nummer, ""), new RegExp(`\\b${i + 1}\\b\\D+\\b${a.seiten}\\b`), `Seite ${i + 1}: „Seite ${i + 1} von ${a.seiten}“ erwartet`);
    assert.equal(zeilen.filter(z => Math.abs(z.y - unterste.y) < 0.5).length, 1, "die Seitenzeile steht für sich, unter dem Brief");
    assert.ok(zeilen.every(z => z === unterste || z.y > unterste.y + 12), "Abstand zwischen Brief und Seitenzeile");
  });
});

test("PDF: Zeichen, die die Schrift nicht drucken kann, werden gemeldet statt verschluckt", async () => {
  const a = await E.erzeuge(eingabe({leistung: "Beratung 日本 im Dezember"}), mittel, JETZT);
  assert.equal(a.ok, false);
  assert.equal(a.pdf, undefined);
  assert.ok(a.fehler.length >= 1 && a.fehler.some(f => /日|65E5/.test(f)), "die Meldung nennt das Zeichen: " + JSON.stringify(a.fehler));
});

// ---------------------------------------------------------------------------------------------- lange Texte
// Wörter ohne Leerzeichen sind hier höchstens 2.000 Zeichen lang. „Q“ kommt im übrigen Brief nicht vor – so lässt
// sich zählen, ob das ganze Wort im Brief steht, gleich wie es umbrochen wurde.
const wort = n => "Q".repeat(n);
const verweisWort = n => ("https://www.beispiel.example/akte/" + "QQQQQQQQQ/".repeat(Math.ceil(n / 10))).slice(0, n);
const qs = s => s.split("Q").length - 1;
const LANG = {
  "Wort von 2.000 Zeichen in der Leistungsbeschreibung": [eingabe({leistung: wort(2000)}), 2000],
  "Wort von 2.000 Zeichen in einer Position": [eingabe({positionen: [{text: wort(2000), betrag: "100"}, {text: "Fahrtkosten", betrag: "38,40"}]}), 2000],
  "Verweis von 300 Zeichen in einer Position (Trennstellen nach „/“)": [eingabe({positionen: [{text: verweisWort(300), betrag: "100"}]}), qs(verweisWort(300))],
  "Wort von 300 Zeichen in Name und Straße des Empfängers": [eingabe({empfaenger: {name: wort(300), strasse: wort(120)}}), 420],
  "sehr lange Leistungsbeschreibung (über eine Seite)": [eingabe({leistung: "die Q-Beratung im Rahmen der Restrukturierung einschließlich Unternehmensbewertung und Dokumentation ".repeat(80).trim()}), 80],
  "sehr lange Bezeichnung einer Position (über eine Seite)": [eingabe({positionen: [{text: "eine sehr lange Q-Bezeichnung der Position ".repeat(150).trim(), betrag: "100"}]}), 150],
  "lange Rechnungsnummer, Referenz, Anrede und Ortszeile": [eingabe({nummer: "RE-" + wort(117), anrede: "Sehr geehrte Frau Professorin Dr. Q, ".repeat(8).trim(),
    empfaenger: {referenz: "Bestellung " + wort(150)}, absender: {ortszeile: "Musterstadt an der Q ".repeat(12).trim()}}), 117 + 8 + 150 + 12],
  "lange Angaben des Absenders (Name, Bank, Kontoinhaber, Steuernummer, Unterzeile)": [eingabe({absender: {name: "Q und Partner Gesellschaft für Beratung ".repeat(6).trim(),
    bank: "Q-Bank ".repeat(40).trim(), kontoinhaber: "Kanzlei Q ".repeat(30).trim(), steuernummer: "12/345/67890 " + "Q".repeat(200), land: "AT", plz: "1010",
    unterzeile: "elektronisch unterzeichnet von Q ".repeat(10).trim()}}), null],
  "lange Nummer auf mehreren Seiten": [eingabe({nummer: "RE-" + wort(117), positionen: VIELE}), null],
};
for (const [name, [e, erwartet]] of Object.entries(LANG)) test(`Lange Texte: ${name} – eine PDF entsteht in der Zeit, alles bleibt auf dem Blatt`, async () => {
  const a = await erzeugeMitZeitgrenze(e, 10000);
  assert.equal(a.ok, true, JSON.stringify(a.fehler));
  const p = pdfLies(a.pdf), texte = pruefeLage(p, name);
  assert.equal(texte.length, a.seiten);
  // gezählt wird nur, wo die Rechnungsnummer selbst kein „Q“ enthält oder die Rechnung einseitig bleibt (keine Seitenzeile)
  if (erwartet !== null) assert.equal(anzahlZeichen(texte, "Q"), erwartet, "der lange Text steht vollständig im Brief, kein Zeichen fehlt oder steht doppelt");
  for (const pos of e.positionen) if (pos.betrag) assert.ok(ganzerText(texte).includes(E.geld(E.dez(pos.betrag, "") / 100n)), `der Betrag ${pos.betrag} bleibt sichtbar`);
  assert.ok(ganzerText(texte).includes(a.summen.brutto), "der Gesamtbetrag bleibt sichtbar");
});
