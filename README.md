# E-Rechnung

Ein E-Rechnungsformular für Windows und den Browser. Deutsch und Englisch lassen sich oben jederzeit wechseln. Eingetragene Namen, Adressen und Leistungstexte bleiben beim Wechsel erhalten.

Abgedeckt ist der Normalfall: eine Rechnung mit deutscher Umsatzsteuer zu einem einzigen Steuersatz (19 % oder 7 %), zahlbar ohne Abzug. Nicht dazu gehören steuerfreie Umsätze, Kleinunternehmer, Reverse Charge und andere Rechnungen ohne deutsche Umsatzsteuer (häufig bei Kunden im Ausland), mehrere Steuersätze in einer Rechnung, durchlaufende Posten (etwa verauslagte Gerichtskosten), Voraus-, Anzahlungs- und Schlussrechnungen, Skonto, Gutschriften und Korrekturen.

## Benutzen

### Im Browser

**Vom Desktop starten**

1. Mit der rechten Maustaste auf [Formular als HTML-Datei](https://klotzkette.github.io/E-Rechnung/index.html) klicken und „Link speichern unter …“ wählen.
2. Als Speicherort **Desktop** wählen, den Dateinamen `index.html` beibehalten und auf „Speichern“ klicken.
3. Auf dem Desktop die Datei `index.html` doppelt anklicken. Das Formular öffnet sich im Standardbrowser und funktioniert auch ohne Internetverbindung.

[Formular online öffnen](https://klotzkette.github.io/E-Rechnung/)

1. Oben das Rechnungsformat wählen. In der Voreinstellung entsteht ein **ZUGFeRD-PDF mit eingebetteter XRechnung**, wenn alle XRechnungsangaben vorliegen. Fehlen Zusatzangaben, wechselt das Formular automatisch zum ZUGFeRD-Profil **EN 16931**. Das aktive Profil steht bereits vor dem Speichern im Formular. **Nur ZUGFeRD** verwendet immer EN 16931. **Nur XRechnung** verlangt die vollständigen Angaben und liefert eine eigenständige XML-Datei.
2. Unter „Meine Angaben“ Absender, Steuer- und Bankdaten eintragen. Wer diese Angaben für weitere Rechnungen übernehmen möchte, kann das Speichern dort aktivieren.
3. Den Rechnungsbrief ausfüllen. Verlangt der Empfänger eine XRechnung, Kontaktperson oder Abteilung, Telefon, die E-Mail-Adressen beider Seiten und die vom Käufer vorgegebene Referenz ergänzen. Bei öffentlichen Auftraggebern kann das die Leitweg-ID sein.
4. Die Rechnung speichern. Für einen Ausdruck „PDF zum Drucken öffnen“ wählen oder die gespeicherte PDF öffnen. Der Rechnungsbrief darf bis zu drei A4-Seiten umfassen. Die Schrift bleibt bei 11 Punkt und ist Times-kompatibel. Mehrseitige Briefe tragen Seitenzahlen. Eine Eingabe, die eine vierte Seite erfordern würde, meldet das Formular bereits beim Ausfüllen.
5. „Nächste Rechnung“ öffnet einen leeren Brief mit einem Vorschlag für die nächste Rechnungsnummer.

### Windows-App

`E-Rechnung-Formular.exe` per Doppelklick starten. Das Formular öffnet sich im Standardbrowser. Die App speichert im Ordner „Rechnungen“ auf dem Desktop oder im selbst gewählten Zielordner. Kann sie dort nicht schreiben, verwendet sie „Rechnungen“ im Benutzerordner. Ist auch dieser gesperrt, weicht sie auf einen privaten temporären Ordner aus. Nach dem Speichern zeigt sie den tatsächlichen Pfad an. Dateien aus dem temporären Ordner bitte an einen dauerhaften Ort verschieben. Bei der nächsten Rechnung versucht die App wieder den bevorzugten Ordner. Bei den PDF-Formaten legt sie auch die separate XML ab. Die App beendet sich, wenn das Formular geschlossen wird.

Die fertige `E-Rechnung-Formular.exe` hängt samt Prüfsumme `SHA256SUMS.txt` an jeder Veröffentlichung auf der GitHub-Seite dieses Projekts („Releases“). Die jeweils neueste steht unter https://github.com/Klotzkette/E-Rechnung/releases/latest.

Die App ist nicht signiert; Windows kann beim ersten Start warnen („Weitere Informationen“ → „Trotzdem ausführen“). Ob die heruntergeladene Datei die veröffentlichte ist, zeigt die Prüfsumme: `certutil -hashfile E-Rechnung-Formular.exe SHA256` muss die Zeichenfolge aus `SHA256SUMS.txt` ergeben.

### In Claude veröffentlichen

`docs/index.html` läuft auch als veröffentlichte Seite (Artefakt) in Claude. Beim Veröffentlichen muss die Fähigkeit `downloads` erklärt werden (`capabilities: {downloads: true}`). Je nach Freigabe bietet die Umgebung einen Download oder die Funktion „XML kopieren“ an. Im PDF-Format enthält der Download die eingebettete XML. Die gemerkten Angaben liegen im Browser-Speicher der jeweiligen Artefakt-Adresse.

## Was wo gespeichert wird

Die Rechnung entsteht vollständig auf dem eigenen Gerät; es wird nichts hochgeladen. Die Windows-App braucht keine Internetverbindung und ist nur von diesem Rechner aus erreichbar.

Auf Wunsch merkt sich das Formular eigene Standarddaten wie Absender, Bankverbindung, Steuersatz, Zahlungsziel und Stundensatz. Die Liste der vergebenen Rechnungsnummern und die zuletzt verwendeten Empfänger werden gesondert geführt. Beispielrechnungen belegen keine Rechnungsnummer.

- **Im Browser** liegen sie im Speicher dieses einen Browsers (`localStorage`); ein anderer Browser oder Rechner kennt sie nicht. Der Browser kann sie verlieren: in privaten Fenstern, beim Löschen der Website-Daten und in manchen Browsern nach längerer Pause.
- **In der Windows-App** liegen sie in der Datei `%AppData%\E-Rechnung-Formular\daten.json`. Lässt sich diese Datei einmal nicht lesen, hebt die App sie als `daten.json.defekt` auf, statt sie zu überschreiben.

Unter „Meine Angaben“ sichert „Angaben sichern …“ alles Gemerkte als Datei; „Angaben laden …“ liest eine solche Datei – oder die `daten.json` der Windows-App – wieder ein, auch in einem anderen Browser oder auf einem anderen Rechner. Wer nur im Browser arbeitet, sollte gelegentlich sichern: Mit den gemerkten Rechnungsnummern geht sonst auch der Schutz vor doppelt vergebenen Nummern verloren. „Gemerktes löschen“ am Fuß der Seite entfernt nach einer Rückfrage alles Gemerkte.

Ist das Formular in mehreren Fenstern desselben Browsers geöffnet, gleichen sich die Fenster ab: Eine in einem Fenster vergebene Rechnungsnummer kennt auch das andere. Die Windows-App läuft weiter, solange noch ein Fenster offen ist.

In Browsern mit Ordnerzugriff können Sie beim ersten Speichern den Desktop oder einen anderen Ordner auswählen und den Zugriff erlauben. Der Browser kann die Auswahl für spätere Rechnungen behalten. Fehlt diese Funktion, gelten die Download-Einstellungen des Browsers. Für eine lokal geöffnete HTML-Datei hängt die dauerhafte Speicherung von Browser und Einstellungen ab.

## Rechnung prüfen

Das Formular prüft die Eingaben und rechnet selbst. Eine Gewähr für die Richtigkeit der Rechnung gibt es nicht.

- Vor dem Versand die gespeicherte Rechnung öffnen und lesen. Stimmen Empfänger, Leistung, Beträge und Bankverbindung? Beachten Sie auch die Hinweise, die das Formular nach dem Speichern anzeigt.
- Vor dem ersten Versand eine Rechnung mit einem unabhängigen Prüfprogramm prüfen lassen. Dafür eignen sich der KoSIT-Validator für XRechnung, Mustangproject für ZUGFeRD und veraPDF für PDF/A-3. Bei Bedarf kann die Steuerberatung bei der Prüfung helfen.

Zur Sichtprüfung können Sie freiwillig bei ELSTER Ihre gespeicherte Rechnungs-XML auswählen und ansehen. Über die Weitergabe der Datei entscheiden Sie selbst. [E-Rechnung bei ELSTER ansehen](https://www.elster.de/eportal/e-rechnung)

## Windows-App selbst bauen

Nötig ist nur Go ab Version 1.22; die App benutzt allein die Standardbibliothek. Der Quellcode liegt unter [`src/`](src/), `docs/index.html` wird beim Bauen unmittelbar in die App eingebettet. Alle Befehle gehören in den Hauptordner des Repositorys.

Unter Windows:

```
go build -tags nethttpomithttp2 -gcflags=all=-l -buildvcs=false -trimpath -ldflags "-s -w -H windowsgui" -o E-Rechnung-Formular.exe ./src
```

Unter Linux oder macOS (baut dieselbe Windows-App):

```
GOOS=windows GOARCH=amd64 go build -tags nethttpomithttp2 -gcflags=all=-l -buildvcs=false -trimpath -ldflags "-s -w -H windowsgui" -o E-Rechnung-Formular.exe ./src
```

Die Angaben `GOOS` und `GOARCH` gehören nur vor diesen einen Befehl, nicht per `export` – sonst laufen die Tests nicht.

Zum Ausprobieren ohne Windows startet `go run ./src -out ~/Rechnungen` die App unmittelbar. Der Schalter `-out ORDNER` bestimmt, wohin die Rechnungen kommen, der Schalter `-daten DATEI`, in welcher Datei die gemerkten Angaben liegen.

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
