# E-Rechnung

Ein Formular für alle, die ihre Rechnungen selbst schreiben, etwa Freiberufler: Rechnungsbrief ausfüllen, speichern – heraus kommt eine E-Rechnung als PDF mit eingebetteter XML (ZUGFeRD nach EN 16931; sind die nötigen Angaben da, im Profil XRECHNUNG). Es gibt das Formular als einzelne Seite für den Browser und als kleine Windows-App, die dieselbe Seite zeigt und die Rechnungen in einem Ordner ablegt; dieselbe Seite lässt sich auch in Claude veröffentlichen.

Abgedeckt ist der Normalfall: eine Rechnung mit deutscher Umsatzsteuer zu einem einzigen Steuersatz (19 % oder 7 %), zahlbar ohne Abzug. Nicht dazu gehören steuerfreie Umsätze, Kleinunternehmer, Reverse Charge und andere Rechnungen ohne deutsche Umsatzsteuer (häufig bei Kunden im Ausland), mehrere Steuersätze in einer Rechnung, durchlaufende Posten (etwa verauslagte Gerichtskosten), Voraus-, Anzahlungs- und Schlussrechnungen, Skonto, Gutschriften und Korrekturen.

## Benutzen

### Im Browser

Die Seite ist eine einzige Datei, [`docs/index.html`](docs/index.html), ohne Server und ohne fremde Bibliotheken: herunterladen und doppelklicken. Am einfachsten auf der GitHub-Seite des Projekts über „Code“ → „Download ZIP“ alles laden, entpacken und im Ordner `docs` die Datei `index.html` öffnen. Eine feste Adresse im Netz hat die Seite erst, wenn GitHub Pages für dieses Repository eingeschaltet ist (siehe [Einmalig einrichten](#einmalig-einrichten)).

1. „Meine Angaben“ aufklappen und einmal eintragen: Anschrift, Steuerangaben, Bankverbindung.
2. Den Brief ausfüllen: Empfänger, Rechnungsnummer, Leistung und Betrag. „Beispiel einsetzen“ füllt das Formular zum Ausprobieren mit einer Musterrechnung.
3. „E-Rechnung als PDF speichern“ wählen. Die PDF ist die Rechnung, die XML steckt darin; einzeln gibt es die XML danach über „XML speichern“.
4. „Nächste Rechnung“ leert den Brief und schlägt die folgende Rechnungsnummer vor. Ist eine Nummer schon vergeben, fragt das Formular vor dem Speichern nach, statt stillschweigend eine zweite Rechnung unter derselben Nummer zu erzeugen.

Welches Profil die XML bekommt, zeigt die Seite oben an: XRECHNUNG, wenn unter „Meine Angaben“ Telefon und E-Mail und beim Empfänger dessen E-Mail-Adresse eingetragen sind, sonst EN 16931.

Der Druck der Seite über den Browser ergibt keine E-Rechnung; bei Bedarf die gespeicherte PDF drucken.

### Windows-App

`E-Rechnung-Formular.exe` per Doppelklick starten: Das Formular öffnet sich im Standardbrowser und wird genauso ausgefüllt. Beim Speichern legt die App die PDF und die XML im Ordner „Rechnungen“ ab; „Ordner öffnen“ zeigt ihn. Die App beendet sich, wenn das Formular geschlossen wird.

Die fertige `E-Rechnung-Formular.exe` hängt samt Prüfsumme `SHA256SUMS.txt` an jeder Veröffentlichung auf der GitHub-Seite dieses Projekts („Releases“). Solange es dort noch keine Veröffentlichung gibt, lässt sich die App nur selbst bauen (siehe [Windows-App selbst bauen](#windows-app-selbst-bauen)).

Die App ist nicht signiert; Windows kann beim ersten Start warnen („Weitere Informationen“ → „Trotzdem ausführen“). Ob die heruntergeladene Datei die veröffentlichte ist, zeigt die Prüfsumme: `certutil -hashfile E-Rechnung-Formular.exe SHA256` muss die Zeichenfolge aus `SHA256SUMS.txt` ergeben.

### In Claude veröffentlichen

`docs/index.html` läuft auch als veröffentlichte Seite (Artefakt) in Claude. Beim Veröffentlichen muss die Fähigkeit `downloads` erklärt werden (`capabilities: {downloads: true}`). Fehlt sie, kann die Seite dort keine Datei übergeben und meldet „In dieser Ansicht lässt sich keine Datei speichern“. Die PDF wird dort in der Regel nach einer Rückfrage der Umgebung gespeichert. Die XML gibt es dort nur über „XML kopieren“; sie steckt ohnehin in der PDF. Die gemerkten Angaben liegen im Browser-Speicher der jeweiligen Artefakt-Adresse.

## Was wo gespeichert wird

Die Rechnung entsteht vollständig auf dem eigenen Gerät; es wird nichts hochgeladen. Die Windows-App braucht keine Internetverbindung und ist nur von diesem Rechner aus erreichbar.

Damit nicht jedes Mal alles neu einzutragen ist, merkt sich das Formular die eigenen Angaben, die vergebenen Rechnungsnummern (die letzten bis zu 500, jeweils mit Empfänger und Tag) und die letzten bis zu 40 Empfänger (mit Anschrift, E-Mail-Adresse und Referenz). Die Musterrechnung aus „Beispiel einsetzen“ wird nicht gemerkt.

- **Im Browser** liegen sie im Speicher dieses einen Browsers (`localStorage`); ein anderer Browser oder Rechner kennt sie nicht. Der Browser kann sie verlieren: in privaten Fenstern, beim Löschen der Website-Daten und in manchen Browsern nach längerer Pause.
- **In der Windows-App** liegen sie in der Datei `%AppData%\E-Rechnung-Formular\daten.json`. Lässt sich diese Datei einmal nicht lesen, hebt die App sie als `daten.json.defekt` auf, statt sie zu überschreiben.

Unter „Meine Angaben“ sichert „Angaben sichern …“ alles Gemerkte als Datei; „Angaben laden …“ liest eine solche Datei – oder die `daten.json` der Windows-App – wieder ein, auch in einem anderen Browser oder auf einem anderen Rechner. Wer nur im Browser arbeitet, sollte gelegentlich sichern: Mit den gemerkten Rechnungsnummern geht sonst auch der Schutz vor doppelt vergebenen Nummern verloren. „Gemerktes löschen“ am Fuß der Seite entfernt nach einer Rückfrage alles Gemerkte.

Ist das Formular in mehreren Fenstern desselben Browsers geöffnet, gleichen sich die Fenster ab: Eine in einem Fenster vergebene Rechnungsnummer kennt auch das andere. Die Windows-App läuft weiter, solange noch ein Fenster offen ist.

Die Rechnungen selbst legt nur die Windows-App ab: im Ordner „Rechnungen“ neben der App, ersatzweise im Benutzerordner, zuletzt im temporären Ordner. Wo sie liegen, steht nach dem Speichern im Formular. Im Browser landet die PDF dort, wo der Browser heruntergeladene Dateien ablegt.

## Rechnung prüfen

Das Formular prüft die Eingaben und rechnet selbst; eine Gewähr für die Richtigkeit der Rechnung gibt es nicht. Deshalb:

- Die gespeicherte PDF vor dem Versand öffnen und lesen: Stimmen Empfänger, Leistung, Beträge und Bankverbindung? Hinweise, die das Formular nach dem Speichern zeigt, ernst nehmen.
- Vor dem ersten Versand eine Rechnung mit einem unabhängigen Prüfprogramm prüfen lassen, zum Beispiel mit dem KoSIT-Validator (XRechnung), mit Mustangproject (ZUGFeRD) oder mit veraPDF (PDF/A-3) – oder jemanden darum bitten, der damit umgehen kann, etwa die Steuerberatung.

## Windows-App selbst bauen

Nötig ist nur Go ab Version 1.22; die App benutzt allein die Standardbibliothek. Der Quellcode liegt unter [`src/`](src/), `docs/index.html` wird beim Bauen unmittelbar in die App eingebettet. Alle Befehle gehören in den Hauptordner des Repositorys.

Unter Windows:

```
go build -buildvcs=false -trimpath -ldflags "-s -w -H windowsgui" -o E-Rechnung-Formular.exe ./src
```

Unter Linux oder macOS (baut dieselbe Windows-App):

```
GOOS=windows GOARCH=amd64 go build -buildvcs=false -trimpath -ldflags "-s -w -H windowsgui" -o E-Rechnung-Formular.exe ./src
```

Die Angaben `GOOS` und `GOARCH` gehören nur vor diesen einen Befehl, nicht per `export` – sonst laufen die Tests nicht.

Zum Ausprobieren ohne Windows startet `go run ./src -out ~/Rechnungen` die App unmittelbar. Der Schalter `-out ORDNER` bestimmt, wohin die Rechnungen kommen, der Schalter `-daten DATEI`, in welcher Datei die gemerkten Angaben liegen. Ohne `-out` kann `go run` die Rechnungen in einem Zwischenordner von Go ablegen.

Prüfen:

```
node --test "test/*.test.js"
go vet ./...
go test ./...
```

Die erste Zeile prüft die Seite selbst – Rechnen, XML, PDF-Aufbau, Dateinamen – und braucht nur Node ab Version 22, keine weiteren Pakete; die beiden anderen prüfen die Windows-App. Dasselbe läuft bei jeder Änderung im Arbeitsablauf [`.github/workflows/pruefen.yml`](.github/workflows/pruefen.yml), der auch die App baut. Gleicher Stand, gleiche Go-Version (dort als `GO_VERSION` festgelegt) und gleicher Baubefehl ergeben dieselbe Datei; so lässt sich die Prüfsumme einer veröffentlichten App nachbauen.

## Einmalig einrichten

Das kann nur der Eigentümer des Repositorys auf GitHub:

1. **Seite im Netz:** Settings → Pages → „Deploy from a branch“ → Branch `main`, Ordner `/docs`. Danach ist die Seite unter der Adresse erreichbar, die GitHub dort anzeigt.
2. **Fertige Windows-App:** die erste Veröffentlichung auslösen (siehe [Veröffentlichen](#veröffentlichen)).
3. **Beschreibung:** auf der Startseite des Repositorys unter „About“ eine Beschreibung und die Adresse der Seite eintragen.

## Veröffentlichen

1. Die Versionsangabe `VERSION` in `docs/index.html` nachsehen; ist diese Version schon veröffentlicht, die Angabe erhöhen und die Änderung hochladen.
2. Einen Tag mit derselben Version setzen und hochladen, bei Version 1.1 also `git tag v1.1` und `git push origin v1.1`.

Der Arbeitsablauf prüft dann, ob Tag und Version zusammenpassen, baut die App und legt eine Veröffentlichung mit `E-Rechnung-Formular.exe` und der Prüfsumme `SHA256SUMS.txt` an.

## Lizenz

Der Quelltext dieses Projekts steht wahlweise unter der MIT-Lizenz ([LICENSE-MIT](LICENSE-MIT)) oder der Apache License 2.0 ([LICENSE-APACHE](LICENSE-APACHE)).

SPDX-License-Identifier: `MIT OR Apache-2.0`

### Fremdbestandteile

In `docs/index.html` (und damit in der Windows-App) ist die Schrift „Rechnung Serif“ (Regular, Bold) eingebettet, eine umbenannte Teilmenge von Liberation Serif 2.1.5 (Digitized data copyright (c) 2010 Google Corporation; Copyright (c) 2012 Red Hat, Inc.). Sie steht ausschließlich unter der SIL Open Font License 1.1, nicht unter MIT oder Apache; der Wortlaut steht auf der Seite unter „Schrift und Lizenz“.

Das eingebettete sRGB-Farbprofil („sRGB built-in“, nach seinen Kopfdaten mit Little CMS erzeugt) trägt den Vermerk „No copyright, use freely“.
