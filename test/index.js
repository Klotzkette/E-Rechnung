// Einstieg für „node --test test/“.
//
// Warum es diese Datei gibt: Node ab Version 21 liest die Angabe hinter --test als Dateimuster und versucht,
// den Ordner „test/“ selbst als Modul zu starten – ohne diese Datei endet das mit „Cannot find module“.
// Mit ihr lädt Node hier alle *.test.js. Node 20 sammelt die Dateien des Ordners selbst ein und startet diese
// Datei dabei direkt; dann tut sie nichts, damit kein Test doppelt läuft. Dasselbe gilt für „node --test“
// ohne Angabe und für „node --test "test/*.test.js"“.
"use strict";
const fs = require("node:fs"), path = require("node:path");

let alsOrdner = false;
try { alsOrdner = require.main === module && fs.statSync(process.argv[1]).isDirectory(); } catch { /* kein Pfad: nichts laden */ }
if (alsOrdner) for (const datei of fs.readdirSync(__dirname).filter(d => d.endsWith(".test.js")).sort()) require(path.join(__dirname, datei));
