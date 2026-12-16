// Die XML der Rechnung (UN/CEFACT CII nach EN 16931): der Teil, den das Programm des Empfängers liest.
//
// Gesichert wird: Die Datei ist wohlgeformt und enthält nur in XML 1.0 zulässige Zeichen – auch wenn in den
// Eingaben mitkopierte Steuerzeichen stecken; das Profil stimmt (XRECHNUNG nur mit Telefon und E-Mail des
// Absenders und E-Mail des Empfängers, sonst EN 16931); die Pflichtangaben stehen an ihrem Platz; die
// Rechenregeln der Norm gelten (Summe der Zeilen, Steuer, Brutto, zu zahlender Betrag); Beträge haben zwei
// Nachkommastellen und einen Punkt; Sonderzeichen kommen maskiert und unverändert an; Kopiertes (Umlaute aus
// zwei Zeichen, geschützte Bindestriche, Ligaturen, fremder Leerraum) wird gewöhnlicher Text.
//
// Geprüft wird mit einem eigenen kleinen, strengen Leser (keine fremde Bibliothek) gegen die Elemente der
// Norm – nicht gegen einen Abzug der ganzen Datei: Wortlaut und Reihenfolge dürfen sich ändern.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const {lade, eingabe, JETZT} = require("./kern.js");
const {E, mittel} = lade();

// ---------------------------------------------------------------------------------------------- strenger XML-Leser
// Liefert den Baum {tag, attr, kinder, text} oder wirft: unzulässige Zeichen, falsche Schachtelung, loses „&“,
// doppelte oder ungequotete Attribute, nicht vereinbarte Namensraum-Kürzel, Text außerhalb der Wurzel.
const NAME = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;
function xmlLies(text) {
  const fremd = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10FFFF}]/u.exec(text);
  if (fremd) throw new Error(`in XML 1.0 unzulässiges Zeichen U+${fremd[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0")} an Stelle ${fremd.index}`);
  let i = 0;
  const kaputt = was => { throw new Error(`XML nicht wohlgeformt bei Zeichen ${i}: ${was} – ${JSON.stringify(text.slice(i, i + 40))}`); };
  const aufloesen = s => s.replace(/&([^;&<]*);?/g, (alles, name) => {
    if (!alles.endsWith(";")) kaputt("loses & in " + JSON.stringify(s.slice(0, 40)));
    const fest = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'"}[name];
    if (fest) return fest;
    const m = /^#(?:(\d+)|x([0-9a-fA-F]+))$/.exec(name);
    if (!m) kaputt(`unbekannte Entität &${name};`);
    const cp = m[1] ? parseInt(m[1], 10) : parseInt(m[2], 16);
    if (!(cp === 9 || cp === 10 || cp === 13 || (cp >= 0x20 && cp <= 0xD7FF) || (cp >= 0xE000 && cp <= 0xFFFD) || (cp >= 0x10000 && cp <= 0x10FFFF)))
      kaputt(`Zeichenverweis &${name}; auf ein unzulässiges Zeichen`);
    return String.fromCodePoint(cp);
  });
  const erklaerung = /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(["'])1\.\d+\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(["'])[A-Za-z][\w.-]*\2)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(["'])(?:yes|no)\3)?[ \t\r\n]*\?>/.exec(text);
  if (erklaerung) i = erklaerung[0].length;
  const dokument = {tag: "#dokument", attr: {}, kinder: [], text: "", ns: {xml: "http://www.w3.org/XML/1998/namespace"}};
  const stapel = [dokument];
  const ANFANG = /<([^\s<>\/=!?]+)/y, ATTRIBUT = /[ \t\r\n]+([^\s<>\/=]+)[ \t\r\n]*=[ \t\r\n]*(?:"([^<"]*)"|'([^<']*)')/y, SCHLUSS = /[ \t\r\n]*(\/?)>/y,
    ENDE = /<\/([^\s<>\/=]+)[ \t\r\n]*>/y;
  const kuerzel = (name, ns) => { const p = name.includes(":") ? name.split(":")[0] : null; if (p && !(p in ns)) kaputt(`Namensraum-Kürzel „${p}“ ist nicht vereinbart`); };
  while (i < text.length) {
    const oben = stapel[stapel.length - 1];
    if (text[i] !== "<") {                                                         // Text bis zum nächsten Tag
      let e = text.indexOf("<", i);
      if (e < 0) e = text.length;
      const roh = text.slice(i, e);
      if (roh.includes("]]>")) kaputt("]]> im Text");
      if (stapel.length === 1 && roh.trim()) kaputt("Text außerhalb des Wurzelelements");
      oben.text += aufloesen(roh);
      i = e;
    } else if (text.startsWith("<!--", i)) {
      const e = text.indexOf("-->", i + 4);
      if (e < 0 || text.slice(i + 4, e).includes("--")) kaputt("Kommentar");
      i = e + 3;
    } else if (text.startsWith("<![CDATA[", i)) {
      const e = text.indexOf("]]>", i);
      if (e < 0 || stapel.length === 1) kaputt("CDATA");
      oben.text += text.slice(i + 9, e);
      i = e + 3;
    } else if (text.startsWith("<?", i)) {
      const e = text.indexOf("?>", i);
      if (e < 0 || /^<\?xml[\s?]/i.test(text.slice(i, i + 6))) kaputt("Verarbeitungsanweisung (die XML-Erklärung darf nur ganz am Anfang stehen)");
      i = e + 2;
    } else if (text[i + 1] === "/") {
      ENDE.lastIndex = i;
      const m = ENDE.exec(text);
      if (!m) kaputt("Endtag");
      if (stapel.length === 1 || oben.tag !== m[1]) kaputt(`</${m[1]}> schließt <${oben.tag}>`);
      stapel.pop();
      i = ENDE.lastIndex;
    } else {
      ANFANG.lastIndex = i;
      let m = ANFANG.exec(text);
      if (!m) kaputt("Tag");
      if (!NAME.test(m[1])) kaputt(`„${m[1]}“ ist kein XML-Name`);
      if (stapel.length === 1 && dokument.kinder.length) kaputt("zweites Wurzelelement");
      const k = {tag: m[1], attr: {}, kinder: [], text: "", ns: oben.ns};
      i = ANFANG.lastIndex;
      for (ATTRIBUT.lastIndex = i; (m = ATTRIBUT.exec(text)); ATTRIBUT.lastIndex = i) {
        if (!NAME.test(m[1])) kaputt(`„${m[1]}“ ist kein Attributname`);
        if (m[1] in k.attr) kaputt(`Attribut ${m[1]} doppelt`);
        k.attr[m[1]] = aufloesen(m[2] ?? m[3]);
        i = ATTRIBUT.lastIndex;
      }
      SCHLUSS.lastIndex = i;
      if (!(m = SCHLUSS.exec(text))) kaputt(`Tag <${k.tag}> nicht geschlossen oder Attribut ohne Anführungszeichen`);
      i = SCHLUSS.lastIndex;
      const eigene = Object.entries(k.attr).filter(([n]) => n.startsWith("xmlns:")).map(([n, v]) => [n.slice(6), v]);
      if (eigene.length) k.ns = {...oben.ns, ...Object.fromEntries(eigene)};
      kuerzel(k.tag, k.ns);
      for (const n of Object.keys(k.attr)) if (!n.startsWith("xmlns")) kuerzel(n, k.ns);
      oben.kinder.push(k);
      if (!m[1]) stapel.push(k);
    }
  }
  if (stapel.length !== 1) throw new Error(`XML nicht wohlgeformt: <${stapel[stapel.length - 1].tag}> wird nicht geschlossen`);
  if (dokument.kinder.length !== 1) throw new Error("XML nicht wohlgeformt: kein Wurzelelement");
  return dokument.kinder[0];
}
// Wege durch den Baum: kinder() = direkte Kinder mit diesem Namen; kind() = genau eines je Schritt; alle() = in beliebiger Tiefe
const kinder = (k, tag) => k.kinder.filter(c => c.tag === tag);
function kind(k, ...weg) {
  for (const tag of weg) {
    const treffer = kinder(k, tag);
    assert.equal(treffer.length, 1, `<${tag}> soll in <${k.tag}> genau einmal vorkommen`);
    k = treffer[0];
  }
  return k;
}
const alle = (k, tag, aus = []) => { for (const c of k.kinder) { if (c.tag === tag) aus.push(c); alle(c, tag, aus); } return aus; };
const inhalte = k => k.kinder.length ? k.kinder.flatMap(inhalte) : [k.text];        // alle Textinhalte unterhalb eines Elements

// ---------------------------------------------------------------------------------------------- Beispiele
const SONDER = `Müller & Söhne <"Bau" 'Nord'> ]]> a&amp;b`;                        // & < > " ' und zwei Fallen: ]]> und ein schon maskiertes &
const FAELLE = {
  xrechnung: eingabe(),
  en16931: eingabe({absender: {telefon: "", email: "", ustid: "DE123456789", steuernummer: "", bic: "COBADEFFXXX", bank: "Commerzbank"},
    empfaenger: {email: "", referenz: "04011000-12345-06"}, nummer: "17/2026", leistung_von: "2026-11-01", leistung_bis: "2026-11-30",
    zahlungsziel_tage: "14", positionen: [{text: "Honorar", betrag: "1.250,00"}]}),
  sieben: eingabe({absender: {ustsatz: "7", form: "wir", ustid: "DE123456789"}, empfaenger: {land: "AT", plz: "1010", ort: "Wien"},
    zahlungsziel_tage: "0", positionen: [{text: "Bücher", betrag: "0,05"}, {text: "Versand", betrag: "3,33"}, {text: "Beratung", stunden: "0,25", satz: "333,33"}]}),
  viele: eingabe({nummer: "2026-002", positionen: Array.from({length: 8}, (_, i) => i % 3 ? {text: `Leistung ${i + 1}`, betrag: `${100 + i},${String(i * 7 % 100).padStart(2, "0")}`}
    : {text: `Beratung ${i + 1}`, stunden: `${1 + i % 5},25`, satz: "133,3333"})}),
  sonder: eingabe({empfaenger: {name: SONDER, strasse: `Am "Hafen" 5 & 7`, referenz: `PO <4711> & 'A'`}, leistung: `die Planung „Dach & Fach“ <Entwurf 'B'>`,
    positionen: [{text: SONDER, betrag: "100"}]}),
};
const erzeugt = {};
async function rechnung(name) {                                                    // jede Beispielrechnung nur einmal erzeugen
  const a = await (erzeugt[name] ||= E.erzeuge(FAELLE[name], mittel, JETZT));
  assert.equal(a.ok, true, `${name}: ${JSON.stringify(a.fehler)}`);
  return {a, x: xmlLies(a.xmlText)};
}

// Zahl mit Punkt und höchstens vier Nachkommastellen → BigInt in Zehntausendsteln
function zahl(s, wozu) {
  assert.match(s, /^\d+(\.\d{1,4})?$/, `${wozu}: „${s}“ soll eine Zahl mit Punkt sein`);
  const [ganz, bruch = ""] = s.split(".");
  return BigInt(ganz) * 10000n + BigInt((bruch + "0000").slice(0, 4));
}
// Betrag: genau zwei Nachkommastellen, Punkt als Trenner → Cent
function cent(s, wozu) {
  assert.match(s, /^\d+\.\d{2}$/, `${wozu}: Betrag „${s}“ soll zwei Nachkommastellen und einen Punkt haben`);
  return BigInt(s.replace(".", ""));
}
const abrechnung = x => kind(x, "rsm:SupplyChainTradeTransaction", "ram:ApplicableHeaderTradeSettlement");
const vertrag = x => kind(x, "rsm:SupplyChainTradeTransaction", "ram:ApplicableHeaderTradeAgreement");
const zeilen = x => kinder(kind(x, "rsm:SupplyChainTradeTransaction"), "ram:IncludedSupplyChainTradeLineItem");
const tag8 = k => { const d = kind(k, "udt:DateTimeString"); assert.equal(d.attr.format, "102"); return d.text; };

// Die Rechenregeln der EN 16931 für eine Rechnung mit einem Steuersatz, ohne Zu- und Abschläge und ohne Anzahlung
function pruefeRechenregeln(x, wozu) {
  const kopf = kind(abrechnung(x), "ram:SpecifiedTradeSettlementHeaderMonetarySummation");
  const wert = tag => cent(kind(kopf, tag).text, `${wozu} ${tag}`);
  const steuern = kinder(abrechnung(x), "ram:ApplicableTradeTax");
  assert.equal(steuern.length, 1, `${wozu}: genau eine Steueraufschlüsselung`);
  // das Formular kennt nur Rechnungen mit Umsatzsteuer: Steuerart VAT, Kategorie S (Regelbesteuerung), Satz über null
  assert.deepEqual([kind(steuern[0], "ram:TypeCode").text, kind(steuern[0], "ram:CategoryCode").text], ["VAT", "S"], `${wozu}: Steuerart und Kategorie im Kopf`);
  const satz = zahl(kind(steuern[0], "ram:RateApplicablePercent").text, `${wozu} Steuersatz`);
  assert.ok(satz > 0n, `${wozu}: Steuersatz über null`);
  let summe = 0n;
  zeilen(x).forEach((z, i) => {
    assert.equal(kind(z, "ram:AssociatedDocumentLineDocument", "ram:LineID").text, String(i + 1), `${wozu}: Zeilen fortlaufend nummeriert`);
    const netto = cent(kind(z, "ram:SpecifiedLineTradeSettlement", "ram:SpecifiedTradeSettlementLineMonetarySummation", "ram:LineTotalAmount").text, `${wozu} Zeile ${i + 1}`);
    const menge = zahl(kind(z, "ram:SpecifiedLineTradeDelivery", "ram:BilledQuantity").text, `${wozu} Menge ${i + 1}`);
    const preis = zahl(kind(z, "ram:SpecifiedLineTradeAgreement", "ram:NetPriceProductTradePrice", "ram:ChargeAmount").text, `${wozu} Preis ${i + 1}`);
    const abweichung = menge * preis - netto * 1000000n;                           // Menge × Preis in Hundertmillionsteln gegen den Zeilenbetrag
    assert.ok(abweichung <= 500000n && abweichung > -500000n, `${wozu} Zeile ${i + 1}: Menge × Preis soll gerundet den Zeilenbetrag ergeben`);
    assert.ok(netto > 0n, `${wozu} Zeile ${i + 1}: Betrag über null`);
    const zs = kind(z, "ram:SpecifiedLineTradeSettlement", "ram:ApplicableTradeTax");
    assert.equal(zahl(kind(zs, "ram:RateApplicablePercent").text, "Satz der Zeile"), satz, `${wozu} Zeile ${i + 1}: Steuersatz wie im Kopf`);
    assert.deepEqual([kind(zs, "ram:TypeCode").text, kind(zs, "ram:CategoryCode").text], ["VAT", "S"], `${wozu} Zeile ${i + 1}: Steuerart und Kategorie wie im Kopf`);
    assert.match(kind(z, "ram:SpecifiedLineTradeDelivery", "ram:BilledQuantity").attr.unitCode || "", /^[A-Z0-9]{2,3}$/, `${wozu} Zeile ${i + 1}: Mengeneinheit als Kürzel (UN/ECE Rec. 20)`);
    summe += netto;
  });
  assert.ok(zeilen(x).length >= 1, `${wozu}: mindestens eine Zeile`);
  assert.equal(wert("ram:LineTotalAmount"), summe, `${wozu}: Summe der Zeilen = Zwischensumme`);                       // BR-CO-10
  assert.equal(wert("ram:TaxBasisTotalAmount"), summe, `${wozu}: Netto ohne Zu- und Abschläge = Zwischensumme`);       // BR-CO-13
  const basis = cent(kind(steuern[0], "ram:BasisAmount").text, `${wozu} Basis`), steuer = cent(kind(steuern[0], "ram:CalculatedAmount").text, `${wozu} Steuer`);
  assert.equal(basis, summe, `${wozu}: Steuerbasis = Summe der Zeilen`);                                               // BR-S-08
  assert.equal(steuer, (basis * satz + 500000n) / 1000000n, `${wozu}: Steuer = Basis mal Satz, kaufmännisch gerundet`); // BR-S-09
  assert.equal(wert("ram:TaxTotalAmount"), steuer, `${wozu}: Steuersumme = Steuer der Aufschlüsselung`);               // BR-CO-14
  assert.equal(wert("ram:GrandTotalAmount"), wert("ram:TaxBasisTotalAmount") + wert("ram:TaxTotalAmount"), `${wozu}: Brutto = Netto + Steuer`);   // BR-CO-15
  assert.equal(wert("ram:DuePayableAmount"), wert("ram:GrandTotalAmount"), `${wozu}: zu zahlen = Brutto`);            // BR-CO-16
  assert.equal(kind(kopf, "ram:TaxTotalAmount").attr.currencyID, "EUR");
  assert.equal(kind(abrechnung(x), "ram:InvoiceCurrencyCode").text, "EUR");
  // jeder Betrag der Datei: zwei Nachkommastellen, Punkt; Preise, Mengen und Sätze: Punkt, nie ein Komma
  const betraege = (k, aus = []) => { for (const c of k.kinder) { if (/Amount$/.test(c.tag) && c.tag !== "ram:ChargeAmount") aus.push(c); betraege(c, aus); } return aus; };
  for (const b of betraege(x)) cent(b.text, `${wozu} <${b.tag}>`);
  assert.ok(betraege(x).length >= 8);
}

// ---------------------------------------------------------------------------------------------- der Leser selbst
test("XML-Leser: nimmt Wohlgeformtes an und weist Kaputtes zurück", () => {
  const gut = xmlLies(`<?xml version='1.0' encoding='UTF-8'?>\n<a:w xmlns:a="urn:x" b="1 &lt; 2"><a:k>Tom &amp; Jerry &#228;</a:k><leer/><!-- so --></a:w>\n`);
  assert.equal(gut.attr.b, "1 < 2");
  assert.equal(kind(gut, "a:k").text, "Tom & Jerry ä");
  const kaputt = {
    "Steuerzeichen": "<a>x\u0001y</a>", "Seitenvorschub": "<a>\u000c</a>", "U+FFFE": "<a>\ufffe</a>", "einzelnes Surrogat": "<a>\ud800</a>",
    "loses &": "<a>Tom & Jerry</a>", "loses <": "<a>1 < 2</a>", "unbekannte Entität": "<a>&nbsp;</a>", "Verweis auf Steuerzeichen": "<a>&#1;</a>",
    "falsch geschachtelt": "<a><b></a></b>", "nicht geschlossen": "<a><b></b>", "zwei Wurzeln": "<a/><b/>", "Text nach der Wurzel": "<a/>x",
    "Attribut doppelt": `<a b="1" b="2"/>`, "Attribut ohne Anführungszeichen": "<a b=1/>", "< im Attribut": `<a b="<"/>`,
    "Kürzel nicht vereinbart": "<x:a/>", "]]> im Text": "<a>]]></a>", "leer": "", "nur Text": "Rechnung", "Erklärung nicht am Anfang": "\n<?xml version='1.0'?><a/>",
  };
  for (const [was, text] of Object.entries(kaputt)) assert.throws(() => xmlLies(text), Error, `${was} hätte auffallen müssen`);
});

// ---------------------------------------------------------------------------------------------- Aufbau
for (const name of Object.keys(FAELLE)) test(`XML ${name}: wohlgeformt, UTF-8, eine Rechnung in Euro`, async () => {
  const {a, x} = await rechnung(name);
  assert.deepEqual(Buffer.from(a.xml), Buffer.from(a.xmlText, "utf8"), "die XML-Bytes sind der Text in UTF-8");
  assert.ok(a.xmlText.startsWith("<?xml"), "beginnt mit der XML-Erklärung, ohne BOM oder Leerraum davor");
  assert.match(a.xmlText.slice(0, 60), /encoding=["']UTF-8["']/i);
  assert.equal(x.tag.split(":")[1], "CrossIndustryInvoice");
  assert.equal(x.ns[x.tag.split(":")[0]], "urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100");
  assert.equal(kind(x, "rsm:ExchangedDocument", "ram:TypeCode").text, "380", "Belegart Rechnung");
  assert.equal(kind(abrechnung(x), "ram:InvoiceCurrencyCode").text, "EUR");
  assert.equal(zeilen(x).length, FAELLE[name].positionen.length, "jede Position ist eine Zeile");
  // elektronische Adressen tragen ihr Kennzeichen (BR-62, BR-63): „EM“ steht für E-Mail
  for (const adresse of alle(x, "ram:URIUniversalCommunication")) assert.equal(kind(adresse, "ram:URIID").attr.schemeID, "EM", "E-Mail-Adresse ohne Kennzeichen");
});

// ---------------------------------------------------------------------------------------------- Rechenregeln
for (const name of Object.keys(FAELLE)) test(`XML ${name}: Rechenregeln der EN 16931, Beträge mit zwei Nachkommastellen und Punkt`, async () => {
  const {x} = await rechnung(name);
  pruefeRechenregeln(x, name);
});

test("XML: Die Beträge sind die der Rechnung (19 %: 338,40 + 64,30 = 402,70)", async () => {
  const {x} = await rechnung("xrechnung");
  const kopf = kind(abrechnung(x), "ram:SpecifiedTradeSettlementHeaderMonetarySummation");
  assert.deepEqual(["ram:LineTotalAmount", "ram:TaxBasisTotalAmount", "ram:TaxTotalAmount", "ram:GrandTotalAmount", "ram:DuePayableAmount"].map(t => kind(kopf, t).text),
    ["338.40", "338.40", "64.30", "402.70", "402.70"]);
  const [zeit, fest] = zeilen(x);
  assert.equal(kind(zeit, "ram:SpecifiedLineTradeDelivery", "ram:BilledQuantity").attr.unitCode, "HUR", "nach Zeit: Einheit Stunde");
  assert.equal(zahl(kind(zeit, "ram:SpecifiedLineTradeDelivery", "ram:BilledQuantity").text), 25000n);
  assert.equal(zahl(kind(zeit, "ram:SpecifiedLineTradeAgreement", "ram:NetPriceProductTradePrice", "ram:ChargeAmount").text), 1200000n);
  assert.equal(zahl(kind(fest, "ram:SpecifiedLineTradeDelivery", "ram:BilledQuantity").text), 10000n, "fester Betrag: Menge 1");
  assert.notEqual(kind(fest, "ram:SpecifiedLineTradeDelivery", "ram:BilledQuantity").attr.unitCode, "HUR", "fester Betrag: nicht in Stunden");
  assert.equal(zahl(kind(abrechnung(x), "ram:ApplicableTradeTax", "ram:RateApplicablePercent").text), 190000n, "19 %");
});

test("XML: 7 % und ein Stundensatz mit Bruchteilen eines Cents kommen ungekürzt an", async () => {
  const {x} = await rechnung("sieben");
  assert.equal(zahl(kind(abrechnung(x), "ram:ApplicableTradeTax", "ram:RateApplicablePercent").text), 70000n);
  const {x: v} = await rechnung("viele");
  assert.equal(zahl(kind(zeilen(v)[0], "ram:SpecifiedLineTradeAgreement", "ram:NetPriceProductTradePrice", "ram:ChargeAmount").text), 1333333n, "133,3333 je Stunde");
});

test("XML: 150 zufällige Rechnungen halten die Rechenregeln", () => {
  let z = 4711;
  const zufall = n => (z = (Math.imul(z, 1103515245) + 12345) >>> 0) % n;
  for (let i = 0; i < 150; i++) {
    const positionen = Array.from({length: 1 + zufall(7)}, () => zufall(2)
      ? {text: "fest", betrag: `${zufall(100000)},${String(1 + zufall(99)).padStart(2, "0")}`}
      : {text: "Zeit", stunden: `${1 + zufall(40)},${zufall(100)}`, satz: `${1 + zufall(400)},${zufall(10000)}`});
    const {r, fehler} = E.aufbereiten(eingabe({absender: {ustsatz: zufall(2) ? "19" : "7"}, positionen}), JETZT);
    assert.deepEqual(fehler, [], JSON.stringify(positionen));
    pruefeRechenregeln(xmlLies(E.xmlBauen(r)), JSON.stringify(positionen));
  }
});

// ---------------------------------------------------------------------------------------------- Profil
const URN_EN = "urn:cen.eu:en16931:2017", URN_XR = URN_EN + "#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0";
const profilKennung = x => kind(x, "rsm:ExchangedDocumentContext", "ram:GuidelineSpecifiedDocumentContextParameter", "ram:ID").text;

test("Profil: XRECHNUNG, wenn Telefon und E-Mail des Absenders und die E-Mail des Empfängers da sind", async () => {
  const {a, x} = await rechnung("xrechnung");
  assert.equal(a.profil, "xrechnung");
  assert.equal(profilKennung(x), URN_XR);
  // was XRECHNUNG über die Norm hinaus verlangt: Käuferreferenz, Ansprechpartner mit Telefon und E-Mail, elektronische Adressen
  assert.ok(kind(vertrag(x), "ram:BuyerReference").text, "Käuferreferenz (BR-DE-15)");
  const kontakt = kind(vertrag(x), "ram:SellerTradeParty", "ram:DefinedTradeContact");
  assert.ok(kind(kontakt, "ram:PersonName").text);
  assert.equal(kind(kontakt, "ram:TelephoneUniversalCommunication", "ram:CompleteNumber").text, "030 1234567");
  assert.equal(kind(kontakt, "ram:EmailURIUniversalCommunication", "ram:URIID").text, "max@mustermann.example");
  assert.equal(kind(vertrag(x), "ram:SellerTradeParty", "ram:URIUniversalCommunication", "ram:URIID").text, "max@mustermann.example");
  assert.equal(kind(vertrag(x), "ram:BuyerTradeParty", "ram:URIUniversalCommunication", "ram:URIID").text, "rechnung@beispiel-gmbh.example");
  // der Geschäftsprozess (BT-23) ist genannt, wie ihn die XRECHNUNG vorsieht
  assert.match(kind(x, "rsm:ExchangedDocumentContext", "ram:BusinessProcessSpecifiedDocumentContextParameter", "ram:ID").text, /^urn:fdc:peppol\.eu:/);
});

test("Profil: fehlt Telefon, eigene E-Mail oder E-Mail des Empfängers, wird es EN 16931 – mit Hinweis", async () => {
  const {a: voll} = await rechnung("xrechnung");
  for (const mehr of [{absender: {telefon: ""}}, {absender: {email: ""}}, {empfaenger: {email: ""}}, {absender: {telefon: "", email: ""}, empfaenger: {email: ""}}]) {
    const a = await E.erzeuge(eingabe(mehr), mittel, JETZT), wozu = JSON.stringify(mehr);
    assert.equal(a.ok, true, wozu);
    assert.equal(a.profil, "en16931", wozu);
    assert.equal(profilKennung(xmlLies(a.xmlText)), URN_EN, wozu);
    assert.ok(a.hinweise.length > voll.hinweise.length, "ein Hinweis mehr als bei vollständigen Angaben (was für XRECHNUNG fehlt): " + wozu);
    pruefeRechenregeln(xmlLies(a.xmlText), wozu);
  }
});

test("Profil: Die Käuferreferenz wird übernommen; ohne Angabe steht sie nur bei XRECHNUNG da", async () => {
  const referenz = async mehr => alle(xmlLies((await E.erzeuge(eingabe(mehr), mittel, JETZT)).xmlText), "ram:BuyerReference").map(k => k.text);
  assert.deepEqual(await referenz({empfaenger: {referenz: "04011000-12345-06"}}), ["04011000-12345-06"]);
  assert.deepEqual(await referenz({empfaenger: {referenz: "PO 4711", email: ""}}), ["PO 4711"]);
  assert.deepEqual(await referenz({empfaenger: {referenz: "", email: ""}}), []);
  assert.equal((await referenz({empfaenger: {referenz: ""}})).length, 1);
});

// ---------------------------------------------------------------------------------------------- Pflichtangaben
test("Pflichtangaben: Nummer, Datum, Verkäufer, Käufer, Steuernummer, IBAN und Fälligkeit stehen in der XML", async () => {
  const {x} = await rechnung("xrechnung");
  assert.equal(kind(x, "rsm:ExchangedDocument", "ram:ID").text, "2026-001");
  assert.equal(tag8(kind(x, "rsm:ExchangedDocument", "ram:IssueDateTime")), "20261202");
  const v = kind(vertrag(x), "ram:SellerTradeParty"), k = kind(vertrag(x), "ram:BuyerTradeParty");
  assert.equal(kind(v, "ram:Name").text, "Max Mustermann");
  assert.deepEqual(["ram:LineOne", "ram:PostcodeCode", "ram:CityName", "ram:CountryID"].map(t => kind(v, "ram:PostalTradeAddress", t).text), ["Musterstraße 1", "12345", "Musterstadt", "DE"]);
  assert.equal(kind(k, "ram:Name").text, "Beispiel GmbH");
  assert.deepEqual(["ram:LineOne", "ram:PostcodeCode", "ram:CityName", "ram:CountryID"].map(t => kind(k, "ram:PostalTradeAddress", t).text), ["Hauptstraße 5", "10115", "Berlin", "DE"]);
  assert.ok(inhalte(k).includes("Buchhaltung"), "der Zusatz zur Anschrift des Empfängers steht in der XML");
  const steuer = kind(v, "ram:SpecifiedTaxRegistration", "ram:ID");
  assert.deepEqual([steuer.attr.schemeID, steuer.text], ["FC", "12/345/67890"], "Steuernummer mit Kennzeichen FC");
  assert.ok(kinder(v, "ram:ID").length === 1, "ohne USt-IdNr. braucht der Verkäufer eine weitere Kennung (BR-CO-26)");
  const zahlung = kind(abrechnung(x), "ram:SpecifiedTradeSettlementPaymentMeans");
  assert.equal(kind(zahlung, "ram:PayeePartyCreditorFinancialAccount", "ram:IBANID").text, "DE89370400440532013000", "IBAN ohne Leerzeichen");
  assert.match(kind(zahlung, "ram:TypeCode").text, /^(?:58|30)$/, "Zahlart Überweisung (58 SEPA-Überweisung oder 30 Überweisung)");
  assert.equal(tag8(kind(abrechnung(x), "ram:SpecifiedTradePaymentTerms", "ram:DueDateDateTime")), "20270101", "Fälligkeit");
  assert.equal(tag8(kind(x, "rsm:SupplyChainTradeTransaction", "ram:ApplicableHeaderTradeDelivery", "ram:ActualDeliverySupplyChainEvent", "ram:OccurrenceDateTime")), "20261202", "Leistungsdatum");
  for (const z of zeilen(x)) assert.ok(kind(z, "ram:SpecifiedTradeProduct", "ram:Name").text, "jede Zeile hat eine Bezeichnung");
});

test("Pflichtangaben: Mit USt-IdNr. steht sie mit Kennzeichen VA da; BIC und Leistungszeitraum kommen dazu", async () => {
  const {x} = await rechnung("en16931");
  const v = kind(vertrag(x), "ram:SellerTradeParty");
  const steuer = kind(v, "ram:SpecifiedTaxRegistration", "ram:ID");
  assert.deepEqual([steuer.attr.schemeID, steuer.text], ["VA", "DE123456789"]);
  assert.equal(kind(x, "rsm:ExchangedDocument", "ram:ID").text, "17/2026", "die Nummer steht unverändert in der XML");
  assert.equal(kind(abrechnung(x), "ram:SpecifiedTradeSettlementPaymentMeans", "ram:PayeeSpecifiedCreditorFinancialInstitution", "ram:BICID").text, "COBADEFFXXX");
  const zeitraum = kind(abrechnung(x), "ram:BillingSpecifiedPeriod");
  assert.deepEqual([tag8(kind(zeitraum, "ram:StartDateTime")), tag8(kind(zeitraum, "ram:EndDateTime"))], ["20261101", "20261130"]);
  assert.equal(tag8(kind(abrechnung(x), "ram:SpecifiedTradePaymentTerms", "ram:DueDateDateTime")), "20261216", "2.12. + 14 Tage");
  assert.equal(alle(x, "ram:DefinedTradeContact").length, 0, "ohne Telefon und E-Mail kein leerer Ansprechpartner");
});

test("Pflichtangaben: Das Leistungsdatum der XML ist das der Eingabe, nicht das Rechnungsdatum", async () => {
  const lies = async mehr => { const a = await E.erzeuge(eingabe(mehr), mittel, JETZT); assert.equal(a.ok, true, JSON.stringify(a.fehler)); return xmlLies(a.xmlText); };
  const leistung = x => tag8(kind(x, "rsm:SupplyChainTradeTransaction", "ram:ApplicableHeaderTradeDelivery", "ram:ActualDeliverySupplyChainEvent", "ram:OccurrenceDateTime"));
  let x = await lies({leistung_von: "2026-11-17"});
  assert.equal(leistung(x), "20261117");
  assert.equal(tag8(kind(x, "rsm:ExchangedDocument", "ram:IssueDateTime")), "20261202", "das Rechnungsdatum bleibt der 2.12.");
  // Zeitraum über mehrere Monate: Anfang und Ende stehen da, das Leistungsdatum liegt darin
  x = await lies({leistung_von: "2026-09-15", leistung_bis: "2026-11-14"});
  const zeitraum = kind(abrechnung(x), "ram:BillingSpecifiedPeriod");
  assert.deepEqual([tag8(kind(zeitraum, "ram:StartDateTime")), tag8(kind(zeitraum, "ram:EndDateTime"))], ["20260915", "20261114"]);
  assert.ok(leistung(x) >= "20260915" && leistung(x) <= "20261114", `Leistungsdatum ${leistung(x)} liegt im Zeitraum`);
});

test("Pflichtangaben: Das Land von Absender und Empfänger steht als Kürzel in der XML – auch im Ausland", async () => {
  const laender = async mehr => {
    const a = await E.erzeuge(eingabe(mehr), mittel, JETZT);
    assert.equal(a.ok, true, JSON.stringify(a.fehler));
    return ["ram:SellerTradeParty", "ram:BuyerTradeParty"].map(partei => kind(vertrag(xmlLies(a.xmlText)), partei, "ram:PostalTradeAddress", "ram:CountryID").text);
  };
  assert.deepEqual(await laender({}), ["DE", "DE"]);
  assert.deepEqual(await laender({empfaenger: {land: "at", plz: "1010", ort: "Wien"}}), ["DE", "AT"]);
  assert.deepEqual(await laender({absender: {land: "CH", plz: "8000", ort: "Zürich"}}), ["CH", "DE"]);
  assert.deepEqual(await laender({absender: {land: ""}, empfaenger: {land: ""}}), ["DE", "DE"], "ohne Angabe: Deutschland");
});

test("Pflichtangaben: Steuernummer und USt-IdNr. zusammen stehen beide da", async () => {
  const a = await E.erzeuge(eingabe({absender: {ustid: "DE123456789"}}), mittel, JETZT);
  const ids = alle(kind(vertrag(xmlLies(a.xmlText)), "ram:SellerTradeParty"), "ram:SpecifiedTaxRegistration").map(k => kind(k, "ram:ID"));
  assert.deepEqual(ids.map(k => [k.attr.schemeID, k.text]).sort(), [["FC", "12/345/67890"], ["VA", "DE123456789"]]);
});

test("Datum: Jedes Datum der XML hat das Format 102 (JJJJMMTT) und ist ein echter Tag", async () => {
  for (const name of Object.keys(FAELLE)) {
    const {x} = await rechnung(name), daten = alle(x, "udt:DateTimeString");
    assert.ok(daten.length >= 3, "Rechnungsdatum, Leistungsdatum, Fälligkeit");
    for (const d of daten) {
      assert.equal(d.attr.format, "102");
      assert.match(d.text, /^20\d{6}$/, name);
      const t = new Date(Date.UTC(+d.text.slice(0, 4), +d.text.slice(4, 6) - 1, +d.text.slice(6, 8)));
      assert.equal(t.toISOString().slice(0, 10).replace(/-/g, ""), d.text, `${name}: ${d.text} ist kein Kalendertag`);
    }
  }
});

test("Fälligkeit: Rechnungsdatum plus Zahlungsziel; bei 0 Tagen der Rechnungstag", async () => {
  const faellig = async mehr => tag8(kind(abrechnung(xmlLies((await E.erzeuge(eingabe(mehr), mittel, JETZT)).xmlText)), "ram:SpecifiedTradePaymentTerms", "ram:DueDateDateTime"));
  assert.equal(await faellig({zahlungsziel_tage: "0"}), "20261202");
  assert.equal(await faellig({zahlungsziel_tage: "30"}), "20270101");
  assert.equal(await faellig({datum: "2028-02-01", leistung_von: "2028-02-01", zahlungsziel_tage: "28"}), "20280229");
  assert.equal(await faellig({zahlungsziel_tage: "", absender: {zahlungsziel: "14"}}), "20261216", "Ziel aus „Meine Angaben“");
});

// ---------------------------------------------------------------------------------------------- Sonderzeichen
test("Sonderzeichen: & < > \" ' kommen maskiert und unverändert an", async () => {
  // Gelesen wird mit dem strengen Leser: Ein loses & oder <, ein „]]>“ im Text oder eine falsch maskierte Stelle ließe ihn
  // scheitern oder ergäbe einen anderen Text. WIE maskiert wird (&amp;, &#38;, CDATA), ist damit frei.
  const {x} = await rechnung("sonder");
  assert.equal(kind(vertrag(x), "ram:BuyerTradeParty", "ram:Name").text, SONDER);
  assert.equal(kind(vertrag(x), "ram:BuyerTradeParty", "ram:PostalTradeAddress", "ram:LineOne").text, `Am "Hafen" 5 & 7`);
  assert.equal(kind(vertrag(x), "ram:BuyerReference").text, `PO <4711> & 'A'`);
  assert.equal(kind(zeilen(x)[0], "ram:SpecifiedTradeProduct", "ram:Name").text, SONDER);
  assert.ok(kind(x, "rsm:ExchangedDocument", "ram:IncludedNote", "ram:Content").text.includes(`„Dach & Fach“ <Entwurf 'B'>`));
});

// ---------------------------------------------------------------------------------------------- Kopiertes
// Besondere Zeichen stehen hier nur als Nummern, damit sie nicht unsichtbar in dieser Datei stecken
const Z = (...nummern) => String.fromCharCode(...nummern);

test("Kopiertes: Umlaute aus zwei Zeichen, geschützter Bindestrich, Ligatur, weicher Trennstrich und fremder Leerraum werden gewöhnlicher Text", async () => {
  const faelle = [
    ["Mu" + Z(0x308) + "ller GmbH", "M" + Z(0xFC) + "ller GmbH", "u + Trema, wie es macOS liefert, wird ein ü"],
    ["Meier" + Z(0x2011) + "Schulze GbR", "Meier-Schulze GbR", "geschützter Bindestrich aus Word wird ein Bindestrich"],
    ["Pro" + Z(0xFB01) + "l GmbH", "Profil GmbH", "Ligatur „fi“ aus einer kopierten PDF wird f und i"],
    ["Bei" + Z(0xAD) + "spiel" + Z(0x200B) + " GmbH", "Beispiel GmbH", "weicher Trennstrich und Leerzeichen der Breite null fallen weg"],
    ["Beispiel" + Z(0xA0) + "GmbH\t&\r\n  Co. KG", "Beispiel GmbH & Co. KG", "geschütztes Leerzeichen, Tabulator und Zeilenumbruch werden je ein Leerzeichen"],
  ];
  for (const [roh, erwartet, was] of faelle) {
    const a = await E.erzeuge(eingabe({empfaenger: {name: roh}, positionen: [{text: roh, betrag: "100"}]}), mittel, JETZT);
    assert.equal(a.ok, true, `${was}: die Rechnung soll entstehen – ${JSON.stringify(a.fehler)}`);
    const x = xmlLies(a.xmlText);
    assert.equal(kind(vertrag(x), "ram:BuyerTradeParty", "ram:Name").text, erwartet, was);
    assert.equal(kind(zeilen(x)[0], "ram:SpecifiedTradeProduct", "ram:Name").text, erwartet, was + " (Position)");
  }
});

// ---------------------------------------------------------------------------------------------- Steuerzeichen
// Eine Eingabe, in der jedes Textfeld gefüllt ist
const VOLL = eingabe({absender: {kontakt: "Erika Muster", bank: "Musterbank", kontoinhaber: "Max Mustermann", bic: "COBADEFFXXX", ustid: "DE123456789",
  ortszeile: "Musterstadt"}, empfaenger: {referenz: "PO 4711"}, anrede: "Sehr geehrte Frau Muster,", leistung_bis: "2026-12-02"});
// alle Textfelder als [Name, lesen, setzen]
function felder(e) {
  const aus = [];
  for (const teil of ["absender", "empfaenger"]) for (const f of Object.keys(e[teil])) aus.push([`${teil}.${f}`, x => x[teil][f], (x, v) => { x[teil][f] = v; }]);
  for (const f of ["nummer", "datum", "anrede", "leistung", "leistung_von", "leistung_bis", "zahlungsziel_tage"]) aus.push([f, x => x[f], (x, v) => { x[f] = v; }]);
  e.positionen.forEach((p, i) => { for (const f of Object.keys(p)) aus.push([`positionen[${i}].${f}`, x => x.positionen[i][f], (x, v) => { x.positionen[i][f] = v; }]); });
  return aus;
}
const kopie = e => JSON.parse(JSON.stringify(e));

// Zeichen, die es in keinem Text geben darf (U+FFFE, U+FFFF) und halbe Zeichenpaare – über ihre Nummern angelegt,
// damit sie nicht unsichtbar in dieser Datei stehen
const NICHTZEICHEN = String.fromCharCode(0xFFFE, 0xFFFF), HALBE = [String.fromCharCode(0xD800), String.fromCharCode(0xDFFF)];

test("Steuerzeichen: aus keinem Eingabefeld gelangen sie in die XML – sie bleibt wohlgeformt, und die Rechnung entsteht trotzdem", async () => {
  // mitten im Wert: NUL, SOH, Rückschritt, US, DEL, U+FFFE/FFFF; am Rand zusätzlich Zeilen- und Seitenvorschub
  const mitten = "\u0000\u0001\u0008\u001f\u007f" + NICHTZEICHEN, rand = "\u000b\u000c\u0002";
  const verdorben = [], abgelehnt = [];
  for (const [name, lies, setze] of felder(VOLL)) {
    const e = kopie(VOLL), wert = String(lies(e));
    setze(e, rand + wert.slice(0, 1) + mitten + wert.slice(1) + rand);
    const a = await E.erzeuge(e, mittel, JETZT);
    if (!a.ok) { abgelehnt.push(`${name}: ${a.fehler.join(" ")}`); continue; }
    try { xmlLies(a.xmlText); } catch (x) { verdorben.push(`${name}: ${x.message}`); continue; }
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(a.xmlText)) verdorben.push(`${name}: Steuerzeichen in der XML`);
  }
  assert.ok(felder(VOLL).length >= 35, "die Probe soll wirklich alle Felder erfassen");
  assert.deepEqual(verdorben, [], "erzeugte XML mit unzulässigen Zeichen");
  assert.deepEqual(abgelehnt, [], "mitkopierte Steuerzeichen sollen die Rechnung nicht verhindern");
});

test("Steuerzeichen: am Rand eines Feldes ändern sie die Rechnung nicht", async () => {
  const sauber = await E.erzeuge(VOLL, mittel, JETZT), abweichend = [];
  assert.equal(sauber.ok, true, JSON.stringify(sauber.fehler));
  for (const [name, lies, setze] of felder(VOLL)) {
    const e = kopie(VOLL);
    setze(e, "\u0001\u000b" + lies(e) + "\u0008\u001f");
    const a = await E.erzeuge(e, mittel, JETZT);
    if (!a.ok || a.xmlText !== sauber.xmlText) abweichend.push(name);
  }
  assert.deepEqual(abweichend, []);
});

test("Steuerzeichen: Ein halbes Zeichenpaar oder U+FFFE wird gemeldet oder entfernt – nie in die XML geschrieben", async () => {
  for (const [name, , setze] of felder(VOLL)) for (const boese of [...HALBE, NICHTZEICHEN[0]]) {
    const e = kopie(VOLL);
    setze(e, boese);
    const a = await E.erzeuge(e, mittel, JETZT);
    if (a.ok) xmlLies(a.xmlText);                                                  // wirft bei unzulässigen Zeichen
    else assert.ok(a.fehler.length >= 1, name);
  }
});

test("Formatwahl: Im Hybridformular führen fehlende XRechnungsangaben zum angekündigten EN-16931-PDF", async () => {
  const basis = eingabe({format: "hybrid", absender: {kontakt: "Buchhaltung"}, empfaenger: {referenz: "KUNDE-314"}});
  for (const [seite, feld, de, en] of [
    ["absender", "kontakt", "Kontaktperson", "contact person"],
    ["absender", "telefon", "Telefonnummer", "phone number"],
    ["absender", "email", "E-Mail-Adresse des Absenders", "sender email"],
    ["empfaenger", "email", "E-Mail-Adresse des Empfängers", "recipient email"],
    ["empfaenger", "referenz", "Käuferreferenz", "buyer reference"],
  ]) {
    for (const sprache of ["de", "en"]) {
      const e = {...basis, sprache, [seite]: {...basis[seite], [feld]: ""}};
      const v = E.vorschau(e), a = await E.erzeuge(e, mittel, JETZT);
      assert.equal(a.ok, true, a.fehlerText?.join("\n"));
      assert.deepEqual(v.fehler, []);
      assert.equal(v.profil, "en16931");
      assert.equal(a.profil, v.profil);
      assert.match(v.profilHinweis, /EN 16931/);
      assert.ok(v.profilHinweis.includes(sprache === "de" ? de : en));
      assert.ok(a.hinweisText.includes(v.profilHinweis));
      assert.equal(profilKennung(xmlLies(a.xmlText)), URN_EN);
      const pdf = Buffer.from(a.pdf).toString("latin1");
      assert.match(pdf, /<fx:ConformanceLevel>EN 16931<\/fx:ConformanceLevel>/);
      assert.match(pdf, /<fx:DocumentFileName>factur-x.xml<\/fx:DocumentFileName>/);
      assert.match(a.namen.xml, /factur-x/);
    }
  }
  const komplett = E.vorschau(basis);
  assert.equal(komplett.profil, "xrechnung");
  assert.equal(komplett.profilHinweis, "");
  const ungueltig = E.vorschau({...basis, empfaenger: {...basis.empfaenger, email: "keineAdresse"}});
  assert.ok(ungueltig.fehler.length > 0);
});

test("Formatwahl: Reine XRechnung meldet fehlende Zusatzangaben ohne Profilwechsel", async () => {
  const e = eingabe({format: "xml", empfaenger: {email: "", referenz: ""}});
  assert.equal(E.vorschau(e).profil, "xrechnung");
  assert.match(E.vorschau(e).profilHinweis, /Käuferreferenz/);
  const a = await E.erzeuge(e, mittel, JETZT);
  assert.equal(a.ok, false);
  for (const feld of ["Käuferreferenz", "Kontaktperson", "E-Mail-Adresse des Empfängers"])
    assert.ok(a.fehler.some(f => f.includes(feld)));
});

test("Formatwahl: Vollständige Angaben liefern die gewählte Nutzdatei und das passende Profil", async () => {
  const beispiel = eingabe({absender: {kontakt: "Buchhaltung"}, empfaenger: {referenz: "KUNDE-314"}});
  for (const format of ["hybrid", "xml", "zugferd"]) {
    const a = await E.erzeuge({...beispiel, format}, mittel, JETZT);
    assert.equal(a.ok, true, a.fehler?.join("\n"));
    assert.equal(a.nurXML, format === "xml");
    assert.equal(a.pdf instanceof Uint8Array, format !== "xml");
    assert.equal(profilKennung(xmlLies(a.xmlText)), format === "zugferd" ? URN_EN : URN_XR);
    assert.equal(kind(vertrag(xmlLies(a.xmlText)), "ram:BuyerReference").text, "KUNDE-314");
  }
  const einfach = await E.erzeuge(eingabe({format: "zugferd", absender: {telefon: "", email: ""}, empfaenger: {email: "", referenz: ""}}), mittel, JETZT);
  assert.equal(einfach.ok, true);
  assert.equal(einfach.profil, "en16931");
});

test("Bestellnummer und Käuferreferenz bleiben unabhängig, das Käufertelefon ist optional", async () => {
  const fall = eingabe({format: "hybrid", absender: {kontakt: "Buchhaltung"}, empfaenger: {referenz: "REF-007", telefon: "+49 30 100000"}, bestellnummer: "PO-002 & A"});
  const a = await E.erzeuge(fall, mittel, JETZT);
  assert.equal(a.ok, true);
  const agr = vertrag(xmlLies(a.xmlText));
  assert.equal(kind(agr, "ram:BuyerReference").text, "REF-007");
  assert.equal(kind(agr, "ram:BuyerOrderReferencedDocument", "ram:IssuerAssignedID").text, "PO-002 & A");
  const tel = kind(agr, "ram:BuyerTradeParty", "ram:DefinedTradeContact", "ram:TelephoneUniversalCommunication", "ram:CompleteNumber");
  assert.equal(tel.text, "+49 30 100000");

  const einfach = await E.erzeuge({...fall, bestellnummer: "", format: "zugferd"}, mittel, JETZT);
  assert.equal(einfach.ok, true);
  const agr2 = vertrag(xmlLies(einfach.xmlText));
  assert.equal(kinder(agr2, "ram:BuyerOrderReferencedDocument").length, 0);
  assert.equal(kinder(kind(agr2, "ram:BuyerTradeParty"), "ram:DefinedTradeContact").length, 0);
});

test("Separater XML-Export behält dasselbe Profil und dieselben Bytes wie die PDF-Rechnung", async () => {
  for (const [sprache, format, profil] of [["de", "zugferd", "en16931"], ["en", "hybrid", "xrechnung"]]) {
    const e = eingabe({sprache, format, absender: {kontakt: "Buchhaltung"}, empfaenger: {referenz: "REF-007"}});
    const komplett = await E.erzeuge(e, mittel, JETZT);
    const einzeln = await E.erzeuge(e, null, JETZT, true);
    assert.ok(komplett.ok && einzeln.ok);
    assert.equal(einzeln.profil, profil);
    assert.deepEqual(einzeln.xml, komplett.xml);
    assert.equal(einzeln.pdf, undefined);
    const {r} = E.aufbereiten(e, JETZT);
    for (const alsXML of [false, true]) {
      const mail = E.begleitmail(r, alsXML);
      assert.equal(mail.an, format === "zugferd" ? "" : e.empfaenger.email);
      assert.equal(mail.anhang, komplett.namen[alsXML ? "xml" : "pdf"]);
      assert.ok(mail.betreff.includes(e.nummer));
      assert.ok(mail.text.includes(sprache === "en" ? "2 December 2026" : "2. Dezember 2026"));
      assert.ok(mail.text.includes(profil === "xrechnung" ? "XRechnung" : "EN 16931"));
      assert.ok(mail.text.endsWith(e.absender.name));
    }
  }
});

test("Lieferantennummer und Leitweg-Adresse (0204): BT-29, BT-10 und BT-49", async () => {
  const basis = eingabe({format: "xml", absender: {kontakt: "Buchhaltung"}, empfaenger: {
    lieferantennummer: "LF-734", referenz: "991-33333TEST-33", endpunktschema: "0204", email: ""}});
  for (const email of ["", "invoice@example.org"]) {
    const e = {...basis, empfaenger: {...basis.empfaenger, email}};
    const a = await E.erzeuge(e, null, JETZT, true);
    assert.ok(a.ok, a.fehlerText?.join("\n"));
    assert.equal(a.profil, "xrechnung");
    const agr = vertrag(xmlLies(a.xmlText));
    assert.equal(kind(agr, "ram:SellerTradeParty", "ram:ID").text, "LF-734");
    assert.equal(kind(agr, "ram:BuyerReference").text, e.empfaenger.referenz);
    const k = kind(agr, "ram:BuyerTradeParty");
    const adr = kind(k, "ram:URIUniversalCommunication", "ram:URIID");
    assert.equal(adr.text, e.empfaenger.referenz);
    assert.equal(adr.attr.schemeID, "0204");
    if (email) assert.equal(kind(k, "ram:DefinedTradeContact", "ram:EmailURIUniversalCommunication", "ram:URIID").text, email);
    else assert.equal(alle(k, "ram:EmailURIUniversalCommunication").length, 0);
  }
  const falsch = {...basis, empfaenger: {...basis.empfaenger, referenz: "PO-123"}};
  assert.equal((await E.erzeuge(falsch, null, JETZT, true)).ok, false);
  const ohneFreigabe = {...basis, empfaenger: {...basis.empfaenger, endpunktschema: "EM"}};
  assert.equal((await E.erzeuge(ohneFreigabe, null, JETZT, true)).ok, false);
  const mitUstid = {...basis, absender: {...basis.absender, ustid: "DE123456789"}};
  const xml = await E.erzeuge(mitUstid, null, JETZT, true);
  assert.equal(kind(vertrag(xmlLies(xml.xmlText)), "ram:SellerTradeParty", "ram:ID").text, "LF-734");
});

test("Nullsteuersatz und Steuerbefreiung sind eigene Kategorien der Positionen und der Abrechnung", async () => {
  for (const kategorie of ["E", "Z"]) {
    const steuergrund = "Befreiung nach dem für diese Leistung geltenden Tatbestand.";
    const fall = eingabe({absender: {ustsatz: kategorie}, steuergrund});
    const aus = await E.erzeuge(fall, mittel, JETZT);
    assert.ok(aus.ok, aus.fehlerText?.join("\n"));
    const x = xmlLies(aus.xmlText);
    const kopf = kind(abrechnung(x), "ram:ApplicableTradeTax");
    assert.equal(kind(kopf, "ram:CategoryCode").text, kategorie);
    assert.equal(Number(kind(kopf, "ram:RateApplicablePercent").text), 0);
    assert.equal(kind(kopf, "ram:CalculatedAmount").text, "0.00");
    assert.deepEqual(kinder(kopf, "ram:ExemptionReason").map(k => k.text), kategorie === "E" ? [steuergrund] : []);
    for (const pos of zeilen(x)) {
      const steuer = kind(pos, "ram:SpecifiedLineTradeSettlement", "ram:ApplicableTradeTax");
      assert.equal(kind(steuer, "ram:CategoryCode").text, kategorie);
      assert.equal(Number(kind(steuer, "ram:RateApplicablePercent").text), 0);
    }
    const {r} = E.aufbereiten(fall, JETZT);
    assert.equal(r.steuer, 0n);
    assert.equal(r.brutto, r.netto);
    assert.equal(E.textbausteine(r).steuerhinweis.includes(steuergrund), kategorie === "E");
  }
  const ohneGrund = eingabe({absender:{ustsatz:"E"}});
  assert.equal((await E.erzeuge(ohneGrund, null, JETZT, true)).ok, false);
  assert.equal((await E.erzeuge(eingabe({absender:{ustsatz:"0"}}), null, JETZT, true)).ok, false);
});

test("Vollstorno prüft in der Quelle eindeutige Felder, Kalenderdaten, Währungen und XRechnungsangaben", async () => {
  const {readFileSync} = require("node:fs");
  const html = readFileSync(require("./kern.js").SEITE, "utf8");
  const start = html.indexOf("function checkCreditFields("), end = html.indexOf("const stornoWerkzeug =", start);
  assert.ok(start >= 0 && end > start);
  const pruefe = new Function(html.slice(start, end)+"\nreturn checkCreditFields;")();
  // Den XML-Leser dieses Tests als kleinen DOM-Adapter für die Quellprüfung verwenden.
  function element(k) {
    const [kuerzel, localName] = k.tag.split(":"), children = k.kinder.map(element);
    return {
      localName, namespaceURI:k.ns[kuerzel], children, childElementCount:children.length, textContent:k.text,
      getAttribute:name=>k.attr[name] ?? null, hasAttribute:name=>Object.hasOwn(k.attr,name),
      getElementsByTagNameNS(ns, name) {
        return children.flatMap(c => [
          ...(c.namespaceURI === ns && (name === "*" || name === c.localName) ? [c] : []),
          ...c.getElementsByTagNameNS(ns, name)
        ]);
      }
    };
  }
  for (const profil of ["xrechnung", "en16931"]) {
    const {a} = await rechnung(profil);
    const kontrolle = xml => {
      const x = xmlLies(xml);
      pruefe(element(x), x.ns, profil==="xrechnung", ()=>{ throw new Error("Quelle ungeeignet"); });
    };
    kontrolle(a.xmlText);
    const fehler = [
      a.xmlText.replace(/<ram:LineTotalAmount>[^<]+<\/ram:LineTotalAmount>/,"$&$&"),
      a.xmlText.replace('currencyID="EUR"', 'currencyID="USD"'),
      a.xmlText.replace(/format="102">\d{8}/,'format="102">20260230')
    ];
    if (profil === "xrechnung") fehler.push(a.xmlText.replace(/<ram:BuyerReference>[^<]+<\/ram:BuyerReference>/,""));
    for (const xml of fehler) {
      assert.notEqual(xml, a.xmlText);
      assert.throws(()=>kontrolle(xml), /Quelle ungeeignet/);
    }
  }
});
