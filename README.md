# E-Rechnung

**Dieses Formular ist ein Experiment.** Bitte verwenden Sie es ausschließlich lokal auf Ihrem eigenen Rechner. Prüfen Sie jede erstellte Rechnung vor dem Versand.

Mit dem Formular erstellen Sie im Browser oder in der Windows-App eine ZUGFeRD-Rechnung als PDF mit eingebettetem XML. Mit den zusätzlichen Pflichtangaben unterstützt es auch XRechnung. Beim Ausfüllen sehen Sie den Rechnungsbrief in einer A4-Vorschau. Beim Speichern entstehen zusätzlich ein bearbeitbarer Word-Brief und eine Excel-Arbeitsmappe mit Rechnungspositionen und Buchungszeile.

**Downloads für Version 2.1**

- **Im Browser** die [HTML-Datei](https://raw.githubusercontent.com/Klotzkette/E-Rechnung/v2.1/docs/index.html) per Rechtsklick mit „Link speichern unter …“ auf dem Desktop speichern. Ein Doppelklick auf die gespeicherte Datei öffnet das Formular offline.
- **Unter Windows** die [Windows-App herunterladen](https://github.com/Klotzkette/E-Rechnung/releases/download/v2.1/E-Rechnung-Formular.exe) und per Doppelklick starten. Die [SHA-256-Prüfsumme](https://github.com/Klotzkette/E-Rechnung/releases/download/v2.1/SHA256SUMS.txt) gehört zu genau dieser Version.

Oben können Sie jederzeit zwischen Deutsch und Englisch (Großbritannien) wechseln. Die Auswahl gilt für das Formular, den Kalender, den Brief und die Excel-Überschriften. Der 4. Dezember 2026 erscheint im deutschen Datumsfeld als `04.12.2026`, im englischen als `04/12/2026`. Im Brief steht „4. Dezember 2026“ oder „4 December 2026“. Namen, Adressen und selbst geschriebene Leistungstexte bleiben beim Wechsel erhalten.

Abgedeckt ist der Normalfall: eine Rechnung mit deutscher Umsatzsteuer zu einem einzigen Steuersatz (19 % oder 7 %), zahlbar ohne Abzug. Nicht dazu gehören steuerfreie Umsätze, Kleinunternehmer, Reverse Charge und andere Rechnungen ohne deutsche Umsatzsteuer (häufig bei Kunden im Ausland), mehrere Steuersätze in einer Rechnung, durchlaufende Posten (etwa verauslagte Gerichtskosten), Voraus-, Anzahlungs- und Schlussrechnungen, Skonto, Gutschriften und Korrekturen.

## Rechnung ausfüllen

1. Oben das Rechnungsformat wählen. In der Voreinstellung entsteht ein **ZUGFeRD-PDF mit eingebetteter XRechnung**, wenn alle XRechnungsangaben vorliegen. Fehlen Zusatzangaben, wechselt das Formular automatisch zum ZUGFeRD-Profil **EN 16931**. Das aktive Profil steht bereits vor dem Speichern im Formular. **Nur ZUGFeRD** verwendet immer EN 16931. **Nur XRechnung** verlangt die vollständigen Angaben und liefert eine eigenständige XML-Datei.
2. Das Formular startet mit leeren Absenderfeldern. Unter „Meine Angaben“ die eigenen Adress-, Steuer- und Bankdaten eintragen. Wer diese Angaben für weitere Rechnungen übernehmen möchte, kann die lokale Speicherung dort aktivieren.
3. Rechnungsdatum, laufende Nummer, Empfänger und Leistungen eintragen. Auf Wunsch ergänzt das Formular die Nummer um das Jahr des Rechnungsdatums, etwa `007/2027`. Verlangt der Empfänger eine XRechnung, Kontaktperson oder Abteilung des Absenders, dessen Telefon, die E-Mail-Adressen beider Seiten und die vorgegebene Käuferreferenz ergänzen. Bei öffentlichen Auftraggebern kann das die Leitweg-ID sein. Eine Bestellnummer kann gesondert angegeben werden.
4. Wer mit einer grafischen Unterschrift zeichnet, kann für den Brief ein eigenes PNG- oder JPEG-Bild auswählen. Die Vorschau zeigt seine Position. Das Bild erscheint auch im Word-Dokument und lässt sich für jede neue Rechnung separat auswählen.
5. Die Rechnung speichern. Für einen Ausdruck „PDF zum Drucken öffnen“ wählen oder die gespeicherte PDF öffnen. Der Rechnungsbrief darf bis zu drei A4-Seiten umfassen. Die Schrift bleibt bei 11 Punkt und ist Times-kompatibel. Mehrseitige Briefe tragen Seitenzahlen. Eine Eingabe, die eine vierte Seite erfordern würde, meldet das Formular bereits beim Ausfüllen.
6. „Nächste Rechnung“ öffnet einen leeren Brief mit einem Vorschlag für die nächste Rechnungsnummer.

## Dateien für Versand und Buchhaltung

| Datei | Inhalt |
| --- | --- |
| PDF | Rechnungsbrief mit eingebetteter Rechnungs-XML, je nach Angaben im Profil EN 16931 oder XRechnung. |
| XML | Strukturierte Rechnungsdaten. Im Modus „Nur XRechnung“ ist dies die Versanddatei. |
| Word (`.docx`) | Bearbeitbarer Rechnungsbrief mit den Datumsangaben, Positionen, Beträgen und der gewählten Unterschrift. |
| Excel (`.xlsx`) | Ein Blatt für die Rechnungsliste mit Rechnungsnummer, Datum, Empfänger, Brutto, Netto, Umsatzsteuer, Zahlungseingangsdatum und Prüfsumme. Ein zweites Blatt enthält die Positionen, den Steuersatz und die Summen als Formeln. |

Word und Excel entstehen auch im Modus „Nur XRechnung“. Änderungen an einer Office-Kopie gelten nur für diese Datei. Soll sich die E-Rechnung ändern, die Angaben im Formular korrigieren und erneut exportieren.

Für eine bestehende Rechnungsliste können Sie unter der Vorschau auch eine einzelne Buchungszeile kopieren. Zielzeile und Zahlenformat lassen sich passend zur eigenen Tabelle wählen. Anschließend die Zeile in Spalte A einfügen.

## Windows-App

Die App öffnet das Formular im Standardbrowser. Sie speichert im Ordner „Rechnungen“ auf dem Desktop oder im selbst gewählten Zielordner. Kann sie dort nicht schreiben, verwendet sie „Rechnungen“ im Benutzerordner. Ist auch dieser gesperrt, weicht sie auf einen privaten temporären Ordner aus. Nach dem Speichern zeigt sie den tatsächlichen Pfad an. Dateien aus dem temporären Ordner bitte an einen dauerhaften Ort verschieben. Bei der nächsten Rechnung versucht die App wieder den bevorzugten Ordner. Bei den PDF-Formaten legt sie auch die separate XML ab. Die App beendet sich, wenn das Formular geschlossen wird.

Die fertige `E-Rechnung-Formular.exe` hängt samt Prüfsumme `SHA256SUMS.txt` an jeder Veröffentlichung auf der GitHub-Seite dieses Projekts („Releases“). Die jeweils neueste steht unter https://github.com/Klotzkette/E-Rechnung/releases/latest.

Die App ist nicht signiert; Windows kann beim ersten Start warnen („Weitere Informationen“ → „Trotzdem ausführen“). Ob die heruntergeladene Datei die veröffentlichte ist, zeigt die Prüfsumme: `certutil -hashfile E-Rechnung-Formular.exe SHA256` muss die Zeichenfolge aus `SHA256SUMS.txt` ergeben.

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

Die erste Zeile prüft die Seite selbst – Rechnen, XML, PDF-Aufbau, Word, Excel und Dateinamen – und braucht nur Node ab Version 22, keine weiteren Pakete; die beiden anderen prüfen die Windows-App. Dasselbe läuft bei jeder Änderung im Arbeitsablauf [`.github/workflows/pruefen.yml`](.github/workflows/pruefen.yml), der auch die App baut. Gleicher Stand, gleiche Go-Version (dort als `GO_VERSION` festgelegt) und gleicher Baubefehl ergeben dieselbe Datei; so lässt sich die Prüfsumme einer veröffentlichten App nachbauen.

## Veröffentlichen

1. Die Versionsangabe `VERSION` in `docs/index.html` nachsehen; ist diese Version schon veröffentlicht, die Angabe erhöhen und die Änderung hochladen.
2. Einen Tag mit derselben Version setzen und hochladen, bei Version 1.1 also `git tag v1.1` und `git push origin v1.1`.

Der Arbeitsablauf prüft dann, ob Tag und Version zusammenpassen, baut die App und legt eine Veröffentlichung mit `E-Rechnung-Formular.exe` und der Prüfsumme `SHA256SUMS.txt` an.

## Lizenz

Für den eigenen Code von Klotzkette können Sie **eine von zwei Lizenzen wählen**. Das gilt für das HTML-Formular einschließlich des PDF-, XML-, Word- und Excel-Exports sowie für den eigenen Go-Code der Windows-App.

| Wahl | Vollständiger Lizenztext im Repository |
| --- | --- |
| MIT | [LICENSE-MIT](LICENSE-MIT) · Copyright (c) 2026 Klotzkette |
| Apache License, Version 2.0 | [LICENSE-APACHE](LICENSE-APACHE) · [Original der Apache Software Foundation](https://www.apache.org/licenses/LICENSE-2.0.txt) |

`SPDX-License-Identifier: MIT OR Apache-2.0`

### Mitgelieferte Bestandteile

| Bestandteil | Bedingungen |
| --- | --- |
| Schrift im Formular, in der Windows-App und im erzeugten PDF | „Rechnung Serif“ in Regular und Bold ist eine umbenannte Teilmenge von Liberation Serif 2.1.5. Es gilt die **SIL Open Font License 1.1**. Die Copyright-Vermerke von Google (2010) und Red Hat (2012) sowie der vollständige Lizenztext stehen im Formular unter „Schrift und Lizenz“. Die OFL erlaubt das Einbetten. Rechnungen dürfen unter den vom Verfasser gewählten Bedingungen weitergegeben werden, soweit es die Schriftlizenz betrifft. |
| sRGB-Farbprofil im Formular, in der Windows-App und im erzeugten PDF | Das eingebettete ICC-Profil „sRGB built-in“ trägt den Freigabevermerk „No copyright, use freely“. |
| Go-Laufzeit und Standardbibliothek in der Windows-App | Version 2.1 wurde mit Go 1.27.4 gebaut. Für Go gilt die BSD-3-Clause-Lizenz. Einzelne übernommene Routinen tragen zusätzliche Hinweise, darunter die Speicherkopierroutine aus Inferno und Feldarithmetik aus Fiat-Crypto. Die Originalhinweise stehen unten. |

**Weitergabe der Dateien.** Die einzeln heruntergeladene HTML-Datei enthält die Schriftlizenz. Die beiden Projektlizenztexte liegen separat im Repository. Die Windows-Veröffentlichung 2.1 bietet die EXE und ihre Prüfsumme an. Geben Sie bei einer Weiterverteilung den Text der gewählten Projektlizenz, die zugehörigen Copyright-Vermerke und die Hinweise für die mitgelieferten Bestandteile mit.

<details>
<summary>Originalhinweise zu Go, Inferno und Fiat-Crypto in der Windows-App</summary>

**Go** · [Quelle in Go 1.27.4](https://github.com/golang/go/blob/go1.27.4/LICENSE)

```text
Copyright 2009 The Go Authors.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google LLC nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

**Inferno** · [Quelle in Go 1.27.4](https://github.com/golang/go/blob/go1.27.4/src/runtime/memmove_amd64.s)

```text
Copyright © 1994-1999 Lucent Technologies Inc. All rights reserved.
        Revisions Copyright © 2000-2007 Vita Nuova Holdings Limited (www.vitanuova.com).  All rights reserved.
        Portions Copyright 2009 The Go Authors. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

**Fiat-Crypto** · [Quelle in Go 1.27.4](https://github.com/golang/go/blob/go1.27.4/src/crypto/internal/fips140/edwards25519/scalar.go)

```text
Copyright (c) 2015-2020 The fiat-crypto Authors. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

    1. Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.

THIS SOFTWARE IS PROVIDED BY the fiat-crypto authors "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL Berkeley Software Design,
Inc. BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

</details>
