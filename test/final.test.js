// SPDX-License-Identifier: MIT OR Apache-2.0
// Die Speicherpfade aus der ausgelieferten Seite mit isolierten Browser-Schnittstellen prüfen.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const html = readFileSync(require("./kern.js").SEITE, "utf8");
function teil(von, bis) {
  const start = html.indexOf(von), ende = html.indexOf(bis, start);
  assert.ok(start >= 0 && ende > start, von);
  return html.slice(start, ende);
}

function umgebung(daten = new Map()) {
  const localStorage = {
    getItem: key => daten.get(key) ?? null,
    setItem: (key, value) => daten.set(key, value)
  };
  const schreiben = [], ordner = {getDirectoryHandle: async (name, options) => {
    assert.equal(name,"XML");
    assert.ok(options.create);
    return unterordner;
  }};
  const unterordner = {};
  const code = [
    "const tr = de => de, withOutputLock = (id, fn) => fn(), merk = {nummern:[]};",
    "const archivDb = async () => { throw Error('unavailable'); };",
    "const leseArchivXml = bytes => ({meta:JSON.parse(new TextDecoder().decode(bytes))});",
    teil("function xmlUseWebStorage()", "async function archivKonflikt("),
    teil("function archivKollision()", "async function finalAblage("),
    teil("window.invoicePocket = (() => {", "const zielBereit = ladeZiel();"),
    "return {archivAblegen,archivAnfrage,pdfArchive,...window.invoicePocket};"
  ].join("\n");
  const api = new Function("window", "localStorage", "browserOrdner", "outputHandle", "writeOutputSet", "$", "adressForm", "adressAuswahl", code)(
    {}, localStorage, ordner,
    async (folder,name) => {
      assert.equal(folder,unterordner);
      const old = schreiben.find(entry=>entry.name===name);
      return old && {getFile:async()=>old.blob};
    },
    async (folder,files,current) => {
      assert.equal(folder,unterordner);
      assert.ok(current());
      schreiben.push(...files);
    }, ()=>({}), ()=>{}, ()=>{}
  );
  return {api,localStorage,ordner,schreiben};
}

test("Final schreibt nur die XML, erkennt dieselbe Kopie und ersetzt weder fremde noch geänderte Dateien",async()=>{
  const {api,ordner,schreiben} = umgebung();
  const xml = new File(["<r/>"],"01.xml");
  assert.deepEqual(await api.store(ordner,xml), {duplicate:false});
  assert.deepEqual(await api.store(ordner,xml), {duplicate:true});
  await assert.rejects(api.store(ordner,new File(["<s/>"],"01.xml")));
  await assert.rejects(api.store(ordner,new File(["pdf"],"01.pdf")));
  await assert.rejects(api.store(ordner,new File(["x"],"../01.xml")));
  await assert.rejects(api.store({},xml));
  assert.deepEqual(schreiben,[{name:"01.xml",blob:xml}]);
});

const beleg = (nr,wert,bezug="") => new TextEncoder().encode(JSON.stringify({
  nr, wert, absenderId:"A", typ:bezug?"381":"380", bezuege:bezug?[bezug]:[]
}));
test("Ersatzarchiv behält Originalbytes und sperrt Nummernkonflikt und zweiten Vollstorno",async()=>{
  const data = new Map();
  const a = umgebung(data).api, xml = beleg("1","Prüfung");
  const {key} = await a.archivAblegen(xml,"1.xml",true);
  const b = umgebung(data).api;
  assert.deepEqual(await b.archivAnfrage("xml",key),xml);
  assert.equal((await b.archivAblegen(xml,"neu.xml",true)).doppelt,true);
  await assert.rejects(b.archivAblegen(beleg("1","anders"),"1.xml",true),{archivKonflikt:true});
  await b.archivAblegen(beleg("2","Storno","1"),"2.xml",true);
  await assert.rejects(b.archivAblegen(beleg("3","Storno","1"),"3.xml",true),{archivKonflikt:true});
  assert.equal((await b.archivAnfrage("belege")).length,2);
  assert.deepEqual(await b.archivAnfrage("xml",key),xml);
});

test("Kein falscher Erfolg bei gesperrtem oder vollem App-Speicher",async()=>{
  for (const schreiben of [()=>{}, ()=>{throw Error("QuotaExceededError");}]) {
    const {api,localStorage} = umgebung();
    localStorage.setItem=schreiben;
    await assert.rejects(api.archivAblegen(beleg("4","x"),"4.xml",true));
    assert.deepEqual(await api.archivAnfrage("belege"),[]);
  }
});

test("Kontaktkarte faltet UTF-8 und behandelt Sonderzeichen und Zeilenumbrüche als Text", async()=>{
  const card = new Function("window",teil("window.kontaktExport = (() => {","</script>")+"\nreturn window.kontaktExport.file;")({});
  const file=card({name:"Ä".repeat(90)+" GmbH, A;B",strasse:"Weg 1\r\nTEL:123",ort:"Köln",email:"test@example.invalid"});
  assert.equal(file.type,"text/vcard");
  const text=await file.text();
  assert.ok(text.split("\r\n").every(row=>Buffer.byteLength(row)<=75));
  assert.doesNotMatch(text,/\r\nTEL:/);
  assert.ok(text.replace(/\r\n /g,"").includes("GmbH\\, A\\;B"));
  assert.match(text,/EMAIL;TYPE=INTERNET,WORK:test@example.invalid/);
  assert.match(text,/X-ABADR:de/);
});

test("PDF-Ablage ersetzt nur die Arbeitsfassung mit demselben Aussteller und derselben Rechnungsnummer", async()=>{
  const {api} = umgebung();
  const entwurf = (nr,wert) => api.pdfArchive.begin(beleg(nr,wert),nr+".xml");
  const zuerst = await entwurf("1","Eins");
  await api.pdfArchive.complete(zuerst,null);
  const neu = await entwurf("1","Zwei");
  assert.ok(neu.old.pdfAuto);
  await api.pdfArchive.complete(neu,null);
  const fremd = new TextEncoder().encode(JSON.stringify({nr:"1",wert:"Andere Firma",absenderId:"B",typ:"380",bezuege:[]}));
  await api.pdfArchive.complete(await api.pdfArchive.begin(fremd,"firma-b.xml"),null);
  const rows=await api.archivAnfrage("belege");
  assert.equal(rows.length,2);
  assert.deepEqual(await api.archivAnfrage("xml",rows.find(m=>m.absenderId==="A").key),beleg("1","Zwei"));
  assert.deepEqual(await api.archivAnfrage("xml",rows.find(m=>m.absenderId==="B").key),fremd);
  const final = await entwurf("1","Endstand");
  await api.pdfArchive.save(final,[],true);
  assert.equal((await entwurf("1","Nachträglich")).blocked,true);
  assert.deepEqual(await api.archivAnfrage("xml",final.old.key),beleg("1","Endstand"));
});

test("Alte Tabs, Storno und importierte Belege bleiben beim PDF-Export geschützt", async()=>{
  const data = new Map(), api=umgebung(data).api, other=umgebung(data).api;
  const stale = await api.pdfArchive.begin(beleg("2","alt"),"2.xml");
  await other.pdfArchive.complete(await other.pdfArchive.begin(beleg("2","neuer"),"2.xml"),null);
  await assert.rejects(api.pdfArchive.save(stale), {archivKonflikt:true});
  await other.archivAblegen(beleg("3","Storno","2"),"3.xml",true);
  assert.equal((await api.pdfArchive.begin(beleg("2","geändert"),"2.xml")).blocked,true);
  await other.archivAblegen(beleg("4","Import"),"4.xml");
  assert.equal((await api.pdfArchive.begin(beleg("4","geändert"),"4.xml")).blocked,true);
});
