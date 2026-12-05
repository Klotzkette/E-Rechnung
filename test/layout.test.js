"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {lade, eingabe, JETZT} = require("./kern");
const {E, mittel} = lade();
const feld = (szene, id) => szene.pages.flatMap(s => s.blocks).find(b => b.id === id);
const zeilen = (szene, id) => szene.pages.flatMap(s => s.lines.filter(z => z.block === id));

test("Einzelposition: vier verschiebbare Felder, ein Nettobetrag und identische Exportkoordinaten", async () => {
  for (const schrift of ["times", "arial"]) {
    const e = eingabe({schrift, positionen: [{text: "Analyse", betrag: "160"}]});
    const basis = E.briefLayout(e, mittel, JETZT), seite = basis.pages[0];
    assert.deepEqual(seite.blocks.map(b => b.id), ["leistung", "netto", "steuer", "brutto"]);
    assert.equal(zeilen(basis, "netto").flatMap(z => z.parts).filter(p => p.text === "160,00").length, 1);
    assert.ok(seite.lines.flatMap(z => z.parts).every(p => p.size === (schrift === "arial" ? 10 : 11)));
    assert.ok(E.layoutZiel(basis, "leistung", 11, -7));
    assert.ok(E.layoutZiel(basis, "steuer", 14, 0));
    const layoutPositionen = {leistung: {dx: 11, dy: -7}, steuer: {dx: 14, dy: 0}};
    const v = E.briefLayout({...e, layoutPositionen}, mittel, JETZT);
    for (const [id, {dx, dy}] of Object.entries(layoutPositionen)) {
      const vor = zeilen(basis, id)[0], nach = zeilen(v, id)[0];
      assert.equal(nach.baseline, vor.baseline + dy);
      assert.equal(nach.parts[0].x, vor.parts[0].x + dx);
    }
    const a = await E.erzeuge({...e, layoutPositionen}, mittel, JETZT);
    assert.ok(a.ok, a.fehler);
    assert.deepEqual(a.layout, v);
    const original = await E.erzeuge(e, mittel, JETZT);
    assert.equal(a.xmlText, original.xmlText);
    assert.deepEqual(a.xlsx, original.xlsx);
  }
});

test("Seitengrenzen, Anrede, Gruß und feste oder verschiebbare Inhalte sperren Ziele", () => {
  const e = eingabe(), szene = E.briefLayout(e, mittel, JETZT);
  const p = szene.pages[0], steuer = feld(szene, "steuer"), brutto = feld(szene, "brutto");
  const fest = p.fixed.find(f => f.y > brutto.y + brutto.height && f.x <= steuer.x && f.x + f.width > steuer.x);
  assert.ok(fest);
  for (const [dx, dy] of [[-1000, 0], [1000, 0], [0, p.body.y - steuer.y - 1],
    [0, p.body.y + p.body.height - steuer.y], [0, brutto.y - steuer.y], [0, fest.y - steuer.y],
    [NaN, 0], [0, Infinity], [null, 5]]) {
    assert.equal(E.layoutZiel(szene, "steuer", dx, dy), false);
    const v = E.briefLayout({...e, layoutPositionen: {steuer: {dx, dy}, leistung: {dx: 0, dy: -5}}}, mittel, JETZT);
    assert.equal(feld(v, "steuer").dx, 0);
    assert.equal(feld(v, "steuer").dy, 0);
    assert.equal(feld(v, "leistung").dy, -5);
  }
});

test("Zwei getauschte Felder behalten ihre Position auch nach dem erneuten Öffnen des Entwurfs", () => {
  const e = eingabe(), szene = E.briefLayout(e, mittel, JETZT);
  const dy = feld(szene, "brutto").y - feld(szene, "steuer").y;
  const danach = E.briefLayout({...e, layoutPositionen: {steuer: {dx: 0, dy}, brutto: {dx: 0, dy: -dy}}}, mittel, JETZT);
  assert.equal(feld(danach, "steuer").dy, dy);
  assert.equal(feld(danach, "brutto").dy, -dy);
  assert.equal(E.layoutZiel(danach, "steuer", 0, 0), false);
});

test("Längerer Leistungstext behält alle Seitenfragmente und setzt nur unpassende Wünsche zurück", () => {
  const e = eingabe(), erst = E.briefLayout(e, mittel, JETZT);
  assert.ok(E.layoutZiel(erst, "leistung", 11, -7));
  const neu = E.briefLayout({...e, leistung: "Analyse ".repeat(450),
    layoutPositionen: {leistung: {dx: 11, dy: -7}, brutto: {dx: 11, dy: 0}}}, mittel, JETZT);
  assert.ok(neu.passt);
  const fragmente = neu.pages.flatMap(s => s.blocks.filter(b => b.id === "leistung"));
  assert.equal(fragmente.length, 2);
  assert.ok(fragmente.every(b => b.dx === 0 && b.dy === 0));
  assert.equal(E.layoutZiel(neu, "leistung", 0, -7), false);
  assert.equal(feld(neu, "brutto").dx, 11);
});
