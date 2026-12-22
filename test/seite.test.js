// Die Seite docs/index.html als Ganzes: Sie muss eigenständig bleiben.
//
// Gesichert wird das Versprechen des Projekts – eine einzige Datei, die per Doppelklick läuft und nichts aus
// dem Netz nachlädt: keine fremden Skripte, Stile, Schriften oder Bilder; beide Schriftfamilien und das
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

test("Seite: die base64-Blöcke (beide Schriftfamilien und Farbprofil) sind da, je einmal, und lassen sich lesen", () => {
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
  // Exakt die ursprünglichen Schriften aus Version 3.8, einschließlich aller Zeichen.
  const hash = {
    "schrift-normal": "bb816daf1456d8a7ddf407ff6676021d1218a54589effd64da58857181de30f3",
    "schrift-fett": "47074c2236074dec85bfed455f2f7efbd8a8b0efe10de9a8fcb93a8e26f58cf6",
    "sans-normal": "bbb5443fff50b820560a52764da07d3bde5bef56ae69c9551f138fa9a711e738",
    "sans-fett": "ac074ebc684855a36a7412aff70deb554ee697b5aa2a1652d22ab118d62bc373",
  };
  for (const id of Object.keys(hash)) {
    const gepackt = bytes[id], b = Buffer.from(lade().E.schriftDaten(gepackt));
    assert.ok(gepackt.length < b.length, id);
    assert.equal(require("node:crypto").createHash("sha256").update(b).digest("hex"), hash[id], id);
    assert.throws(() => lade().E.schriftDaten(gepackt.subarray(0, -1)), /beschädigt/);
    bytes[id] = b;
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
  assert.deepEqual(Buffer.from(mittel.arial.normal), bytes["sans-normal"]);
  assert.deepEqual(Buffer.from(mittel.arial.fett), bytes["sans-fett"]);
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

test("Lokale Arial: prüft Familie, Schnitt und Einbettungsrechte vor der PDF-Ausgabe", async () => {
  const {E, mittel} = lade();
  // Die öffentliche Ersatzschrift bleibt eine eigene Familie. Für die Tests ändern wir
  // nur Kopien der Metadaten im Arbeitsspeicher, keine Systemschrift wird benötigt.
  assert.throws(() => E.lokaleArial(mittel.arial.normal), /Arial/);
  function testdatei(bytes, fett, fsType) {
    const b = Buffer.from(bytes);
    const tabelle = name => {
      for (let i = 0; i < b.readUInt16BE(4); i++) {
        const pos = 12 + i * 16;
        if (b.toString("ascii", pos, pos + 4) === name) return b.readUInt32BE(pos + 8);
      }
      throw new Error("Tabelle fehlt: " + name);
    };
    b.writeUInt16BE(fsType, tabelle("OS/2") + 8);
    const n = tabelle("name"), pool = n + b.readUInt16BE(n + 4);
    for (let i = 0; i < b.readUInt16BE(n + 2); i++) {
      const o = n + 6 + 12 * i, id = b.readUInt16BE(o + 6);
      if (id !== 1 && id !== 6) continue;
      const name = id === 1 ? "Arial" : (fett ? "Arial-BoldMT" : "ArialMT");
      const data = Buffer.from(name, "utf16le").swap16();
      assert.ok(data.length <= b.readUInt16BE(o + 8));
      data.copy(b, pool + b.readUInt16BE(o + 10)); b.writeUInt16BE(data.length, o + 8);
    }
    return b;
  }
  for (const flags of [0x0002, 0x0100, 0x0104, 0x0200])
    assert.throws(() => E.lokaleArial(testdatei(mittel.arial.normal, false, flags)), /Einbetten/);
  const normal = E.lokaleArial(testdatei(mittel.arial.normal, false, 4));
  const fett = E.lokaleArial(testdatei(mittel.arial.fett, true, 8));
  assert.equal(normal.psName, "ArialMT"); assert.equal(normal.fett, false);
  assert.equal(fett.psName, "Arial-BoldMT"); assert.equal(fett.fett, true);
  const material = {...mittel, arial: {normal: normal.bytes, fett: fett.bytes, psNormal: normal.psName, psFett: fett.psName}};
  const {eingabe, JETZT} = require("./kern.js");
  const a = await E.erzeuge(eingabe({schrift: "arial"}), material, JETZT);
  assert.equal(a.ok, true);
  const pdf = Buffer.from(a.pdf).toString("latin1");
  assert.match(pdf, /\/BaseFont \/[A-Z]{6}\+ArialMT\b/);
  assert.match(pdf, /\/BaseFont \/[A-Z]{6}\+Arial-BoldMT\b/);
});

test("Jeder Start ist hell, auch bei dunklem System und früherer Auswahl. Umschalten bleibt möglich", () => {
  const script = skripte.find(s => s.inhalt.includes('getElementById("themeMode")')).inhalt;
  function fenster(wert, gesperrt = false) {
    const buttons = ["auto","dark","light"].map(mode => ({
      dataset:{mode},
      closest:()=>buttons.find(b=>b.dataset.mode===mode),
      setAttribute(name,state) { if (name === "aria-pressed") this.aktiv = state === "true"; }
    }));
    const events = {};
    const on = (name,fn) => { events[name]=fn; };
    const root = {dataset:{}};
    const system = {matches:true, addEventListener:on};
    const gruppe = {querySelectorAll:()=>buttons, addEventListener:on};
    const speicher = {
      getItem() { if (gesperrt) throw Error(); return wert; },
      setItem(k,v) { if (gesperrt) throw Error(); wert = v; }
    };
    new Function("window","document","localStorage",script)(
      {matchMedia:()=>system,addEventListener:on},
      {documentElement:root,getElementById:()=>gruppe,addEventListener:on},
      speicher);
    assert.ok(root.dataset.theme);
    events.DOMContentLoaded();
    return {
      pruefe(farbe, modus) {
        assert.equal(root.dataset.theme,farbe);
        assert.deepEqual(buttons.filter(b=>b.aktiv).map(b=>b.dataset.mode), [modus]);
      },
      waehle(mode) { events.click({target:buttons.find(b=>b.dataset.mode===mode)}); },
      system(dunkel) { system.matches=dunkel; events.change(); },
      lade:()=>fenster(wert,gesperrt)
    };
  }
  for (const gesperrt of [false,true]) {
    for (const wert of [null, "unbekannt","auto","dark","light"]) {
      const f = fenster(wert,gesperrt);
      f.pruefe("light","light");
      f.system(false);
      f.system(true);
      f.pruefe("light","light");
      f.waehle("dark");
      f.system(false);
      f.pruefe("dark","dark");
      f.lade().pruefe("light","light");
      f.waehle("auto");
      f.pruefe("light","auto");
      f.system(true);
      f.pruefe("dark","auto");
      f.waehle("light");
      f.pruefe("light","light");
    }
  }
});

function ladeErklaerung() {
  const {E,mittel} = lade();
  const start = html.indexOf("async function lehrDatei(");
  const ende = html.indexOf("async function erklaerungSpeichern(",start);
  assert.ok(start > 0 && ende > start);
  return new Function("ERechnung","ladeMittel",html.slice(start,ende)+"return lehrDatei;")(E,()=>mittel);
}

test("§ 127 SGB IV lässt sich aus dem Schnellzugriff ohne Rechnungsdaten als PDF und Word ausgeben", async () => {
  const erzeuge = ladeErklaerung();
  assert.ok(html.indexOf('id="lehrOeffnen"') > 0 && html.indexOf('id="lehrOeffnen"') < html.indexOf('id="angaben"'));
  for (const sprache of ["de","en"]) {
    const e = {sprache, datum:"2026-03-10", leistung_von:"2026-03-01", leistung_bis:"2026-03-02",
      schrift:"times", ausstellungsort:"Bonn", absender:{name:"",ort:"Köln"}, empfaenger:{name:"Lernhaus"},
      lehrerklaerung:{person:"Erika Muster", thema:"Kunst"}};
    const pdf = await erzeuge(e,"pdf"), word = await erzeuge(e,"docx");
    assert.equal(Buffer.from(pdf.bytes).subarray(0,5).toString(),"%PDF-");
    assert.equal(Buffer.from(word.bytes).subarray(0,2).toString(),"PK");
    const name = (sprache === "de" ? "Erklaerung" : "Declaration")+"-127-2026-03-10-Lernhaus";
    assert.equal(pdf.name,name+".pdf");
    assert.equal(word.name,name+".docx");
    await assert.rejects(erzeuge({...e,leistung_bis:"2026-02-28"},"pdf"), /Beginn|start date|its start/);
  }
});

test("Testrechnungen direkt unter dem Titel", () => {
  const pos = id => html.indexOf('id="' + id + '"');
  assert.ok(pos("sampleActions") > 0 && pos("sampleActions") < pos("archivOeffnen"));
  for (const id of ["bsp", "bspX"]) assert.ok(pos(id) > pos("sampleActions") && pos(id) < pos("angaben"));
});

test("Grafische Unterschrift für Rechnung und Erklärung ohne Kartenstart", () => {
  for (const id of ["signaturDatei", "signaturWahl", "lehrsignatur", "soloSignatur"]) {
    assert.ok(ohneBloecke.includes('id="' + id + '"'), id);
  }
  assert.doesNotMatch(ohneBloecke, /qesPanel|docSign|local-signing|Kartenstart|SecSigner|Boreum|QES\./i);
});

test("Die Steuerung für gespeicherte Angaben bleibt in der Fußzeile erhalten", () => {
  const footer = ohneBloecke.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/)[1];
  assert.match(footer, /<span id="merkt">/);
  assert.match(footer, /<button [^>]*id="vergiss"/);
});

test("§ 127 · Allgemeine Erklärung ohne Veranstaltung, Rechnungsdaten bleiben unverändert", async () => {
  const erzeuge = ladeErklaerung();
  for (const sprache of ["de","en"]) {
    const e = {sprache, datum:"2026-03-10", leistung_von:"2026-03-01", leistung_bis:"2026-03-02",
      schrift:"times", absender:{name:"Erika Muster"}, empfaenger:{name:"Lernhaus"},
      lehrerklaerung:{umfang:{zeit:"ohne"}}};
    const vorher = JSON.stringify(e);
    const daten = await erzeuge(e,"data");
    const text = daten.zeilen.map(z=>z.text).join(" ");
    assert.match(text, sprache === "de" ? /allgemein für meine Lehrtätigkeit/ : /my teaching activities in general/);
    assert.match(text, sprache === "de" ? /10\. März 2026/ : /10 March 2026/);
    assert.doesNotMatch(text, /[12]\. März|[12] March|undefined|Invalid Date/);
    assert.equal(JSON.stringify(e), vorher);
    const ohne = {...e, leistung_von:"", leistung_bis:"", lehrerklaerung:{umfang:{zeit:"eigen"}}};
    assert.deepEqual((await erzeuge(ohne,"data")).zeilen, daten.zeilen);
    await assert.rejects(erzeuge({...ohne,datum:""},"pdf"),/Datum|date/);
  }
});

test("§ 127 · mehrere Veranstaltungen und Unternehmen, eigene Zeiträume und verbundene Gesellschaften", async () => {
  const erzeuge = ladeErklaerung();
  for (const sprache of ["de","en"]) {
    const de = sprache === "de";
    const umfang = {zeit:"ohne",gruppe:true,erster:true,firmen:["Firma A","","Firma B"],
      weitere:[{thema:'"Sicherheit"',von:"2026-04-04"},{thema:"„Digitales“",von:"2026-05-08",bis:"2026-05-09"}]};
    const e = {sprache, datum:"2026-03-10", leistung_von:"2026-03-01", leistung_bis:"2026-03-02",
      schrift:"times", absender:{name:"Erika Muster"}, empfaenger:{name:"Lernhaus"},
      lehrerklaerung:{thema:"Kunst",umfang}};
    const daten = await erzeuge(e,"data");
    const praefix = daten.zeilen.findIndex(z=>z.text===(de ? "Lehrtätigkeit" : "Teaching engagement"));
    assert.ok(praefix>0);
    const absaetze = daten.zeilen.slice(praefix+1,-1).map(z=>z.text);
    assert.match(absaetze[0],/Firma A, Firma B/);
    assert.match(absaetze[0],de ? /Tochter- und Schwestergesellschaften/ : /subsidiaries and sister companies/);
    assert.equal(absaetze[1],de ? "„Kunst“, „Sicherheit“ am 4. April 2026, „Digitales“ vom 8. Mai 2026 bis zum 9. Mai 2026"
      : "“Kunst”, “Sicherheit” on 4 April 2026, “Digitales” from 8 May 2026 to 9 May 2026");
    assert.match(absaetze.at(-1),de ? /alle Vorgenannten/ : /all parties named above/);
    umfang.erster = umfang.gruppe = false;
    const geaendert = (await erzeuge(e,"data")).zeilen;
    assert.doesNotMatch(geaendert[praefix+1].text,/Firma A|Tochter-|subsidiaries/);
    assert.match(geaendert.at(-2).text,/Firma A, Firma B/);
    for (const termin of [{bis:"2026-05-09"},{von:"2026-05-08",bis:"2026-05-04"},{von:"2026-02-29"}]) {
      umfang.weitere = [termin];
      await assert.rejects(erzeuge(e,"docx"), /Beginn|start date|Datum|date/);
    }
  }
});

test("Schriftlader beendet sich bei ungültiger Größe, Länge und Rückverweis", () => {
  const {E} = lade();
  for (const daten of [[], [255,255,255,255,0], [1,0,0,0,0xf0,255],
    [5,0,0,0,0,1,0], [5,0,0,0,16,1,0,0], [7,0,0,0,17,1,1,0]]) {
    assert.throws(() => E.schriftDaten(Uint8Array.from(daten)), /beschädigt/);
  }
  assert.deepEqual([...E.schriftDaten(Uint8Array.of(6,0,0,0,16,3,1,0,16,4))], [3,3,3,3,3,4]);
});
