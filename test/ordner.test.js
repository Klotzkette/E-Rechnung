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

test("Adressdatei mit defektem UTF-8 bleibt bytegenau erhalten, gültige Sicherung mit BOM lässt sich danach öffnen", async()=>{
  const {datei,liste,verbinden,sichern}=speicher();
  const daten=JSON.stringify({format:"e-rechnung-adressbuch",version:1,empfaenger:[{name:"M!ller",ort:"Kiel"}]});
  const defekt=new TextEncoder().encode(daten);
  defekt[defekt.indexOf(33)]=0x80;
  datei.text=defekt.slice();
  liste.push({name:"Beispiel",ort:"Bonn"});
  await verbinden();
  assert.deepEqual(datei.text,defekt);
  assert.equal(liste.length,1);
  datei.text="\uFEFF"+daten.replace("!","ü");
  await sichern();
  assert.deepEqual(JSON.parse(datei.text).empfaenger,[...liste]);
  assert.equal(liste[1].name,"Müller");
});

test("Abweichende externe Korrektur des gleichen Kontakts wird nicht übergangen",async()=>{
  const {datei,liste,verbinden,sichern}=speicher();
  liste.push({name:"Beispiel",ort:"Bonn"});
  await verbinden();
  const extern=JSON.parse(datei.text);
  extern.empfaenger[0].ort="Hamburg";
  const stand=datei.text=JSON.stringify(extern);
  liste[0].ort="Berlin";
  await sichern();
  assert.equal(datei.text,stand);
  await sichern();
  assert.equal(datei.text,stand);
});

test("Altes Fenster darf eine Korrektur oder Löschung auch bei Klick auf Speichern nicht zurücknehmen",async()=>{
  const text=abschnitt("const adressFelder =", "for (const id of Object.keys(E_FELDER))");
  const speichern=new Function("zeilen",`
    const bereit=true, ERechnung={landKuerzel:s=>s};
    const E_FELDER={en:"name",ez:"zusatz",es:"strasse",ep:"plz",eo:"ort",el:"land",em:"email",schema:"endpunktschema"};
    const formular={en:"Beispiel",eo:"Bonn",em:"alt@example.org"};
    const ausgabe={removeAttribute(){}}, $=id=>id==="adressAutoStatus"?ausgabe:{value:formular[id]||""};
    const merk={}, lager={geht:true,aendere:fn=>fn()}, tr=de=>de;
    function fuelleBekannt() {}
    function syncAddressFile() { throw Error("unerwarteter Schreibversuch"); }
    ${text}
    adressVorher=adressForm();
    merk.empfaenger=zeilen.map(adressDaten);
    return adressSpeichern(true).then(()=>({text:ausgabe.textContent,emails:merk.empfaenger.map(a=>a.email)}));
  `);
  for (const stand of [[],[{name:"Beispiel",ort:"Bonn",email:"aktuell@example.org"}]]) {
    const ergebnis=await speichern(stand);
    assert.deepEqual(ergebnis.emails,stand.map(a=>a.email));
    assert.match(ergebnis.text,/geändert/);
  }
});

function dateiausgabe(fehler = {}) {
  const daten = new Map(), fertig = [];
  const dir = {
    async getFileHandle(name, options) {
      if (!daten.has(name)) {
        if (!options?.create) throw new DOMException("","NotFoundError");
        const handle = {
          text:"",
          async isSameEntry(other) { return other === handle; },
          async getFile() { return Object.assign(new Blob([handle.text]), {lastModified:1}); },
          async createWritable() {
            let inhalt;
            return {
              async write(text) {
                if (fehler.write === name) throw new Error("kein Speicherplatz");
                inhalt = text;
              },
              async close() {
                if (fehler.close === name) throw new Error("Schreibfehler");
                handle.text = inhalt;
                fertig.push(name);
              },
              async abort() {}
            };
          }
        };
        daten.set(name, handle);
      }
      return daten.get(name);
    },
    async removeEntry(name) { daten.delete(name); }
  };
  const code = abschnitt("async function withOutputLock(", "async function imRechnungsordner(") +
    abschnitt("async function cleanFailedOutput(", "let outputBundle =") +
    "return {writeOutputSet, ausgabeStand};";
  const api = new Function("tr", "navigator", code)(de=>de, {});
  const dateien = ["Beleg.pdf", "Beleg.xlsx", "Beleg.xml"].map(name => ({name, bytes:"neu"}));
  const stand = async () => new Map([["Beleg.pdf", await api.ausgabeStand(dir, "Beleg.pdf")]]);
  return {daten, fertig, dir, stand, speichern: erwartet=>api.writeOutputSet(dir, dateien, ()=>true, erwartet)};
}

test("Schreibabbruch vor dem Abschluss lässt bestehende Dateien stehen und räumt leere Platzhalter auf", async () => {
  const {dir, daten, stand, speichern} = dateiausgabe({write:"Beleg.xlsx"});
  const alt = await dir.getFileHandle("Beleg.pdf", {create:true});
  alt.text = "vorher";
  await assert.rejects(speichern(await stand()), /kein Speicherplatz/);
  assert.deepEqual([...daten.keys()], ["Beleg.pdf"]);
  assert.equal(alt.text, "vorher");
});

test("Eine Ersetzungsbestätigung gilt nur für die geprüfte Fassung, auch bei gleicher Länge und Zeit", async () => {
  const {dir, daten, stand, speichern} = dateiausgabe();
  const alt = await dir.getFileHandle("Beleg.pdf", {create:true});
  alt.text = "eins";
  const erwartet = await stand();
  alt.text = "zwei";
  await assert.rejects(speichern(erwartet), /unverändert/);
  assert.equal(alt.text, "zwei");
  assert.equal(daten.size, 1);
  await speichern(await stand());
  assert.equal(alt.text, "neu");
});

test("Wird eine Datei erst beim Schließen abgelehnt, nennt der Fehler die bereits gespeicherten Dateien", async () => {
  const {daten, speichern} = dateiausgabe({close:"Beleg.xlsx"});
  await assert.rejects(speichern(), e => {
    assert.deepEqual(e.completedFiles, ["Beleg.xml"]);
    return e.message === "Schreibfehler";
  });
  assert.deepEqual([...daten.keys()], ["Beleg.xml"]);
  const ok = dateiausgabe();
  await ok.speichern();
  assert.equal(ok.fertig.at(-1), "Beleg.pdf");
});
