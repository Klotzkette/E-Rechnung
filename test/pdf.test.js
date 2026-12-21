// Die PDF der Rechnung (PDF/A-3 mit eingebetteter XML, ZUGFeRD/Factur-X): der Teil, den Menschen lesen und
// den Programme als Träger der XML öffnen.
//
// Gesichert wird der Aufbau, an dem Lesbarkeit und Anerkennung hängen: Kopf und Ende der Datei, eine
// Querverweistabelle, die auf echte Objekte zeigt, genau ein Anhang mit dem vorgeschriebenen Namen und
// bytegleich der XML, die Metadaten (PDF/A-3 B, Profil, Dateiname), das Ausgabefarbprofil, eingebettete
// Schriften (mit Umriss für jedes gesetzte Zeichen), bis zu drei A4-Seiten, vollständigen Text bei 11 pt
// und die Zurückweisung zu umfangreicher Eingaben. Dazu der Inhalt des Briefs: die Tage, die Beträge und die
// Kennungen, die eine Rechnung nennen muss. Und: In jeder Zeitzone entsteht dieselbe Rechnung.
//
// Gelesen wird die PDF mit einem eigenen kleinen Leser (nur node:zlib). Geprüft werden Aufbau, Lage und
// Inhalt des Textes, kein Abzug der ganzen Datei – Wortlaut und Feinheiten des Satzes dürfen sich ändern.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const zlib = require("node:zlib");
const {Worker} = require("node:worker_threads");
const {spawn} = require("node:child_process");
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
// Dazu unter .schriften je Schrift: die im Text benutzten Glyphen (gids) und die eingebettete Schriftdatei (datei).
function seitenTexte(p) {
  const schriften = new Map();
  const schrift = nr => {
    if (schriften.has(nr)) return schriften.get(nr);
    const f = p.objekte.get(nr), zeichen = new Map(), breiten = new Map();
    for (const m of verweis(p, f.dict, "ToUnicode").daten.toString("latin1").matchAll(/<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]+)>/g))
      zeichen.set(parseInt(m[1], 16), String.fromCharCode(...m[2].match(/.{4}/g).map(h => parseInt(h, 16))));
    const cid = p.objekte.get(+/\/DescendantFonts\s*\[\s*(\d+) 0 R/.exec(f.dict)[1]);
    for (const m of /\/W\s*\[([\s\S]*?)\]\s*\//.exec(cid.dict)[1].matchAll(/(\d+)\s*\[\s*(\d+)\s*\]/g)) breiten.set(+m[1], +m[2]);
    const fertig = {zeichen, breiten, standard: +(/\/DW (\d+)/.exec(cid.dict) || [0, 1000])[1], gids: new Set(),
      datei: verweis(p, verweis(p, cid.dict, "FontDescriptor").dict, "FontFile2").daten};
    schriften.set(nr, fertig);
    return fertig;
  };
  const seiten = seitenObjekte(p).map(seite => {
    const mittelDerSeite = (verweis(p, seite.dict, "Resources") || seite).dict;
    const namen = Object.fromEntries([.../\/Font\s*<<([^>]*)>>/.exec(mittelDerSeite)[1].matchAll(/\/(\w+)\s+(\d+) 0 R/g)].map(m => [m[1], schrift(+m[2])]));
    const inhalt = verweis(p, seite.dict, "Contents").daten.toString("latin1"), zeilen = [], stapel = [];
    let f = null, gr = 0, x = 0, y = 0;
    const zeige = teile => {
      let text = "", w = 0;
      for (const t of teile) {
        if (typeof t === "number") { w -= t * gr / 1000; continue; }
        for (const h of t.match(/.{4}/g) || []) { const g = parseInt(h, 16); f.gids.add(g); text += f.zeichen.get(g) ?? "\ufffd"; w += (f.breiten.get(g) ?? f.standard) * gr / 1000; }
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
  seiten.schriften = [...schriften.values()];
  return seiten;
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
const VIELE = Array.from({length: 120}, (_, i) => ({text: `Position ${i + 1} mit einer langen Bezeichnung, die umbrochen werden muss, weil sie nicht in eine Zeile passt`, betrag: `${100 + i},99`}));
const FAELLE = {
  kurz: eingabe(),
  en16931: eingabe({absender: {telefon: ""}}),
  lang: eingabe({nummer: "2026-002", positionen: VIELE.slice(0, 4)}),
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
for (const name of Object.keys(FAELLE)) test(`PDF ${name}: beginnt mit %PDF-1.x, endet mit %%EOF, die Querverweistabelle zeigt auf echte Objekte`, async () => {
  const {a, p} = await rechnung(name);
  const kopf = Buffer.from(a.pdf.buffer, a.pdf.byteOffset, 16);
  assert.match(kopf.subarray(0, 9).toString("latin1"), /^%PDF-1\.[4-7]\n$/, "Dateikopf mit einer Fassung, die PDF/A-3 erlaubt");
  assert.ok(kopf[9] === 0x25 && kopf.subarray(10, 14).every(byte => byte > 127), "zweite Zeile: Kommentar mit vier Bytes über 127 (Kennzeichen einer Binärdatei)");
  assert.match(p.s.slice(-8), /%%EOF\r?\n?$/);
  // pdfLies hat jeden Eintrag der Tabelle gegen sein Objekt geprüft; dazu: Größe, Wurzel, Kennung, nichts Unerlaubtes
  assert.equal(+/\/Size (\d+)/.exec(p.trailer)[1], p.anzahl, "/Size im Trailer = Zahl der Einträge");
  assert.equal(p.objekte.size, p.anzahl - 1);
  assert.equal(finde(p, /\/AcroForm\b|\/FT\s*\/Sig\b/).length, 0, "kein leeres Signaturfeld");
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
  assert.match(eingebettet[0].dict, /\/Params\s*<<[^>]*\/ModDate\s*\(D:\d{14}/, "Änderungsdatum des Anhangs (/Params /ModDate), wie es Factur-X für die eingebettete XML verlangt");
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
  const klar = xmp.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(\w+));/g, (_, d, h, n) => d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'"}[n]);
  assert.ok(klar.includes("R&D <7>"), "die Nummer steht – maskiert – im Titel");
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
    assert.match(f.dict, /\/Encoding\s*\/Identity-H/, "der Text steht als Glyphennummern da (Identity-H)");
    assert.match(cid.dict, /\/CIDToGIDMap\s*(?:\/Identity|\d+ 0 R)/, "/CIDToGIDMap – in PDF/A für eingebettete TrueType-Schriften Pflicht");
    const datei = verweis(p, verweis(p, cid.dict, "FontDescriptor").dict, "FontFile2");
    assert.ok(datei && datei.daten.length > 1000, "Schriftdatei eingebettet");
    assert.equal(datei.daten.readUInt32BE(0), 0x00010000, "TrueType");
    assert.equal(+(/\/Length1 (\d+)/.exec(datei.dict) || [])[1], datei.daten.length, "/Length1 nennt die Länge der entpackten Schriftdatei");
    const namen = [f, cid, verweis(p, cid.dict, "FontDescriptor")].map(o => /\/(?:BaseFont|FontName)\s*\/(\S+)/.exec(o.dict)[1]);
    assert.ok(namen.every(n => n === namen[0]), "derselbe Schriftname in allen drei Einträgen");
    assert.match(namen[0], /^[A-Z]{6}\+/, "Teilschrift mit sechs Buchstaben vor dem Namen");
  }
  // jede Seite benutzt nur Schriften, die sie vereinbart (seitenTexte prüft das beim Lesen)
  assert.ok(seitenTexte(p).every(z => z.length > 0));
});

// Umrisse in einer TrueType-Datei: die Bytes des Umrisses je Glyphe, die Bestandteile zusammengesetzter Glyphen, die Breite
function umrisse(ttf) {
  const tab = {};
  for (let i = 0, n = ttf.readUInt16BE(4); i < n; i++) { const o = 12 + 16 * i; tab[ttf.toString("latin1", o, o + 4)] = [ttf.readUInt32BE(o + 8), ttf.readUInt32BE(o + 12)]; }
  for (const t of ["head", "hhea", "hmtx", "maxp", "loca", "glyf"]) assert.ok(tab[t] && tab[t][0] + tab[t][1] <= ttf.length, `eingebettete Schrift: Tabelle ${t} vorhanden und vollständig`);
  const lang = ttf.readInt16BE(tab.head[0] + 50) === 1, anzahl = ttf.readUInt16BE(tab.maxp[0] + 4);
  const jeGeviert = ttf.readUInt16BE(tab.head[0] + 18), mitVorschub = ttf.readUInt16BE(tab.hhea[0] + 34);
  const vorschub = g => ttf.readUInt16BE(tab.hmtx[0] + 4 * Math.min(g, mitVorschub - 1)) * 1000 / jeGeviert;   // Breite in Tausendsteln der Schriftgröße
  const ort = g => lang ? ttf.readUInt32BE(tab.loca[0] + 4 * g) : 2 * ttf.readUInt16BE(tab.loca[0] + 2 * g);
  const glyphe = g => {
    assert.ok(g < anzahl && ort(g) <= ort(g + 1) && ort(g + 1) <= tab.glyf[1], `eingebettete Schrift: Glyphe ${g} liegt in der Tabelle glyf`);
    return ttf.subarray(tab.glyf[0] + ort(g), tab.glyf[0] + ort(g + 1));
  };
  const teile = g => {
    const d = glyphe(g), aus = [];
    if (d.length < 10 || d.readInt16BE(0) >= 0) return aus;                        // einfache Glyphe: keine Bestandteile
    for (let p = 10; p + 4 <= d.length;) {
      const merker = d.readUInt16BE(p);
      aus.push(d.readUInt16BE(p + 2));
      p += 4 + (merker & 1 ? 4 : 2) + (merker & 8 ? 2 : merker & 0x40 ? 4 : merker & 0x80 ? 8 : 0);
      if (!(merker & 0x20)) break;
    }
    return aus;
  };
  return {anzahl, glyphe, teile, vorschub};
}

test("Schriften: jedes gesetzte Zeichen hat in der eingebetteten Schrift einen Umriss (sonst bliebe es unsichtbar) und dort dieselbe Breite wie im PDF", async () => {
  const a = await E.erzeuge(eingabe({leistung: "die Prüfung der Bücher für Ärzte, Öfen und Übergrößen", empfaenger: {name: "Müller & Söhne GmbH"}}), mittel, JETZT);
  assert.equal(a.ok, true, JSON.stringify(a.fehler));
  const seiten = seitenTexte(pdfLies(a.pdf));
  assert.equal(seiten.schriften.length, 2, "normale und fette Schrift werden benutzt");
  for (const f of seiten.schriften) {
    const u = umrisse(f.datei);
    let sichtbar = 0;
    const pruefe = (g, wozu, tiefe = 0) => {
      assert.ok(g < u.anzahl && u.glyphe(g).length > 0, `${wozu}: kein Umriss in der eingebetteten Schrift`);
      if (tiefe < 4) for (const teil of u.teile(g)) pruefe(teil, `${wozu}, Bestandteil ${teil}`, tiefe + 1);
    };
    for (const g of f.gids) {
      const zeichen = f.zeichen.get(g);
      // PDF/A verlangt, dass die Breiten im PDF (/W) zu denen der Schriftdatei passen – sonst setzt jeder Betrachter anders
      assert.ok(Math.abs((f.breiten.get(g) ?? f.standard) - u.vorschub(g)) <= 1, `Glyphe ${g} („${zeichen}“): Breite im PDF ${f.breiten.get(g)}, in der Schrift ${u.vorschub(g).toFixed(1)}`);
      if (!zeichen || !zeichen.trim()) continue;                                   // Leerzeichen haben keinen Umriss
      pruefe(g, `„${zeichen}“ (Glyphe ${g})`);
      sichtbar++;
    }
    assert.ok(sichtbar >= 5, "die Schrift wird im Brief benutzt");
  }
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
  // was eine Rechnung außerdem nennen muss: die Anschrift des Absenders, die Leistung, jede Position, Menge und Einzelpreis
  for (const teil of ["Musterstraße 1", "12345 Musterstadt", "Unternehmensberater", "Buchhaltung", "Beratung", "Honorar", "Fahrtkosten", "2,5", "120,00"])
    assert.ok(text.includes(teil), `im Brief fehlt „${teil}“`);
  assert.ok(!text.includes("\ufffd"), "jedes gesetzte Zeichen lässt sich über /ToUnicode zurücklesen");
  assert.deepEqual([a.summen.netto, a.summen.steuer, a.summen.brutto], ["338,40", "64,30", "402,70"]);
});

// ---------------------------------------------------------------------------------------------- Inhalt des Briefs
// Geprüft wird, WAS im Brief steht (Tage, Beträge, Kennungen) – nicht der Wortlaut drumherum.
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
// Nennt der Text diesen Tag? In Worten („2. Dezember 2026“) oder in Ziffern („02.12.2026“), auch über einen Zeilenwechsel hinweg
function nenntTag(text, iso) {
  const [j, m, t] = iso.split("-").map(Number);
  return new RegExp(`(?<![\\d.])0?${t}\\.\\s*(?:${MONATE[m - 1]}|0?${m}\\.)\\s*${j}(?!\\d)`).test(text);
}
// alle Geldbeträge eines Textes in deutscher Schreibweise (1.250,40), in der Reihenfolge des Briefs
const betraege = text => text.match(/(?<![\d.,])\d{1,3}(?:\.\d{3})*,\d{2}(?![\d,])/g) || [];
async function brief(mehr) {
  const a = await E.erzeuge(eingabe(mehr), mittel, JETZT);
  assert.equal(a.ok, true, JSON.stringify(a.fehler));
  return {a, text: ganzerText(pruefeLage(pdfLies(a.pdf), "Brief"))};
}

test("Brief: nennt Rechnungsdatum, Leistungsdatum und Fälligkeitstag", async () => {
  // die Leistungsbeschreibung nennt hier selbst kein Datum – sonst fände die Suche den Tag dort
  const {a, text} = await brief({leistung: "meine Beratung", leistung_von: "2026-11-17", zahlungsziel_tage: "14"});
  for (const [was, tag] of [["Rechnungsdatum", "2026-12-02"], ["Leistungsdatum", "2026-11-17"], ["Fälligkeitstag (2.12. + 14 Tage)", "2026-12-16"]])
    assert.ok(nenntTag(text, tag), `${was}: ${tag} steht nicht im Brief`);
  assert.ok(nenntTag(a.faellig, "2026-12-16"), `auch das Ergebnis nennt den Fälligkeitstag: „${a.faellig}“`);
  // über den Jahreswechsel
  assert.ok(nenntTag((await brief({leistung: "meine Beratung", zahlungsziel_tage: "30"})).text, "2027-01-01"), "2.12. + 30 Tage = 1. Januar 2027");
  // Leistungszeitraum: das Ende steht mit Monat und Jahr da; reicht er über den Jahreswechsel, auch der Anfang
  assert.ok(nenntTag((await brief({leistung: "meine Beratung", leistung_von: "2026-11-01", leistung_bis: "2026-11-30"})).text, "2026-11-30"), "Ende des Leistungszeitraums");
  const {text: jahre} = await brief({leistung: "meine Beratung", datum: "2027-01-20", leistung_von: "2026-12-15", leistung_bis: "2027-01-14"});
  for (const tag of ["2026-12-15", "2027-01-14", "2027-01-20"]) assert.ok(nenntTag(jahre, tag), `${tag} steht nicht im Brief`);
});

const BETRAGSFAELLE = {
  "19 %, nach Zeit und fest": [{}, ["120,00"], ["338,40", "64,30", "402,70"]],
  "7 %, Beträge mit Tausenderpunkt": [{absender: {ustsatz: "7"}, positionen: [{text: "Lektorat", stunden: "1,5", satz: "95"}, {text: "Druck", betrag: "1.250,40"}]}, ["95,00"], ["1.392,90", "97,50", "1.490,40"]],
  "eine einzige Position": [{positionen: [{text: "Pauschale", betrag: "2.000"}]}, [], ["2.000,00", "380,00", "2.380,00"]],
};
for (const [name, [mehr, saetze, summen]] of Object.entries(BETRAGSFAELLE)) test(`Brief ${name}: jeder genannte Betrag gehört zur Rechnung, zuletzt steht der Gesamtbetrag`, async () => {
  const {a, text} = await brief(mehr), posten = E.aufbereiten(eingabe(mehr), JETZT).r.pos.map(p => E.geld(p.netto));
  assert.deepEqual([a.summen.netto, a.summen.steuer, a.summen.brutto], summen);
  const erlaubt = new Set([...posten, ...summen, ...saetze]), genannt = betraege(text);
  for (const b of genannt) assert.ok(erlaubt.has(b), `im Brief steht der Betrag ${b}, der nicht zur Rechnung gehört (${[...erlaubt].join("; ")})`);
  for (const b of [...posten, a.summen.steuer, a.summen.brutto]) assert.ok(genannt.includes(b), `im Brief fehlt der Betrag ${b}`);
  assert.equal(genannt[genannt.length - 1], a.summen.brutto, "der zuletzt genannte Betrag ist der Gesamtbetrag (brutto) – die Zahl, die überwiesen wird");
});

test("Brief: nennt Steuersatz, USt-IdNr., Referenz, das Land eines Empfängers im Ausland, Stunden und den ungekürzten Stundensatz", async () => {
  const {text} = await brief({absender: {steuernummer: "", ustid: "DE123456789", ustsatz: "7"}, empfaenger: {land: "AT", plz: "1010", ort: "Wien", referenz: "PO 4711"},
    positionen: [{text: "Beratung", stunden: "1,5", satz: "133,3333"}]});
  assert.match(text, /(?<![\d,.])7\s*%/, "Steuersatz 7 %");
  assert.doesNotMatch(text, /(?<![\d,.])19\s*%/, "kein anderer Steuersatz");
  for (const teil of ["DE123456789", "PO 4711", "1010 Wien", "1,5", "133,3333", "200,00", "214,00"]) assert.ok(text.includes(teil), `im Brief fehlt „${teil}“`);
  assert.match(text, /Österreich|Austria|Autriche/i, "das Land steht in der Anschrift, wenn der Empfänger im Ausland sitzt");
  assert.match((await brief({})).text, /(?<![\d,.])19\s*%/, "Regelfall: Steuersatz 19 %");
});

test("Seiten: Alle Briefzeilen stehen bei 11 Punkt rechts und links innerhalb einer A4-Seite", async () => {
  const {p} = await rechnung("lang"), texte = pruefeLage(p, "lang");
  assert.equal(texte.length, 1);
  assert.ok(texte[0].every(zeile => zeile.gr === 11));
  for (const pos of FAELLE.lang.positionen) assert.ok(ganzerText(texte).includes(pos.betrag));
});

for (const [sprache, erwartet, laenge] of [["de", 2, 2500], ["en", 3, 5000]]) {
  test(`Eine Position über ${erwartet} Seiten (${sprache}): korrekte Fußzeilen, vollständiger Text und ein Betrag`, async () => {
    const text = "Q".repeat(laenge);
    const e = eingabe({sprache, empfaenger: {referenz: "REF"}, absender: {kontakt: "Buchhaltung"}, positionen: [{text, betrag: "75"}]});
    const a = await E.erzeuge({...e, format: "hybrid"}, mittel, JETZT);
    assert.ok(a.ok, JSON.stringify(a.fehler));
    const p = pdfLies(a.pdf), seiten = pruefeLage(p, "lange Position");
    assert.equal(a.seiten, erwartet);
    assert.equal(seiten.length, erwartet);
    assert.match(verweis(p, katalog(p).dict, "Pages").dict, new RegExp(`/Count ${erwartet}\\b`));
    assert.equal(anzahlZeichen(seiten, "Q"), laenge);
    assert.ok(seiten.filter(zeilen => zeilen.some(z => z.text.includes("Q"))).length > 1, "dieselbe Position wird über den Seitenwechsel weitergesetzt");
    for (const [i, zeilen] of seiten.entries()) {
      assert.ok(zeilen.every(z => z.gr === 11));
      const fuss = zeilen.at(-1), folio = sprache === "de" ? `Seite ${i + 1} von ${erwartet}` : `Page ${i + 1} of ${erwartet}`;
      assert.ok(fuss.text.includes(a.nummer) && fuss.text.endsWith(folio), fuss.text);
      assert.ok(zeilen.slice(0, -1).every(z => z.y > fuss.y + 12), "der Seitenfuß hat Abstand zum Brief");
    }
    const position = seiten.flat().filter(z => z.text === (sprache === "de" ? "75,00" : "75.00"));
    assert.equal(position.length, 1, "der Einzelbetrag erscheint nur einmal");
    const ende = seiten.flat().findLast(z => z.text.includes("Q"));
    assert.equal(position[0].y, ende.y, "der Betrag steht bei der letzten Zeile der Position");
    assert.ok(a.xmlText.includes(text));
    const xml = await E.erzeuge({...e, format: "xml"}, mittel, JETZT);
    assert.equal(xml.pdf, null);
    assert.equal(xml.seiten, erwartet);
    assert.equal(xml.xmlText, a.xmlText);
  });
}

test("Briefvorschau und Export verwenden denselben A4-Satz, auch mit lokal gewählter Unterschrift", async () => {
  // Synthetisches RGB-JPEG, ein einzelner dunkler Punkt auf Weiß.
  const bytes = Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/" +
    "2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEABADASIAAhEBAxEB/8QAFgABAQE" +
    "AAAAAAAAAAAAAAAAAAAMH/8QAHhAAAwEAAAcAAAAAAAAAAAAAAQIDAAQREiExMlH/xAAVAQEBAAAAAAAAAAAAAAAAAAAAAf/EABURAQEAAAAAAAAAAAAAAAAAAABB/9oADAMBAAIR" +
    "AxEAPwDf9OE2jw8pPZ7uiBWrQKGcgex6QBzPnsAPgGZrB//Z", "base64");
  const e = eingabe({signatur: {bytes, width: 16, height: 4}});
  const vorschau = E.briefLayout(e, mittel, JETZT), a = await E.erzeuge(e, mittel, JETZT);
  assert.ok(a.ok, JSON.stringify(a.fehler));
  assert.deepEqual(vorschau, a.layout);
  const seite = vorschau.pages[0], bild = seite.signature;
  assert.equal(bild.width / bild.height, 4);
  assert.ok(bild.y + bild.height < vorschau.height);
  const gesamt = seite.lines.flatMap(z => z.parts).filter(p => p.text === a.summen.brutto);
  assert.equal(gesamt.length, 1, "der Bruttobetrag steht genau einmal im Brief");
  assert.ok(gesamt[0].bold && gesamt[0].underline);
  const p = pdfLies(a.pdf), bilder = finde(p, /\/Subtype \/Image\b/);
  assert.equal(bilder.length, 1);
  assert.match(bilder[0].dict, /\/ColorSpace \[\/ICCBased/);
  assert.deepEqual(bilder[0].daten, bytes);
  const inhalt = verweis(p, seitenObjekte(p)[0].dict, "Contents").daten.toString("latin1");
  assert.ok(inhalt.includes(`q ${bild.width.toFixed(2)} 0 0 ${bild.height.toFixed(2)} ${bild.x.toFixed(2)} ${(vorschau.height - bild.y - bild.height).toFixed(2)} cm /Signatur Do Q`));
  const ohne = await E.erzeuge({...e, signatur: null}, mittel, JETZT);
  assert.equal(ohne.xmlText, a.xmlText);
  assert.equal(finde(pdfLies(ohne.pdf), /\/Subtype \/Image\b/).length, 0);
});

test("PDF: Zeichen, die die Schrift nicht drucken kann, werden gemeldet statt verschluckt", async () => {
  const a = await E.erzeuge(eingabe({leistung: "Beratung 日本 im Dezember"}), mittel, JETZT);
  assert.equal(a.ok, false);
  assert.equal(a.pdf, undefined);
  assert.ok(a.fehler.length >= 1 && a.fehler.some(f => /日|65E5/.test(f)), "die Meldung nennt das Zeichen: " + JSON.stringify(a.fehler));
});

// ---------------------------------------------------------------------------------------------- lange Texte
function groesstePassende(bis, erzeugeEingabe) {
  let min = 1, max = bis;
  assert.ok(E.passtAufSeite(erzeugeEingabe(min), mittel, JETZT));
  assert.equal(E.passtAufSeite(erzeugeEingabe(max), mittel, JETZT), false);
  while (min + 1 < max) {
    const n = Math.floor((min + max) / 2);
    if (E.passtAufSeite(erzeugeEingabe(n), mittel, JETZT)) min = n;
    else max = n;
  }
  return min;
}

for (const [feld, baue] of Object.entries({
  Leistung: s => ({leistung: s}),
  Position: s => ({positionen: [{text: s, betrag: "25,00"}]}),
  Empfaenger: s => ({empfaenger: {name: s, referenz: "REF"}}),
  Bank: s => ({absender: {bank: s}}),
})) test(`Seitengrenze für ${feld}: letztes Zeichen bleibt erhalten, nächstes Zeichen stoppt den Export`, async () => {
  // XRechnung nennt die elektronischen Kontaktangaben im Brief und kann deshalb
  // einen anderen Seitenumbruch haben als das einfache ZUGFeRD-Profil.
  for (const format of ["zugferd", "hybrid", "xml"]) {
    const ein = n => {
      const e = eingabe({empfaenger: {referenz: "REF"}, ...baue("Q".repeat(n))});
      e.absender.kontakt = "Buchhaltung";
      return {...e, format};
    };
    const n = groesstePassende(12000, ein);
    const a = await E.erzeuge(ein(n), mittel, JETZT);
    assert.ok(a.ok, JSON.stringify(a.fehler));
    assert.equal(a.seiten, 3);
    if (a.pdf) assert.equal(anzahlZeichen(pruefeLage(pdfLies(a.pdf), feld), "Q"), n);
    const aus = await E.erzeuge(ein(n + 1), mittel, JETZT);
    assert.deepEqual(aus.fehler, [E.seitenmeldung("de")]);
    assert.ok(!aus.pdf && !aus.xml);
  }
});

test("Seitengrenze misst Wortbreite und berücksichtigt auch unfertige Positionen", async () => {
  const zahl = zeichen => groesstePassende(40000, n => eingabe({leistung: zeichen.repeat(n)}));
  assert.ok(zahl("i") > zahl("W") * 2);
  const ein = n => eingabe({positionen: VIELE.slice(0, n)});
  const n = groesstePassende(VIELE.length, ein);
  assert.equal((await E.erzeuge(ein(n), mittel, JETZT)).seiten, 3);
  const zuViele = ein(n + 1);
  assert.equal((await E.erzeuge(zuViele, mittel, JETZT)).ok, false);
  zuViele.positionen = zuViele.positionen.map(p => ({...p, betrag: ""}));
  assert.equal(E.passtAufSeite(zuViele, mittel, JETZT), false);
});

test("Sehr lange Einfügungen ohne Leerzeichen werden zeitnah und vollständig abgelehnt", async () => {
  const a = await erzeugeMitZeitgrenze(eingabe({leistung: "Q".repeat(200000)}), 5000);
  assert.equal(a.ok, false);
  assert.deepEqual(a.fehler, [E.seitenmeldung("de")]);
  assert.ok(!a.pdf && !a.xml);
});

// ---------------------------------------------------------------------------------------------- Zeitzonen
// Die Tests laufen sonst in der Zeitzone des Rechners (auf Prüfrechnern meist UTC, beim Anwender Berlin). Ein Datum,
// das versehentlich in Ortszeit statt in UTC gerechnet wird, fällt nur in einer anderen Zone auf – deshalb entsteht
// dieselbe Rechnung hier noch einmal in eigenen Node-Prozessen mit anderer Zeitzone.
const ZONEN_SKRIPT = `
const {lade} = require(process.argv[1]);
const {E, mittel} = lade();
let ein = "";
process.stdin.setEncoding("utf8").on("data", d => ein += d).on("end", async () => {
  const {faelle, ms} = JSON.parse(ein), aus = [];
  for (const e of faelle) {
    const a = await E.erzeuge(e, mittel, new Date(ms));
    aus.push(a.ok ? {ok: true, xmlText: a.xmlText, namen: a.namen, faellig: a.faellig, pdf: Buffer.from(a.pdf).toString("base64")} : {ok: false, fehler: a.fehler});
  }
  process.stdout.write(JSON.stringify({versatz: -new Date(ms).getTimezoneOffset(), faelle: aus}));
});`;
function inZone(zone, faelle, ms) {
  return new Promise((fertig, abbruch) => {
    const umgebung = {...process.env, TZ: zone};
    delete umgebung.NODE_TEST_CONTEXT;                                             // das Kind ist kein Testlauf
    const kind = spawn(process.execPath, ["-e", ZONEN_SKRIPT, require.resolve("./kern.js")], {env: umgebung});
    let aus = "", meldung = "";
    const uhr = setTimeout(() => { kind.kill(); abbruch(new Error(`Zeitzone ${zone}: nach 60 s keine Antwort`)); }, 60000);
    kind.stdout.setEncoding("utf8").on("data", d => aus += d);
    kind.stderr.setEncoding("utf8").on("data", d => meldung += d);
    kind.on("error", x => { clearTimeout(uhr); abbruch(x); });
    kind.on("close", code => {
      clearTimeout(uhr);
      if (code !== 0) return abbruch(new Error(`Zeitzone ${zone}: der Prozess endet mit ${code}: ${meldung.slice(0, 2000)}`));
      fertig(JSON.parse(aus));
    });
    kind.stdin.end(JSON.stringify({faelle, ms}));
  });
}

const ZONEN = {"Pacific/Kiritimati": 840, "America/Los_Angeles": -480, "Europe/Berlin": 60, "Asia/Kolkata": 330};   // Versatz zu UTC am 2.12.2026 in Minuten
test("Zeitzone: In Kiritimati (UTC+14), Los Angeles (UTC−8), Berlin und Kalkutta (UTC+5:30) entsteht dieselbe Rechnung – Daten, Fälligkeit, Brief und Dateinamen hängen nicht an der Zeitzone des Rechners", async t => {
  // dazu Rechnungen, deren Zahlungsziel über eine Zeitumstellung läuft (Europa: 29.3. und 25.10.2026, USA: 8.3. und 1.11.2026), und ein Jahreswechsel
  const ueber = (datum, mehr = {}) => eingabe({datum, leistung_von: datum, zahlungsziel_tage: "2", ...mehr});
  const faelle = [eingabe(), ueber("2026-03-28"), ueber("2026-10-24"), ueber("2026-03-07"), ueber("2026-10-31"), ueber("2026-01-01", {leistung_von: "2025-12-31", zahlungsziel_tage: "30"})];
  const hier = [];
  for (const e of faelle) {
    const a = await E.erzeuge(e, mittel, JETZT);
    assert.equal(a.ok, true, JSON.stringify(a.fehler));
    hier.push({a, text: ganzerText(seitenTexte(pdfLies(a.pdf)))});
  }
  const zonen = Object.keys(ZONEN), dort = await Promise.all(zonen.map(zone => inZone(zone, faelle, JETZT.getTime())));
  let geprueft = 0;
  zonen.forEach((zone, k) => {
    if (dort[k].versatz !== ZONEN[zone]) { t.diagnostic(`Zeitzone ${zone} lässt sich auf diesem Rechner nicht einstellen – nicht geprüft`); return; }
    geprueft++;
    dort[k].faelle.forEach((d, i) => {
      const wozu = `${zone}, Rechnung vom ${faelle[i].datum}`;
      assert.equal(d.ok, true, `${wozu}: ${JSON.stringify(d.fehler)}`);
      assert.equal(d.xmlText, hier[i].a.xmlText, `${wozu}: die XML weicht ab`);
      assert.equal(d.faellig, hier[i].a.faellig, `${wozu}: anderer Fälligkeitstag`);
      assert.equal(d.namen.pdf, hier[i].a.namen.pdf, `${wozu}: anderer Dateiname`);
      assert.equal(d.namen.xml, hier[i].a.namen.xml, `${wozu}: anderer Dateiname`);
      const p = pdfLies(Buffer.from(d.pdf, "base64"));
      assert.equal(ganzerText(seitenTexte(p)), hier[i].text, `${wozu}: der Brief weicht ab`);
      // die Metadaten nennen den übergebenen Zeitpunkt – als Ortszeit mit dem richtigen Abstand zu UTC
      const zeit = /xmp:CreateDate(?:>|=")([^<"]+)/.exec(verweis(p, katalog(p).dict, "Metadata").daten.toString("utf8"));
      assert.ok(zeit, `${wozu}: Erstellungszeit in den Metadaten`);
      assert.equal(new Date(zeit[1]).getTime(), JETZT.getTime(), `${wozu}: die Zeit in den Metadaten (${zeit[1]}) ist nicht der übergebene Zeitpunkt`);
      const angabe = /\/CreationDate\s*\(D:(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:Z|([+-])(\d\d)'(\d\d))/.exec(verweis(p, p.trailer, "Info").dict);
      assert.ok(angabe, `${wozu}: Erstellungszeit mit Zeitzone in den Angaben zum Dokument`);
      const [, J, M, T, h, m, sek, vz, vh = "0", vm = "0"] = angabe;
      assert.equal(Date.UTC(+J, M - 1, +T, +h, +m, +sek) - (vz === "-" ? -1 : 1) * (vh * 60 + +vm) * 60000, JETZT.getTime(), `${wozu}: /CreationDate (${angabe[0]}) ist nicht der übergebene Zeitpunkt`);
    });
  });
  if (!geprueft) t.skip("keine der Zeitzonen ließ sich auf diesem Rechner einstellen");
});

test("Englischer Brief und Vorschau verwenden dieselben Beträge; XML-Datumsangaben, Währung und Profil bleiben maschinenlesbar", async () => {
  const e = eingabe({sprache: "en", leistung: "legal advice", absender: {unterzeile: null, form: "wir"},
    empfaenger: {land: "US", ort: "Chicago"}, positionen: [{stunden: "2.5", satz: "120.0125"}, {text: "Travel costs", betrag: "1.200,50"}]});
  const v = E.vorschau(e), a = await E.erzeuge(e, mittel, JETZT);
  assert.equal(a.ok, true, JSON.stringify(a.fehlerText));
  assert.equal(a.summen.brutto, v.brutto);
  assert.equal(v.brutto, "1,785.63");
  assert.equal(v.faellig, "1 January 2027");
  const p = pdfLies(a.pdf), text = ganzerText(pruefeLage(p, "Englischer Brief")).replace(/\s+/g, " ");
  assert.match(katalog(p).dict, /\/Lang \(en-GB\)/);
  for (const fragment of ["Invoice number 2026-001", "Date of service: 02/12/2026", "United States",
    "Dear Sir or Madam,", "The charges for legal advice are as follows:", "Fee (2.5 hours at EUR 120.0125)",
    "VAT at 19%", "Amount due:", v.brutto, v.faellig, "Our tax number:", "Yours faithfully,", "electronically signed"]) {
    assert.ok(text.includes(fragment), fragment);
  }
  assert.match(a.xmlText, /<ram:DuePayableAmount>1785\.63<\/ram:DuePayableAmount>/);
  assert.match(a.xmlText, /<ram:InvoiceCurrencyCode>EUR<\/ram:InvoiceCurrencyCode>/);
  assert.match(a.xmlText, /<udt:DateTimeString format="102">20270101<\/udt:DateTimeString>/);
  assert.equal(a.profil, "xrechnung");
  assert.equal(a.hinweisText.length, a.hinweise.length);
  assert.match(a.hinweisText[0], /recipient is abroad \(United States\)/);
});

test("Englische Fehlermeldungen behalten Eingabetexte bei und lassen die Feldmarkierung zu", async () => {
  const e = eingabe({sprache: "en", datum: "2026-02-31", positionen: [{betrag: "abc"}],
    empfaenger: {email: "not-an-email"}, absender: {iban: ""}});
  const a = await E.erzeuge(e, mittel, JETZT);
  assert.equal(a.ok, false);
  assert.equal(a.fehlerText.length, a.fehler.length);
  for (const [de, en] of [["Meine Angaben: IBAN fehlt.", "My details: The IBAN is missing."],
    ["Rechnungsdatum:", "Invoice date: “2026-02-31” is not a valid date."],
    ["Betrag in Position", "Amount in line 1: “abc” is not a number."],
    ["Die E-Mail-Adresse des Empfängers", "“not-an-email” is not a valid recipient email address"]]) {
    const i = a.fehler.findIndex(f => f.startsWith(de));
    assert.ok(i >= 0);
    assert.ok(a.fehlerText[i].startsWith(en), a.fehlerText[i]);
  }
});

test("Verschobener Gesamtbetrag: Betrag, Eurozeichen, Beschriftung und Unterstrich haben dieselbe PDF-Verschiebung", async () => {
  const e = eingabe({layoutPositionen: {brutto: {dx: 19, dy: 5}}}), a = await E.erzeuge(e, mittel, JETZT);
  assert.ok(a.ok, a.fehler);
  const b = a.layout.pages[0].blocks.find(b => b.id === "brutto");
  assert.deepEqual([b.dx, b.dy], [19, 5]);
  const pdf = pdfLies(a.pdf), seite = seitenObjekte(pdf)[0];
  const strom = verweis(pdf, seite.dict, "Contents").daten.toString("latin1");
  const befehle = /q 1 0 0 1 19\.00 -5\.00 cm\n([\s\S]*?)Q\n/.exec(strom);
  assert.ok(befehle, "Die Verschiebung in der PDF entspricht der Vorschau.");
  assert.equal((befehle[1].match(/ Tj ET/g) || []).length, 3);
  assert.match(befehle[1], / m [\d.]+ [\d.]+ l S/);
});

test("Einzeldownload PDF erzeugt denselben Hybridbeleg wie die Gesamtausgabe", async () => {
  const e = eingabe({empfaenger:{referenz:"BUCH-456"}});
  const paket = await E.erzeuge(e, mittel, JETZT);
  const einzeln = await E.erzeuge(e, mittel, JETZT, false, true);
  assert.ok(einzeln.ok, einzeln.fehlerText?.join("\n"));
  assert.deepEqual(einzeln.pdf, paket.pdf);
  assert.deepEqual(einzeln.xml, paket.xml);
  assert.equal(einzeln.nurPDF, true);
  assert.equal(einzeln.docx, undefined);
  assert.equal(einzeln.xlsx, undefined);
});
