// Lokale Ablage mit den Originalfunktionen der ausgelieferten HTML-Datei.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {SEITE} = require("./kern.js");
const html = readFileSync(SEITE,"utf8");
function abschnitt(von,bis) {
  const start = html.indexOf(von), ende = html.indexOf(bis,start);
  assert.ok(start >= 0 && ende > start, von);
  return html.slice(start,ende);
}
const ziel = new Function(
  abschnitt("const RECHNUNGEN =", "function ordnerAktivieren(") +
  "\nreturn rechnungsordner;"
)();

test("Ablage legt genau einen Unterordner an und verwendet ihn beim Wiederöffnen", async () => {
  const kind = {kind:"directory",name:"Rechnungen"};
  const anfragen = [];
  const basis = {kind:"directory",name:"Belege",getDirectoryHandle(name,optionen) {
    anfragen.push([name,optionen.create]);
    return kind;
  }};
  assert.equal(await ziel(basis,true),kind);
  assert.equal(await ziel(basis,false),kind);
  assert.equal(await ziel(kind,true),kind);
  assert.deepEqual(anfragen,[["Rechnungen",true],["Rechnungen",false]]);
});

function speicher() {
  const datei = {text:null,schreibenErlaubt:true};
  const handle = {
    async isSameEntry(other) { return other === handle; },
    async getFile() { return new Blob([datei.text]); },
    async createWritable() {
      if (!datei.schreibenErlaubt) throw new Error("Schreibschutz");
      let temp;
      return {async write(data) { temp = data; },async close() { datei.text = temp; },async abort() {}};
    }
  };
  const dir = {
    async getFileHandle(name,opts) {
      assert.equal(name,"E-Rechnung-Adressbuch.json");
      if (datei.text===null) {
        if (!opts?.create) throw new DOMException("","NotFoundError");
        datei.text = "";
      }
      return handle;
    },
    async removeEntry() { datei.text=null; }
  };
  const feld = {addEventListener(){},classList:{toggle(){}}};
  const liste = [];
  const code = [
    abschnitt("const folderContactKey =", "async function reloadFolderContacts("),
    abschnitt("const addressFileName =", "let outputBundle ="),
    "return {outputFolderReady,syncAddressFile};"
  ].join("\n");
  const api = new Function("$","document","navigator","merk","adressKey","adressTitel","adressFelder","adressDaten",
    "adressBrauchbar","reloadFolderContacts","addFolderContacts","clearOutputBundle",code)(
    ()=>feld,{documentElement:{lang:"de"}},{},{empfaenger:liste},a=>a.name,a=>a.name,["name","ort"],a=>({...a}),
    a=>!!a.name,async()=>{},async rows=>liste.push(...rows),()=>{}
  );
  return {datei,liste,verbinden:()=>api.outputFolderReady(dir),sichern:api.syncAddressFile};
}

test("Adressdatei erhält Korrekturen und Löschungen, fremde Einträge bleiben stehen",async()=>{
  const {datei,liste,verbinden,sichern}=speicher();
  const lesen = () => JSON.parse(datei.text).empfaenger;
  liste.push({name:"Beispiel",ort:"Kiel"});
  await verbinden();
  assert.deepEqual(lesen(),liste);
  const aussen = JSON.parse(datei.text);
  const fremd = {name:"Andere Anschrift",ort:"Bonn"};
  aussen.empfaenger.push(fremd);
  datei.text=JSON.stringify(aussen);
  liste[0].ort="Lübeck";
  await sichern();
  assert.deepEqual(lesen(),[fremd,...liste]);
  liste.pop();
  await sichern();
  assert.deepEqual(lesen(),[fremd]);
});

test("Eine fremde, beschädigte oder leere Adressdatei bleibt unverändert",async()=>{
  for (const inhalt of ["","{", '{"format":"anderes-programm","empfaenger":[]}']) {
    const {datei,liste,verbinden}=speicher();
    datei.text=inhalt;
    liste.push({name:"Beispiel"});
    await verbinden();
    assert.equal(datei.text,inhalt);
  }
});

test("Adressdatei nach fehlgeschlagenem Anlegen erneut schreiben",async()=>{
  const {datei,liste,verbinden,sichern}=speicher();
  datei.schreibenErlaubt=false;
  liste.push({name:"Beispiel"});
  await verbinden();
  assert.equal(datei.text,null);
  datei.schreibenErlaubt=true;
  await sichern();
  assert.deepEqual(JSON.parse(datei.text).empfaenger,liste);
});
