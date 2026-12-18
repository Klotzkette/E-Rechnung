// SPDX-License-Identifier: MIT OR Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const html = require("node:fs").readFileSync(require("./kern.js").SEITE,"utf8");
const start = html.indexOf("window.kontaktExport = (() => {");
assert.ok(start>0);
const {file} = new Function("window",html.slice(start,html.indexOf("</script>",start))+"\nreturn window.kontaktExport;")({});
const address={name:"Renée Müller", firma:'Beispiel, "Rat" GmbH', strasse:"Weg 1",zusatz:"Haus 4",plz:"01234",ort:"Görlitz",
  telefon:"+49 30 123",mobil:"+49 151 123",email:"test@example.invalid",referenz:"kein-export",lieferantennummer:"kein-export"};

test("iPhone und Apple Kontakte erhalten UTF-8, strukturierte Namen und getrennte Rufnummern",async()=>{
  const text=(await file(address).text()).replace(/\r\n /g,"");
  assert.ok(text.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\n"));
  assert.ok(text.includes("N:Müller;Renée;;;\r\nFN:Renée Müller\r\n"));
  assert.ok(text.includes('ORG:Beispiel\\, "Rat" GmbH'));
  assert.ok(text.includes("TEL;TYPE=WORK,VOICE:+49 30 123\r\nTEL;TYPE=CELL:+49 151 123"));
  assert.ok(text.endsWith("END:VCARD\r\n"));
  assert.doesNotMatch(text,/kein-export/);
  const firm=await file({name:"Beispiel GmbH"}).text();
  assert.ok(firm.includes("ORG:Beispiel GmbH\r\nX-ABShowAs:COMPANY"));
});

test("Outlook Classic erhält ASCII mit vollständigem Quoted-Printable-UTF-8 und sicheren Zeilenumbrüchen",async()=>{
  const long="Büro".repeat(34);
  const f=file({...address,firma:long,strasse:"Weg 3\r\nTEL:123;Haus 4"},"classic");
  assert.match(f.name,/\.vcf$/);
  const text=await f.text();
  assert.match(text,/^BEGIN:VCARD\r\nVERSION:2\.1\r\n/);
  assert.ok(text.split("\r\n").every(row=>row.length<=75 && /^[ -~]*$/.test(row)));
  assert.doesNotMatch(text,/\r\nTEL:123/);
  const decoded=text.replace(/=\r\n/g,"").split("\r\n").map(row=>{
    const i=row.indexOf(":");
    if (i<0 || !row.slice(0,i).includes("QUOTED-PRINTABLE")) return row;
    return row.split(";")[0]+":"+decodeURIComponent(row.slice(i+1).replace(/=/g,"%"));
  });
  assert.ok(decoded.includes("N:Müller;Renée;;;"));
  assert.ok(decoded.includes("ORG:"+long));
  assert.ok(decoded.includes("TEL;WORK;VOICE:"+address.telefon));
  assert.ok(decoded.includes("EMAIL;PREF;INTERNET:"+address.email));
});

async function csv(data,format) {
  const f=file(data,format);
  const bytes=new Uint8Array(await f.arrayBuffer());
  assert.deepEqual([...bytes.slice(0,3)],[239,187,191]);
  const [header,row,...tail]=(await f.text()).split("\r\n");
  assert.deepEqual(tail,[""]);
  const keys=header.split(",");
  const values=[...row.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map(m=>m[1].replace(/""/g,'"'));
  assert.equal(keys.length, values.length);
  assert.doesNotMatch(row,/kein-export/);
  return Object.fromEntries(keys.map((k,i)=>[k,values[i]]));
}

test("Outlook-CSV bietet lokalisierte Spalten und erhält Postleitzahlen, Umlaute und Telefonnummern",async()=>{
  const en=await csv(address,"outlook-en"), de=await csv(address,"outlook-de");
  assert.equal(en["First Name"],"Renée");
  assert.equal(de["Nachname"],"Müller");
  assert.equal(en["Company"],address.firma);
  assert.equal(de["E-Mail-Adresse"],address.email);
  assert.equal(en["Business Phone"],address.telefon);
  assert.equal(de["Postleitzahl geschäftlich"],"01234");
});

test("Google-Kontakte-CSV exportiert die Spalten der Google-Importvorlage und entschärft Formelanfänge",async()=>{
  const data=await csv({...address,zusatz:"@SUM(A1)",notiz:"=HYPERLINK(1)\nweitere Zeile",mobil:"+cmd|Test"},"google");
  assert.equal(data["Organization Name"],address.firma);
  assert.equal(data["E-mail 1 - Value"],address.email);
  assert.equal(data["Phone 1 - Value"],address.telefon);
  assert.equal(data["Address 1 - Extended Address"],"'@SUM(A1)");
  assert.equal(data["Phone 2 - Value"],"'+cmd|Test");
  assert.match(data.Notes,/^'=HYPERLINK/);
  assert.equal(data["Address 1 - Postal Code"],"01234");
});

test("Bei leeren Namen und unbekannten Formaten keine fehlerhaften Dateien erzeugen",()=>{
  assert.throws(()=>file({name:"    "}));
  assert.throws(()=>file(address,"__proto__"));
});
