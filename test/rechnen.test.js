// Zahlen und Geld: Was der Kern aus den Eingaben liest und rechnet, bevor XML und PDF entstehen.
//
// Gesichert wird, was auf einer Rechnung nicht falsch sein darf: wie Beträge gelesen werden (deutsche und
// englische Schreibweise, Tausenderpunkt), kaufmännische Rundung, Summen und Umsatzsteuer, Datum und
// Fälligkeit sowie die Prüfungen von IBAN, BIC, Telefon, E-Mail, Steuernummer, PLZ, Land und Pflichtfeldern;
// dazu die Hinweise (Empfänger im Ausland, Leistung nach Rechnungsdatum, Leitweg-ID ohne XRECHNUNG).
//
// Fehlermeldungen werden nur daran geprüft, DASS sie kommen und welches Feld sie meinen (ein tragendes
// Wort) – nicht am Wortlaut; Hinweise nur daran, dass einer dazukommt. Alle Aufrufe bekommen ein festes
// „heute“; kein Test hängt am Tagesdatum.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const {lade, eingabe, JETZT} = require("./kern.js");
const {E, mittel} = lade();

const T = 10000n;                                                      // dez() rechnet in Zehntausendsteln
const auf = mehr => E.aufbereiten(eingabe(mehr), JETZT);
const fehler = mehr => auf(mehr).fehler;
const tag = d => d.toISOString().slice(0, 10);
// Genau eine Meldung, und sie nennt das gemeinte Feld
function meldet(mehr, wort, wozu = "") {
  const f = fehler(mehr);
  assert.equal(f.length, 1, `${wozu || JSON.stringify(mehr)}: eine Meldung erwartet, bekommen: ${JSON.stringify(f)}`);
  assert.match(f[0], wort, wozu);
}
const ohneFehler = (mehr, wozu = "") => assert.deepEqual(fehler(mehr), [], wozu || JSON.stringify(mehr));
// Cent-Beträge einer Rechnung: [netto, steuer, brutto]
const summen = mehr => { const {r, fehler: f} = auf(mehr); assert.deepEqual(f, []); return [r.netto, r.steuer, r.brutto]; };

// ---------------------------------------------------------------------------------------------- Zahlen lesen
test("Zahl: deutsche und englische Schreibweise werden gleich gelesen", () => {
  for (const [ein, aus] of [["1250,50", 12505000n], ["1.250,50", 12505000n], ["1,250.50", 12505000n], ["12.50", 125000n], ["12,5", 125000n],
    ["0.125", 1250n], ["1.5", 15000n], ["300", 3000000n], ["EUR 300", 3000000n], [" 7 € ", 70000n], ["-2,5", -25000n],
    ["1.250.000", 12500000000n], ["1.250.000,99", 12500009900n], [1250.5, 12505000n], [1.125, 11250n]])
    assert.equal(E.dez(ein, "Betrag"), aus, `dez(${JSON.stringify(ein)})`);
});

test("Zahl: „1.250“ ist 1250 – ein Punkt vor genau drei Ziffern ist ein Tausenderpunkt", () => {
  assert.equal(E.dez("1.250", "Betrag"), 1250n * T);
  assert.equal(E.dez("10.000", "Betrag"), 10000n * T);
  assert.equal(E.dez("2.500", "Stunden"), 2500n * T);
  // … und so kommt es auch in der Rechnung an
  assert.deepEqual(summen({positionen: [{text: "Honorar", betrag: "1.250"}]}), [125000n, 23750n, 148750n]);
});

test("Zahl: was keine Zahl ist, wird abgelehnt („1.12.2026“, ein bloßer Strich)", () => {
  for (const kaputt of ["1.12.2026", "-", ",", ".", "1.2.3"]) assert.throws(() => E.dez(kaputt, "Betrag"), Error, `dez(${JSON.stringify(kaputt)})`);
  meldet({positionen: [{text: "Honorar", betrag: "1.12.2026"}]}, /Position 1/);
  meldet({positionen: [{text: "Honorar", betrag: "-"}]}, /Position 1/);
});

test("Zahl: leere Eingabe, Buchstaben und Mischformen sind keine Zahl", () => {
  for (const kaputt of ["", "   ", "abc", "12e3", "1,2,3", "zwölf", "1 250 x"]) assert.throws(() => E.dez(kaputt, "Betrag"), Error, `dez(${JSON.stringify(kaputt)})`);
});

test("Zahl: Die Meldung nennt das Feld, das gemeint ist", () => {
  assert.throws(() => E.dez("abc", "Stundensatz"), /Stundensatz/);
  assert.throws(() => E.dez("", "Stundensatz"), /Stundensatz/);
});

// ---------------------------------------------------------------------------------------------- Rundung
test("Rundung: kaufmännisch – die Hälfte wird aufgerundet", () => {
  assert.equal(E.dez("0,00005", "x"), 1n, "fünfte Nachkommastelle rundet auf");
  assert.equal(E.dez("0,00004", "x"), 0n, "… und sonst ab");
  const netto = betrag => auf({positionen: [{text: "x", betrag}]}).r.netto;
  assert.equal(netto("10,005"), 1001n);
  assert.equal(netto("10,0049"), 1000n);
  assert.equal(netto("0,995"), 100n);
  // Steuer: 0,50 × 19 % = 0,095 → 0,10
  assert.deepEqual(summen({positionen: [{text: "x", betrag: "0,50"}]}), [50n, 10n, 60n]);
  // 0,10 × 7 % = 0,007 → 0,01; 0,07 × 7 % = 0,0049 → 0,00
  assert.deepEqual(summen({absender: {ustsatz: "7"}, positionen: [{text: "x", betrag: "0,10"}]}), [10n, 1n, 11n]);
  assert.deepEqual(summen({absender: {ustsatz: "7"}, positionen: [{text: "x", betrag: "0,07"}]}), [7n, 0n, 7n]);
});

test("Geld: Schreibweise mit Komma und Tausenderpunkten", () => {
  assert.equal(E.geld(0n), "0,00");
  assert.equal(E.geld(5n), "0,05");
  assert.equal(E.geld(100n), "1,00");
  assert.equal(E.geld(123456789n), "1.234.567,89");
  assert.equal(E.geld(-5n), "-0,05");
});

// ---------------------------------------------------------------------------------------------- Summen, Umsatzsteuer
test("Summen: 19 % auf Honorar nach Zeit und festen Betrag", () => {
  // 2,5 Std. × 120,00 = 300,00; + 38,40 = 338,40; 19 % = 64,296 → 64,30; zusammen 402,70
  const {r} = auf();
  assert.deepEqual(r.pos.map(p => p.netto), [30000n, 3840n]);
  assert.deepEqual([r.netto, r.steuer, r.brutto], [33840n, 6430n, 40270n]);
});

test("Summen: 7 %", () => {
  // 0,05 + 3,33 + 0,25 × 333,33 (= 83,3325 → 83,33) = 86,71; 7 % = 6,0697 → 6,07; zusammen 92,78
  assert.deepEqual(summen({absender: {ustsatz: "7"}, positionen: [{text: "Bücher", betrag: "0,05"}, {text: "Versand", betrag: "3,33"},
    {text: "Beratung", stunden: "0,25", satz: "333,33"}]}), [8671n, 607n, 9278n]);
});

test("Summen: ohne Angabe gilt der Regelsatz von 19 %, als Zahl oder Text angegeben ist der Satz derselbe", () => {
  const p = [{text: "x", betrag: "100"}];
  assert.deepEqual(summen({absender: {ustsatz: ""}, positionen: p}), [10000n, 1900n, 11900n]);
  assert.deepEqual(summen({absender: {ustsatz: 7}, positionen: p}), summen({absender: {ustsatz: "7"}, positionen: p}));
  assert.deepEqual(summen({absender: {ustsatz: "7,0"}, positionen: p}), [10000n, 700n, 10700n]);
});

test("Summen: viele Positionen – die Steuer wird auf die Summe gerechnet, nicht je Zeile gerundet", () => {
  // 250 × 0,03 = 7,50; 19 % = 1,425 → 1,43 (je Zeile gerundet wären es 250 × 0,01 = 2,50)
  const viele = Array.from({length: 250}, (_, i) => ({text: `Position ${i + 1}`, betrag: "0,03"}));
  assert.deepEqual(summen({positionen: viele}), [750n, 143n, 893n]);
  assert.deepEqual(summen({absender: {ustsatz: "7"}, positionen: viele}), [750n, 53n, 803n]);
  assert.equal(auf({positionen: viele}).r.pos.length, 250);
});

test("Summen: Stunden mal Satz mit Bruchteilen eines Cents", () => {
  const netto = (stunden, satz) => auf({positionen: [{text: "x", stunden, satz}]}).r.netto;
  assert.equal(netto("1,5", "33,33"), 5000n, "49,995 → 50,00 (gerundet, nicht abgeschnitten)");
  assert.equal(netto("0,25", "333,33"), 8333n, "83,3325 → 83,33");
  assert.equal(netto("3", "33,3333"), 10000n, "Satz mit vier Nachkommastellen");
  assert.equal(netto("0,01", "0,50"), 1n, "genau ein halber Cent wird ein Cent");
  assert.equal(netto("7,75", "95"), 73625n);
  assert.equal(netto(1.125, 80), 9000n, "echte Zahlen bleiben, wie sie sind (1.125 ist nicht 1125)");
});

test("Summen: Stunden mal Satz unter einem Cent wird gemeldet – keine Position über 0,00", () => {
  meldet({positionen: [{text: "x", stunden: "0,01", satz: "0,49"}]}, /Position 1/);
  // in einer gemischten Rechnung trifft die Meldung die richtige Position
  const f = fehler({positionen: [{text: "a", betrag: "100"}, {text: "b", stunden: "0,0001", satz: "49"}]});
  assert.equal(f.length, 1);
  assert.match(f[0], /Position 2/);
});

test("Summen: Betrag null oder negativ und fehlende Angaben in einer Position werden gemeldet", () => {
  meldet({positionen: [{text: "x", betrag: "0"}]}, /Position 1/);
  meldet({positionen: [{text: "x", betrag: "0,004"}]}, /Position 1/, "rundet auf 0,00");
  meldet({positionen: [{text: "x", betrag: "-5"}]}, /Position 1/);
  meldet({positionen: [{text: "x"}]}, /Position 1/, "Betrag fehlt");
  meldet({positionen: [{text: "a", betrag: "10"}, {text: "b", stunden: "2"}]}, /Position 2/, "Stundensatz fehlt");
  meldet({positionen: [{text: "x", stunden: "0", satz: "100"}]}, /Position 1/);
  meldet({positionen: []}, /Position/, "gar keine Position");
});

test("Summen: Steuersatz 0 oder unsinnig wird abgelehnt (nur Rechnungen mit Umsatzsteuer)", () => {
  for (const ustsatz of ["0", "-19", "101"]) meldet({absender: {ustsatz}}, /Umsatzsteuer/, `Satz ${ustsatz}`);
});

test("Summen: 300 zufällige Rechnungen stimmen mit der Nachrechnung in ganzen Cent überein", () => {
  let z = 20261202;                                                    // fester Startwert: jeder Lauf prüft dieselben Rechnungen
  const zufall = n => (z = (Math.imul(z, 1103515245) + 12345) >>> 0) % n;
  const komma = (hundertstel) => `${Math.floor(hundertstel / 100)},${String(hundertstel % 100).padStart(2, "0")}`;
  for (let i = 0; i < 300; i++) {
    const satz = zufall(2) ? 19n : 7n, erwartet = [];
    const positionen = Array.from({length: 1 + zufall(8)}, () => {
      if (zufall(2)) { const cent = 1 + zufall(5000000); erwartet.push(BigInt(cent)); return {text: "fest", betrag: komma(cent)}; }
      const std = 1 + zufall(4000), preis = 100 + zufall(40000);       // Hundertstelstunden, Cent je Stunde
      erwartet.push((BigInt(std) * BigInt(preis) + 50n) / 100n);
      return {text: "Zeit", stunden: komma(std), satz: komma(preis)};
    });
    const {r, fehler: f} = auf({absender: {ustsatz: String(satz)}, positionen});
    assert.deepEqual(f, [], JSON.stringify(positionen));
    const netto = erwartet.reduce((s, c) => s + c, 0n), steuer = (netto * satz + 50n) / 100n;
    assert.deepEqual(r.pos.map(p => p.netto), erwartet, JSON.stringify(positionen));
    assert.deepEqual([r.netto, r.steuer, r.brutto], [netto, steuer, netto + steuer], JSON.stringify(positionen));
  }
});

test("Summen: Vorschau und erzeugte Rechnung nennen dieselben Beträge", async () => {
  const v = E.vorschau(eingabe()), a = await E.erzeuge(eingabe(), mittel, JETZT);
  assert.equal(a.ok, true, JSON.stringify(a.fehler));
  assert.deepEqual([v.netto, v.steuer, v.brutto, v.satz], ["338,40", "64,30", "402,70", "19"]);
  for (const f of ["netto", "steuer", "brutto", "satz"]) assert.equal(a.summen[f], v[f], f);   // feldweise: weitere Angaben im Ergebnis stören nicht
  assert.deepEqual(v.posNetto, ["300,00", "38,40"]);
});

// ---------------------------------------------------------------------------------------------- Datum
test("Datum: ISO-Form und deutsche Form ergeben denselben Tag", () => {
  for (const datum of ["2026-12-02", "2.12.2026", "02.12.2026", " 2026-12-02 ", "2026-12-02T10:00:00"]) {
    const {r, fehler: f} = auf({datum});
    assert.deepEqual(f, [], datum);
    assert.equal(tag(r.datum), "2026-12-02", datum);
  }
  assert.equal(tag(auf({datum: "29.02.2028", leistung_von: "29.02.2028"}).r.datum), "2028-02-29", "Schalttag");
});

test("Datum: Tage, die es nicht gibt, und Text werden gemeldet", () => {
  for (const datum of ["31.02.2026", "2026-13-01", "29.02.2027", "32.01.2026", "morgen", "12/02/2026"]) meldet({datum}, /Rechnungsdatum/, datum);
  meldet({leistung_von: "31.11.2026"}, /Leistung/);
});

test("Datum: ein vertipptes Jahr (202, 2206, 1926) wird gemeldet", () => {
  for (const datum of ["0202-12-02", "2206-12-02", "1926-12-02", "1999-12-31", "2100-01-01"]) meldet({datum}, /Rechnungsdatum/, datum);
  meldet({leistung_von: "1926-12-02"}, /Leistung/);
  meldet({leistung_bis: "2206-12-31"}, /Leistung/);
  // die Grenzen selbst gelten noch
  ohneFehler({datum: "2000-01-01", leistung_von: "2000-01-01"});
  ohneFehler({datum: "2099-12-31", leistung_von: "2099-12-31"});
});

test("Datum: ein leeres Rechnungsdatum wird gemeldet, nicht still durch heute ersetzt", () => {
  for (const datum of ["", "   ", null, undefined]) meldet({datum}, /Rechnungsdatum/, JSON.stringify(datum));
});

test("Datum: Leistungsdatum ist Pflicht; ein Zeitraum wird in die richtige Reihenfolge gebracht", () => {
  meldet({leistung_von: "", leistung_bis: ""}, /Leistungsdatum/);
  let {r, fehler: f} = auf({leistung_von: "2026-11-30", leistung_bis: "2026-11-01"});
  assert.deepEqual(f, []);
  assert.deepEqual([tag(r.von), tag(r.bis)], ["2026-11-01", "2026-11-30"]);
  ({r, fehler: f} = auf({leistung_von: "", leistung_bis: "2026-11-15"}));
  assert.deepEqual(f, []);
  assert.deepEqual([tag(r.von), tag(r.bis)], ["2026-11-15", "2026-11-15"], "nur ein Datum: Leistungstag");
});

// ---------------------------------------------------------------------------------------------- Zahlungsziel, Fälligkeit
test("Fälligkeit: Rechnungsdatum plus Zahlungsziel, auch über Jahreswechsel und Schalttag", () => {
  const faellig = mehr => { const {r, fehler: f} = auf(mehr); assert.deepEqual(f, []); return [r.tage, tag(r.faellig)]; };
  assert.deepEqual(faellig({zahlungsziel_tage: "30"}), [30, "2027-01-01"]);
  assert.deepEqual(faellig({zahlungsziel_tage: "14"}), [14, "2026-12-16"]);
  assert.deepEqual(faellig({zahlungsziel_tage: "0"}), [0, "2026-12-02"], "sofort fällig");
  assert.deepEqual(faellig({zahlungsziel_tage: 7}), [7, "2026-12-09"], "als Zahl");
  assert.deepEqual(faellig({datum: "2028-02-01", leistung_von: "2028-02-01", zahlungsziel_tage: "28"}), [28, "2028-02-29"]);
  assert.deepEqual(faellig({datum: "2027-02-01", leistung_von: "2027-02-01", zahlungsziel_tage: "28"}), [28, "2027-03-01"]);
  assert.deepEqual(faellig({datum: "2026-03-28", leistung_von: "2026-03-28", zahlungsziel_tage: "2"}), [2, "2026-03-30"], "über die Zeitumstellung");
  assert.deepEqual(faellig({zahlungsziel_tage: "3650"}), [3650, "2036-11-29"], "größtes zulässiges Ziel");
});

test("Zahlungsziel: Das Feld im Brief geht vor „Meine Angaben“, ohne beides gelten 30 Tage", () => {
  const tage = mehr => { const {r, fehler: f} = auf(mehr); assert.deepEqual(f, []); return r.tage; };
  assert.equal(tage({zahlungsziel_tage: "7", absender: {zahlungsziel: "14"}}), 7);
  assert.equal(tage({zahlungsziel_tage: "", absender: {zahlungsziel: "14"}}), 14);
  assert.equal(tage({zahlungsziel_tage: "", absender: {zahlungsziel: ""}}), 30);
  assert.equal(tage({zahlungsziel_tage: null, absender: {zahlungsziel: undefined}}), 30);
  assert.equal(tage({zahlungsziel_tage: "", absender: {zahlungsziel: 0}}), 0, "0 Tage aus „Meine Angaben“ heißt sofort, nicht 30");
});

test("Zahlungsziel: Unbrauchbares im Brief-Feld wird gemeldet", () => {
  for (const zahlungsziel_tage of ["-3", "4000", "abc", "3651"]) meldet({zahlungsziel_tage}, /Zahlungsziel/, zahlungsziel_tage);
});

test("Zahlungsziel: Unbrauchbares aus „Meine Angaben“ wird gemeldet statt als kaputte Fälligkeit übernommen", () => {
  for (const zahlungsziel of ["99999999", "3000000", "-3", "abc", "1e9"]) {
    meldet({zahlungsziel_tage: "", absender: {zahlungsziel}}, /Zahlungsziel/, zahlungsziel);
    // auch dann bleibt die Fälligkeit ein echtes Datum
    assert.ok(!Number.isNaN(auf({zahlungsziel_tage: "", absender: {zahlungsziel}}).r.faellig.getTime()), zahlungsziel);
  }
});

test("Fälligkeit: Die Vorschau nennt Zahlungsziel und Fälligkeitstag", () => {
  const v = E.vorschau(eingabe({zahlungsziel_tage: "14"}));
  assert.equal(v.tage, 14);
  assert.match(String(v.faellig), /(?<!\d)16\.\s*(?:Dezember|12\.)\s*2026/, "16.12.2026, in Worten oder Ziffern");
});

// ---------------------------------------------------------------------------------------------- IBAN
test("IBAN: Prüfziffer und Länge", () => {
  for (const gut of ["DE89 3704 0044 0532 0130 00", "DE89370400440532013000", "de89 3704 0044 0532 0130 00", "AT61 1904 3002 3457 3201",
    "GB82 WEST 1234 5698 7654 32", "CH93 0076 2011 6238 5295 7"]) assert.equal(E.ibanGueltig(gut), true, gut);
  for (const schlecht of ["DE89 3704 0044 0532 0130 01", "DE89 3704 0044 0532 0130", "DE89 3704 0044 0532 0130 000", "DE00 0000 0000 0000 0000 00",
    "XX00", "", "Sparkasse", "DE89 3704 0044 0532 013O 00"]) assert.equal(E.ibanGueltig(schlecht), false, schlecht);
  // eine Stelle zu wenig, die Prüfziffer dazu aber passend gerechnet: nur die Länge verrät den Fehler (deutsche IBAN: 22 Stellen)
  assert.equal(E.ibanGueltig("DE51 3704 0044 0532 0130 0"), false, "deutsche IBAN mit 21 Stellen");
  meldet({absender: {iban: "DE89 3704 0044 0532 0130 01"}}, /IBAN/);
  meldet({absender: {iban: ""}}, /IBAN/);
});

test("IBAN: wird in Viererblöcken geschrieben", () => {
  assert.equal(E.ibanSchoen("de89370400440532013000"), "DE89 3704 0044 0532 0130 00");
  assert.equal(E.ibanSchoen("DE89 3704 0044 0532 0130 00"), "DE89 3704 0044 0532 0130 00");
});

test("IBAN: Kopierreste stören nicht („IBAN: DE89 …“, unsichtbare Zeichen)", () => {
  assert.equal(E.ibanGueltig("IBAN: DE89 3704 0044 0532 0130 00"), true);
  assert.equal(E.ibanGueltig("\u202aDE89 3704 0044 0532 0130 00\u202c"), true, "Richtungszeichen aus dem Online-Banking");
  ohneFehler({absender: {iban: "IBAN: DE89\u00a03704\u00a00044\u00a00532\u00a00130\u00a000"}});
  assert.equal(E.ibanSchoen("IBAN: DE89 3704 0044 0532 0130 00"), "DE89 3704 0044 0532 0130 00");
});

test("BIC: 8 oder 11 Zeichen; Kleinschreibung und Leerzeichen stören nicht, anderes wird gemeldet", () => {
  for (const bic of ["COBADEFFXXX", "COBADEFF", "cobadeffxxx", "COBA DE FF", ""]) ohneFehler({absender: {bic}}, bic);
  for (const bic of ["COBA", "COBADEFF1", "COBADEFFXXXX", "1234567890X", "Sparkasse"]) meldet({absender: {bic}}, /BIC/, bic);
});

// ---------------------------------------------------------------------------------------------- Telefon
test("Telefon: übliche Schreibweisen werden angenommen, ein Platzhalter ohne Ziffern wird gemeldet", () => {
  for (const telefon of ["030 1234567", "+49 30 1234567", "030/12345-67", "(0 30) 12 34 56"]) ohneFehler({absender: {telefon}}, telefon);
  // sonst stünde „x“ als Telefonnummer des Ansprechpartners in einer XRECHNUNG
  for (const telefon of ["x", "--", "k. A.", "1"]) meldet({absender: {telefon}}, /Telefon/, telefon);
});

// ---------------------------------------------------------------------------------------------- E-Mail
test("E-Mail: gewöhnliche Adressen werden angenommen, offenkundig unvollständige gemeldet", () => {
  for (const email of ["name@beispiel.de", "vor.nach+rechnung@beispiel-gmbh.example", "müller@bücher.example", "a.b@c.d.example"]) {
    ohneFehler({empfaenger: {email}}, email);
    ohneFehler({absender: {email}}, email);
  }
  for (const email of ["a@b", "a b@c.de", "@b.de", "a@", "a@@b.de", "kein-at-zeichen.de"]) {
    meldet({empfaenger: {email}}, /E-Mail/, email);
    meldet({absender: {email}}, /E-Mail/, email);
  }
});

test("E-Mail: Kopierreste werden gemeldet (Punkt oder Komma am Ende, „mailto:“, spitze Klammern)", () => {
  for (const email of ["a@b.de.", "a@b.de,", "a@b..de", "mailto:a@b.de", "<a@b.de>", "Max <a@b.de>", "a@b.de;"]) {
    meldet({empfaenger: {email}}, /E-Mail/, email);
    meldet({absender: {email}}, /E-Mail/, email);
  }
});

// ---------------------------------------------------------------------------------------------- Steuernummer, USt-IdNr.
test("Steuernummer: übliche Schreibweisen werden angenommen", () => {
  for (const steuernummer of ["12/345/67890", "123/456/78901", "12 345 67890", "2134567890123", "St.-Nr. 12/345/67890", "DE123456789-00001"])
    ohneFehler({absender: {steuernummer}}, steuernummer);
});

test("Steuernummer: „x“, zu wenige oder zu viele Ziffern und eine USt-IdNr. im falschen Feld werden gemeldet", () => {
  for (const steuernummer of ["x", "#1", "123456789", "12345678901234", "DE123456789"]) meldet({absender: {steuernummer}}, /Steuernummer/, steuernummer);
});

test("Steuernummer oder USt-IdNr.: eine von beiden muss da sein", () => {
  meldet({absender: {steuernummer: "", ustid: ""}}, /Steuernummer|Umsatzsteuer-Identifikationsnummer|USt-?Id/i);
  ohneFehler({absender: {steuernummer: "", ustid: "DE123456789"}});
  ohneFehler({absender: {steuernummer: "12/345/67890", ustid: "DE123456789"}});
});

test("USt-IdNr.: Form wird geprüft, Leerzeichen und Kleinschreibung stören nicht", () => {
  for (const ustid of ["DE123456789", "de 123 456 789", "ATU12345678", "NL123456789B01", "EL123456789"]) ohneFehler({absender: {ustid}}, ustid);   // EL: Griechenland
  for (const ustid of ["DE12345", "DE1234567890", "123456789", "XX123456789"]) meldet({absender: {ustid}}, /Umsatzsteuer-Identifikationsnummer|USt-?Id/i, ustid);
});

// ---------------------------------------------------------------------------------------------- PLZ, Land
test("PLZ: Im Ausland ist jede Form recht, eine führende Null bleibt", () => {
  ohneFehler({empfaenger: {plz: "01067"}});
  ohneFehler({empfaenger: {land: "AT", plz: "1010"}});
  ohneFehler({empfaenger: {land: "GB", plz: "SW1A 1AA"}});
  ohneFehler({absender: {land: "CH", plz: "8000"}});
});

test("PLZ: In Deutschland fünf Ziffern – „1234“ fällt auf, beim Empfänger wie bei den eigenen Angaben", () => {
  for (const plz of ["1234", "123456", "D-12345", "abcde"]) {
    meldet({empfaenger: {plz}}, /PLZ/, plz);
    meldet({absender: {plz}}, /PLZ/, plz);
  }
  meldet({empfaenger: {land: "", plz: "1010"}}, /PLZ/, "ohne Land gilt Deutschland");
});

test("Land: Kürzel nach ISO 3166 oder ein Ländername aus der Liste; leer heißt Deutschland, Kleinschreibung stört nicht", () => {
  for (const land of ["DE", "de", "", "Deutschland", "AT", "ch", "GB", "US"]) ohneFehler({empfaenger: {land, plz: /^(de|deutschland)?$/i.test(land) ? "10115" : "1010"}}, land);
  for (const land of ["XX", "Deutsches Reich", "D", "UK", "A"]) {
    meldet({empfaenger: {land}}, /Land|Länder/, land);
    meldet({absender: {land}}, /Land|Länder/, land);
  }
  assert.equal(auf({empfaenger: {land: "at", plz: "1010"}}).r.E.land, "AT");
  // ausgeschriebene Ländernamen werden zum Kürzel
  assert.equal(auf({empfaenger: {land: "Deutschland"}}).r.E.land, "DE");
  assert.equal(auf({empfaenger: {land: "österreich", plz: "1010"}}).r.E.land, "AT");
  assert.equal(auf({absender: {land: "Schweiz", plz: "8001"}}).r.A.land, "CH");
});

// ---------------------------------------------------------------------------------------------- Pflichtfelder
test("Pflichtfelder: Die Beispieleingabe ist vollständig und fehlerfrei", () => {
  ohneFehler();
});

test("Pflichtfelder: Jede fehlende Pflichtangabe wird einzeln gemeldet und benannt", () => {
  const pflicht = [
    [{absender: {name: ""}}, /Name/], [{absender: {strasse: ""}}, /Straße/], [{absender: {plz: ""}}, /PLZ/], [{absender: {ort: ""}}, /Ort/],
    [{absender: {iban: ""}}, /IBAN/], [{empfaenger: {name: ""}}, /Name.*Empfänger|Empfänger.*Name/], [{empfaenger: {strasse: ""}}, /Straße/],
    [{empfaenger: {plz: ""}}, /PLZ/], [{empfaenger: {ort: ""}}, /Ort/], [{nummer: ""}, /Rechnungsnummer/], [{nummer: "   "}, /Rechnungsnummer/],
    [{leistung: ""}, /Leistung/], [{leistung_von: ""}, /Leistungsdatum/], [{positionen: []}, /Position/]];
  for (const [mehr, wort] of pflicht) meldet(mehr, wort);
});

test("Pflichtfelder: Eine leere Eingabe ergibt eine Fehlerliste, keine erfundenen Angaben und keine Rechnung", async () => {
  const a = await E.erzeuge({}, mittel, JETZT);
  assert.equal(a.ok, false);
  assert.equal(a.pdf, undefined);
  assert.equal(a.xml, undefined);
  for (const wort of [/Name/, /Straße/, /PLZ/, /Ort/, /IBAN/, /Steuernummer/, /Rechnungsnummer/, /Empfänger/, /Leistung/, /Position/])
    assert.ok(a.fehler.some(f => wort.test(f)), `Meldung zu ${wort} fehlt in ${JSON.stringify(a.fehler)}`);
});

test("Pflichtfelder: Mit einem einzigen Fehler entsteht keine Rechnung", async () => {
  const a = await E.erzeuge(eingabe({absender: {iban: "DE89 3704 0044 0532 0130 01"}}), mittel, JETZT);
  assert.equal(a.ok, false);
  assert.equal(a.fehler.length, 1);
  assert.equal(a.pdf, undefined);
});

// ---------------------------------------------------------------------------------------------- Hinweise
// Hinweise verhindern die Rechnung nicht, sie bitten um Prüfung. Gesichert wird nur, DASS in diesen Fällen einer
// dazukommt – am Vergleich mit derselben Rechnung ohne den Anlass, nicht am Wortlaut und nicht an einer festen Zahl.
const hinweise = mehr => { const {fehler: f, hinweise: h} = auf(mehr); assert.deepEqual(f, [], JSON.stringify(mehr)); return h.length; };

test("Hinweis: sitzt der Empfänger im Ausland, kommt ein Hinweis dazu (das Formular weist immer deutsche Umsatzsteuer aus)", () => {
  const inland = hinweise({});
  for (const [land, plz] of [["AT", "1010"], ["CH", "8000"], ["US", "10001"]]) assert.ok(hinweise({empfaenger: {land, plz}}) > inland, land);
  assert.equal(hinweise({empfaenger: {land: "de"}}), inland, "„de“ klein geschrieben ist kein Ausland");
  assert.equal(hinweise({empfaenger: {land: ""}}), inland, "ohne Angabe gilt Deutschland");
});

test("Hinweis: liegt das Leistungsdatum nach dem Rechnungsdatum, kommt ein Hinweis dazu (Vorausrechnung)", () => {
  const amTag = hinweise({leistung_von: "2026-12-02"});
  assert.ok(hinweise({leistung_von: "2026-12-03"}) > amTag, "Leistung am Tag nach der Rechnung");
  assert.ok(hinweise({leistung_von: "2027-01-01", leistung_bis: "2027-01-31"}) > amTag, "Zeitraum, der erst später beginnt");
  assert.equal(hinweise({leistung_von: "2026-11-01", leistung_bis: "2026-11-30"}), amTag, "abgeschlossener Zeitraum: kein Hinweis");
  assert.equal(hinweise({leistung_von: "2026-12-01", leistung_bis: "2026-12-31"}), amTag, "laufender Monat: kein Hinweis");
});

test("Hinweis: Leitweg-ID einer Behörde, aber für XRECHNUNG fehlen Angaben – ein Hinweis kommt dazu; gewöhnliche Bestellnummern lösen ihn nicht aus", () => {
  const unvollstaendig = referenz => hinweise({empfaenger: {referenz, email: ""}});
  const gewoehnlich = unvollstaendig("PO 4711");
  for (const leitweg of ["04011000-1234512345-06", "991-33333TEST-33"]) assert.ok(unvollstaendig(leitweg) > gewoehnlich, leitweg);
  // die Prüfziffer der Leitweg-ID hält Bestellnummern gleicher Form heraus
  for (const referenz of ["2026-001-12", "04011000-1234512345-07", "04011000-12345-06", ""]) assert.equal(unvollstaendig(referenz), gewoehnlich, JSON.stringify(referenz));
  // sind alle Angaben da, gibt es nichts zu ergänzen
  assert.equal(hinweise({empfaenger: {referenz: "04011000-1234512345-06"}}), hinweise({}));
});

// ---------------------------------------------------------------------------------------------- null-Eingaben
test("null: null oder nichts als Eingabe ergibt eine Fehlerliste statt eines Absturzes", async () => {
  for (const leer of [null, undefined]) {
    const f = E.aufbereiten(leer, JETZT).fehler;
    assert.ok(Array.isArray(f) && f.length > 5, "Fehlerliste erwartet");
    const a = await E.erzeuge(leer, mittel, JETZT);
    assert.equal(a.ok, false);
    assert.ok(a.fehler.length > 5);
  }
  assert.ok(E.vorschau(null).fehler.length > 5);
});

test("null: null als Position wird wie eine leere Position gemeldet", () => {
  meldet({positionen: [null]}, /Position 1/);
  const f = fehler({positionen: [{text: "a", betrag: "10"}, null, undefined]});
  assert.equal(f.length, 2);
  assert.match(f[0], /Position 2/);
  assert.match(f[1], /Position 3/);
});

test("null: null in Absender, Empfänger, Positionen und einzelnen Feldern wirft nicht", async () => {
  const faelle = [{...eingabe(), absender: null}, {...eingabe(), empfaenger: null}, {...eingabe(), positionen: null},
    {...eingabe(), positionen: "keine Liste"}, eingabe({nummer: null, leistung: null, datum: null, leistung_von: null, anrede: null}),
    eingabe({absender: {name: null, iban: null, ustsatz: null, email: null}, empfaenger: {name: null, land: null, plz: null}}),
    eingabe({positionen: [{text: null, betrag: null}, {text: null, stunden: null, satz: null}]})];
  for (const e of faelle) {
    const {fehler: f} = E.aufbereiten(e, JETZT);
    assert.ok(f.length >= 1, "Fehlerliste erwartet für " + JSON.stringify(e).slice(0, 80));
    assert.equal((await E.erzeuge(e, mittel, JETZT)).ok, false);
  }
});

test("Sprache bestimmt mehrdeutige Dezimal- und Tausenderzeichen; Wechsel erhält alle Ziffern", () => {
  for (const [sprache, roh, geld] of [["en", "1,250", "1,250.00"], ["en", "1.250", "1.25"], ["de", "1.250", "1.250,00"], ["de", "1,250", "1,25"]]) {
    const v = E.vorschau(eingabe({sprache, positionen: [{betrag: roh}]}));
    assert.deepEqual(v.fehler, []);
    assert.equal(v.netto, geld);
  }
  for (const sprache of ["de", "en"]) {
    const neu = sprache === "de" ? "en" : "de";
    for (const roh of ["1,250", "1.250", "0.125", " EUR -12,050 ", "12.12345", "1,234.50", "1.234,50", "1,000,000", "1.000.000"]) {
      const umgestellt = E.zahlWechseln(roh, sprache, neu);
      const wert = (v, s) => { try { return E.dez(v, "", "", s); } catch { return null; } };
      assert.equal(wert(roh, sprache), wert(umgestellt, neu), roh);
      assert.equal(E.zahlWechseln(umgestellt, neu, sprache), roh);
    }
    for (const roh of ["", "12,", "0.", "EUR ", "1.23."]) assert.equal(E.zahlWechseln(roh, sprache, neu), roh);
  }
});

test("Beträge: „300,-“ und „300 Euro“ werden als 300 gelesen", () => {
  const {E} = lade();
  for (const s of ["300,-", "300.-", "300,–", "300 Euro", "300 EUR", "300 €"]) assert.equal(E.dez(s, "Betrag"), 3000000n, s);
  assert.throws(() => E.dez("abc", "Betrag"));
});

test("Der deutsche Rechnungsbrief führt die Leistung in Einzahl und Mehrzahl neutral ein", () => {
  for (const form of ["ich", "wir"]) {
    const {r} = auf({absender: {form}, leistung: "die Beratung im November"});
    assert.equal(E.textbausteine(r).einleitung, "für die Beratung im November wird Folgendes berechnet:");
    assert.match(E.xmlBauen(r), /Für die Beratung im November wird Folgendes berechnet:/);
  }
});

test("Beträge: Falsche Gruppierung und Währung zwischen Ziffern verhindern die Ausgabe", () => {
  for (const sprache of ["de", "en"]) {
    for (const betrag of ["1,00.50", "1.00,50", "1.234.56,78", "1,23,456.78", "1,2.3", "1EUR2", "1 € 2", "1 2", "1\t234", "1\u202f23", "1 234.5 0", "1 234,567.89"]) {
      assert.throws(() => E.dez(betrag, "Betrag", "Amount", sprache), /Betrag/, betrag);
      assert.ok(fehler({sprache, positionen: [{betrag}]}).length > 0, betrag);
    }
  }
  meldet({positionen: [{stunden: "2", satz: "1 2"}]}, /Position 1/);
});

test("Beträge: Gruppierung, Eurozeichen und vier Nachkommastellen bleiben beim Sprachwechsel erhalten", () => {
  for (const sprache of ["de", "en"]) {
    const neu = sprache === "de" ? "en" : "de";
    for (const [text, wert] of [["1 234,50 €", 12345000n], ["EUR 1\u202f234.50", 12345000n],
      ["-€ 1\u00a0234\u00a0567,8901", -12345678901n], ["1.234,– Euro", 12340000n], ["1,234.5678", 12345678n],
      [sprache === "de" ? "1.234 EUR" : "1,234 EUR", 12340000n]]) {
      const umgestellt = E.zahlWechseln(text, sprache, neu);
      assert.equal(E.dez(text, "", "", sprache), wert, text);
      assert.equal(E.dez(umgestellt, "", "", neu), wert, umgestellt);
      assert.equal(E.zahlWechseln(umgestellt, neu, sprache), text);
    }
    assert.deepEqual(summen({sprache, positionen: [{stunden: "2", satz: "1 234,5678 €"}]}), [246914n, 46914n, 293828n]);
  }
});

test("Festbeträge werden ohne Zwischenrundung centgenau in die Rechnung und die XML übernommen", () => {
  for (const sprache of ["de", "en"]) {
    for (const [zahl, netto] of [["10.00499", 1000n], ["1.23495", 123n], ["2.994999", 299n], ["2.99500", 300n], ["0.00500", 1n]]) {
      const betrag = sprache === "en" ? zahl : zahl.replace(".", ",");
      const {r, fehler} = auf({sprache, positionen: [{betrag}]});
      assert.deepEqual(fehler, [], betrag);
      assert.equal(r.netto, netto, betrag);
      assert.ok(E.xmlBauen(r).includes(`<ram:LineTotalAmount>${(Number(netto) / 100).toFixed(2)}</ram:LineTotalAmount>`));
    }
    meldet({sprache, positionen: [{betrag: "0.004999"}]}, /Position 1/);
  }
});

test("Zahlungsziel akzeptiert in beiden Sprachen nur ganze Tage ohne Trennzeichen oder Währung", () => {
  for (const sprache of ["de", "en"]) {
    for (const wert of ["1.000", "1,000", "0.49", "1,5", "€ 10", "20 EUR", "1e2"]) {
      meldet({sprache, zahlungsziel_tage: wert}, /Zahlungsziel/);
      meldet({sprache, zahlungsziel_tage: "", absender: {zahlungsziel: wert}}, /Zahlungsziel/);
    }
    assert.equal(auf({sprache, zahlungsziel_tage: " 007 "}).r.tage, 7);
  }
});

test("Die IBAN braucht auch bei Rest 1 gültige Prüfziffern und in Deutschland einen rein numerischen Kontoteil", () => {
  for (const iban of ["DE89A12345670000000000", "DE00370400440532013050"]) {
    assert.equal(E.ibanGueltig(iban), false);
    meldet({absender: {iban}}, /IBAN/);
  }
});

test("Schnelle Vorschau ordnet Stundensummen auch hinter einer unfertigen Position richtig zu", () => {
  const v = E.vorschau(eingabe({positionen:[
    {text:"Offen", betrag:""},
    {text:"Kurs", stunden:"1,5", satz:"120"},
    {text:"Unklar", stunden:"–", satz:"40"},
    {text:"Fahrt", stunden:"1", satz:"40"}
  ]}));
  assert.deepEqual(v.posNetto, ["180,00", "40,00"]);
  assert.deepEqual([...v.zeilenNetto], [undefined,"180,00",undefined,"40,00"]);
});
