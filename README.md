# E-Rechnung

**Dieses Formular ist ein Experiment für die lokale Nutzung. Alle Angaben ohne Gewähr.** Der E-Rechnungsgenerator richtet sich insbesondere an Solo-Selbstständige, die ihre Leistungen auf Deutsch oder Englisch abrechnen. Bitte prüfen Sie jede Rechnung vor dem Versand.

## Herunterladen und starten

**[HTML-Datei herunterladen](https://github.com/Klotzkette/E-Rechnung/releases/latest/download/E-Rechnung.html)** · [ZIP mit beiden Lizenztexten](https://github.com/Klotzkette/E-Rechnung/releases/latest/download/E-Rechnung.zip)

Zum Starten genügt die HTML-Datei. Wenn Sie die ZIP herunterladen, entpacken Sie sie zuerst.

Die HTML-Datei enthält beide Schriftfamilien in komprimierter Form. Das Formular entpackt sie lokal. Beim schnellen Tippen fasst die Vorschau mehrere Eingaben zusammen. In aktuellen Browsern komprimiert das Formular auch Word-, Excel- und ZIP-Dateien, wenn sich dadurch Platz sparen lässt.

1. Legen Sie auf dem Desktop einen eigenen Ordner an. Speichern Sie `E-Rechnung.html` darin und öffnen Sie die Datei per Doppelklick. Das Formular läuft lokal im Browser, auch ohne Internet.
2. Tragen Sie unter **Meine Angaben** Ihre Absenderdaten ein. Ergänzen Sie Empfänger, Rechnungsdatum, Leistungsbeschreibung und Honorar. Für längere Beschreibungen können Sie mehrere Absätze verwenden. Die Vorschau zeigt den Umbruch auf bis zu drei Rechnungsseiten.
3. Prüfen Sie den Brief über **Vergrößern** in der Vorschau. Auf dem Handy wechseln Sie oben mit **Formular**, **Vorschau** und **Ausgabe** zwischen den Ansichten.
4. Mit **Nur PDF speichern** erhalten Sie die fertige Rechnung mit eingebetteter XML. Mit **PDF, Word und Excel speichern** erhalten Sie die Rechnung als ZUGFeRD-PDF mit eingebetteter XML sowie eine Word- und eine Excel-Datei.

### Mit einer Musterrechnung ausprobieren

Direkt unter **Rechnung erstellen** finden Sie die Zeile **Testrechnung**. Klicken Sie dort auf **ZUGFeRD testen** oder **XRechnung testen**. Beide Beispiele laden fiktive Absender-, Empfänger- und Leistungsdaten. Sie können die Angaben ändern und die Rechnung als PDF oder XML herunterladen. Das erste Beispiel nutzt das Profil EN 16931. Beim zweiten können Sie die XRechnung als eigene XML oder eingebettet im PDF testen.

**Zurück zu meinen Eingaben** stellt Ihren Entwurf wieder her. Die Muster belegen keine Rechnungsnummer und werden weder im Adressbuch noch im Rechnungsarchiv abgelegt. Bitte keine Muster versenden oder bezahlen.

### Leistungstext und Datum

- **Standard** setzt das Leistungsdatum direkt in den Satz.
- **Freitext mit Vorlage** beginnt mit „für die …“ und endet mit „berechne ich folgendes Honorar:“. Beide Textteile können Sie ändern.
- **Ganz frei** lässt Ihnen den ganzen Wortlaut. Setzen Sie den Cursor an die gewünschte Stelle und wählen Sie **Datum im Text**. Schreiben Sie vor und hinter dem Datum weiter.

Mit **Wie Rechnungsdatum** folgt das Leistungsdatum dem Rechnungsdatum. Alternativ wählen Sie einen eigenen Tag oder Zeitraum. Im Freitext können Sie mit **Leistungsdatum separat angeben** das Datum aus dem Satz herausnehmen. Die strukturierten Angaben bleiben in der XML erhalten.

### XML automatisch ablegen

Nach dem PDF-Export speichert das Formular die Rechnungs-XML ohne weitere Rückfrage im Browserarchiv und bei freigegebenem Formularordner zusätzlich in `Rechnungen/XML`. Beim nächsten Export mit derselben Rechnungsnummer und demselben Aussteller aktualisiert es die eigene Arbeitsfassung. Finalisierte, stornierte, importierte und zwischenzeitlich fremd geänderte Belege bleiben geschützt. Muster und unvollständige Entwürfe werden nicht archiviert.

Prüfen Sie den Speicherhinweis. Wenn der Browser die Ablage blockiert, sichern Sie die XML selbst. Vor dem Versand können Sie die Arbeitsfassung finalisieren.

### Rechnung finalisieren

Mit **Rechnung finalisieren** prüfen Sie die Eingaben und legen die Original-XML in der **Rechnungsübersicht** auf diesem Gerät ab. Mit **Storno finalisieren** geht das auch für eine Stornorechnung. Dabei entstehen keine zusätzlichen PDF-, Word- oder Excel-Dateien. Dieselbe XML wird nur einmal archiviert. Weicht der Inhalt bei derselben Belegnummer und demselben Aussteller ab, bleibt der frühere Beleg erhalten.

- **Auf dem Rechner** wählen Sie einmal den Formularordner und erlauben den Schreibzugriff. Solange er freigegeben ist, legt das Formular zusätzlich eine Kopie in `Rechnungen/XML` ab. Dort stehen nur XML-Dateien. Über **XML-Ordner abgleichen** in der Übersicht können Sie diese wieder einlesen.
- **Auf dem iPhone** können Sie die HTML-Datei zum Beispiel in [Sitecase](https://apps.apple.com/de/app/html-viewer-sitecase/id6762896369) mit aktiviertem JavaScript öffnen. Nach dem Finalisieren tippen Sie für eine unabhängige Sicherung auf **XML speichern** oder, falls verfügbar, **XML teilen**. Wählen Sie „In Dateien sichern“ oder Ihr gewünschtes Laufwerk. Das lokale Archiv in Sitecase wird [laut Anbieter](https://dennisbortmes.github.io/legal/datenschutz#sitecase) auch bei Verwendung von iCloud Drive nicht synchronisiert.
- **Kontaktkarte** erzeugt eine `.vcf` für den Empfänger. Sie finden diese Funktion beim Ausfüllen, im Adressbuch und nach dem Finalisieren. In der Rechnungsübersicht holt **Kontakt aus XML** die Daten aus dem gewählten Beleg. Zum Übernehmen in die Kontakte-App öffnen und bestätigen Sie die Karte dort.

Prüfen Sie die Meldung nach dem Finalisieren. Wenn die App den lokalen Speicher sperrt oder dieser voll ist, sichern Sie die XML direkt als Datei. Bewahren Sie vor einem Gerätewechsel, einer Aktualisierung oder dem Löschen der App Kopien von XML und Adressbuch auf.

### Grafische Unterschrift

Unter **Grafische Unterschrift** können Sie ein PNG- oder JPEG-Bild auswählen. Das Formular fügt es in die Rechnung ein. Für die Erklärung nach § 127 SGB IV können Sie die Grafik separat auswählen. Das Bild dient nur der Darstellung.

### Hell oder dunkel arbeiten

Das Formular startet immer **hell**. Oben neben der Sprache wählen Sie für das aktuelle Fenster **System**, **Hell** oder **Dunkel**. Auf dem Handy stehen dafür Bildschirm, Sonne und Mond. **System** folgt automatisch der Einstellung Ihres Geräts. Die Rechnungsseiten in der Vorschau und alle gespeicherten Dokumente behalten ihren weißen Hintergrund.

### Rechnungen und Adressen im Unterordner speichern

Öffnen Sie die HTML-Datei in Chrome oder Edge auf dem Computer. Klicken Sie bei der ersten Ausgabe auf **Formularordner wählen** und wählen Sie den Ordner, in dem die HTML-Datei liegt. Der Browser verlangt eine ausdrückliche Schreibfreigabe. Verwenden Sie einen privaten Ordner, denn wer darauf Zugriff hat, kann auch die Adressdaten lesen.

Das Formular legt dort den Unterordner `Rechnungen` an. Sie können einen bereits vorhandenen Ordner dieses Namens auch direkt auswählen. Das vollständige Rechnungspaket enthält PDF, Word, Excel und XML. Beim PDF-Einzelexport kommt die automatische XML-Ablage hinzu. Auch die Stornorechnung und die separate Erklärung nach § 127 SGB IV landen in diesem Unterordner.

Prüfen Sie vor dem Ersetzen vorhandener Dateien die angezeigten Namen. Wenn sich eine Datei zwischenzeitlich geändert hat, fragt das Formular erneut. Bei einem Schreibfehler zeigt es an, welche Dateien schon gespeichert sind und welche noch fehlen. Der Hauptbeleg wird zuletzt gespeichert. Prüfen Sie nach einem Abbruch den Ordner, bevor Sie den Vorgang wiederholen.

Das Formular aktualisiert im selben Unterordner die Datei `E-Rechnung-Adressbuch.json`. Beim Verbinden liest es fehlende Kontakte aus dieser Datei ein. Bei Konflikten mit externen Änderungen oder einer beschädigten Datei erscheint ein Hinweis. Sichern Sie in diesem Fall beide Datenstände, bevor Sie erneut speichern. Der Unterordner `XML` für finalisierte Rechnungen bleibt von dieser Adressbuchsicherung getrennt.

Je nach Browser müssen Sie beim nächsten Öffnen die Freigabe bestätigen. Über **Browser-Downloads verwenden** trennen Sie die Ordnerverbindung. Bereits gespeicherte Dateien bleiben erhalten.

**Auf dem iPhone und in Browsern ohne Ordnerfreigabe** können Sie nach der Ausgabe **ZIP mit Unterordner „Rechnungen“** wählen. Entpacken Sie die ZIP am gewünschten Ort. Das gesamte Adressbuch können Sie jeweils per Häkchen hinzufügen. Behalten Sie diese ZIP für die eigene Ablage und senden Sie nur die für den Empfänger bestimmten Dokumente.

**Wenn der Browser den Speicherzugriff blockiert**, schließen Sie weitere Fenster des Formulars und versuchen Sie es erneut. Wenn das Formular nur im Arbeitsspeicher weiterläuft, sichern Sie Ihre Daten als Dateien, bevor Sie die Seite neu laden.

**Beim Aktualisieren** sichern Sie zuerst Ihre gespeicherten Angaben und Rechnungs-XMLs. Wenn Sie die HTML-Datei verschieben, umbenennen oder in einem anderen Browser öffnen, sehen Sie je nach Browser einen anderen lokalen Datenbestand.

### Rechnungsformat und Übersendungs-E-Mail

In der Voreinstellung verwendet das Formular das ZUGFeRD-Profil EN 16931. Sind auch die Zusatzangaben für XRechnung vollständig, bettet es die XRechnungs-XML in die PDF ein. Das aktive Profil steht oben im Formular. Mit **Nur XML speichern** können Sie die Rechnungsdaten auch einzeln herunterladen. Verlangt der Empfänger ausdrücklich eine XRechnung, wählen Sie **Nur XRechnung (XML)**. In dieser Einstellung prüft das Formular die erforderlichen Zusatzangaben vor der Ausgabe.

Mit **Übersendungs-E-Mail** erstellen Sie einen Nachrichtentext in der Rechnungssprache. Er übernimmt die Anrede, das Rechnungsdatum, das Format und, falls vorhanden, die Empfängeradresse. Prüfen und bearbeiten Sie den Text, kopieren Sie ihn oder öffnen Sie ihn im E-Mail-Programm. Hängen Sie dort die angegebene PDF- oder XML-Datei an und senden Sie die Nachricht selbst.

### Kontakte exportieren

Klicken Sie beim Empfänger, im Adressbuch oder bei einer gespeicherten Rechnung auf die Kontaktfunktion und wählen Sie das Ziel. Prüfen Sie bei Firmen die Aufteilung von Personenname und Organisation.

- **iPhone** benötigt eine vCard (.vcf). Öffnen oder teilen Sie die Datei und wählen Sie „Neuen Kontakt erstellen“.
- **Klassisches Outlook für Windows** kann die eigene Outlook-vCard öffnen. Wählen Sie anschließend „Speichern und schließen“.
- **Neues Outlook** importiert eine CSV-Datei in **Personen → Kontakte verwalten → Kontakte importieren**. Wählen Sie die Outlook-Spalten passend zur Sprache der Oberfläche.
- **Google Kontakte** importiert die Google-CSV oder die vCard über **Importieren**. Die Kontakte sind danach auch in Gmail verfügbar.

Speichern Sie die CSV direkt aus dem Formular und importieren Sie sie ohne erneutes Speichern in Excel. So bleiben Telefonnummern, führende Nullen und Umlaute erhalten.

### Adressen wiederverwenden

Eine vollständige Empfängeranschrift speichert das Formular nach einer kurzen Eingabepause automatisch. Auch beim Verlassen des Adressbereichs versucht es, die Daten auf dem Gerät zu sichern. Über **Adressbuch öffnen** können Sie auch unvollständige Anschriften wiederfinden, korrigieren, in eine Rechnung übernehmen oder löschen. Beim Wechsel zu einem anderen gespeicherten Empfänger übernimmt das Formular dessen Käuferreferenz und elektronische Adresse. Prüfen Sie die Bestellnummer für den neuen Auftrag. Ohne Länderangabe gilt Deutschland. Unter **Meine Angaben** können Sie eine Sicherung für einen anderen Browser oder Rechner exportieren und dort einlesen.

### Rechnungen aufbewahren und stornieren

Mit **Rechnung finalisieren** hinterlegen Sie die Original-XML in der **Rechnungsübersicht**. Dort können Sie Belege suchen, die ursprüngliche XML herunterladen und **PDF erzeugen** oder **Word erzeugen** wählen. Lässt sich eine eigene Rechnung aus den XML-Angaben bytegenau rekonstruieren, wird die Original-XML in die neue PDF eingebettet. Für andere Belege erhalten Sie eine Leseansicht. Eine individuelle Anrede, das komplette Layout, Anlagen und Unterschriften lassen sich aus der XML allein nicht zuverlässig wiederherstellen. Bewahren Sie die versandte Original-PDF gesondert auf.

Über **XML-Dateien hinzufügen** können Sie auch mehrere Rechnungen auf einmal einlesen. Das Formular prüft jede Datei einzeln und überspringt beschädigte oder zu große Dateien (über 16 MB). Laden Sie wichtige XML-Dateien zusätzlich in Ihren eigenen Rechnungsordner herunter. Der lokale Browserspeicher kann beim Löschen des Profils oder beim Gerätewechsel verloren gehen.

Für einen **Vollstorno** wählen Sie eine eigene Rechnung in der Übersicht aus. Alternativ tragen Sie die ursprünglichen Rechnungsdaten von Hand ein und öffnen **Storno erstellen**. Geben Sie eine eigene Stornonummer und das Stornodatum an. Der Beleg übernimmt Positionen und Steuer der Ursprungsrechnung und nennt deren Nummer und Datum. Die normale Rechnung trägt den Typcode `380`, der vollständige Storno den Typcode `381`. Die Beträge stehen im Storno positiv. Der Belegtyp gibt an, dass sie gutgeschrieben werden. Die automatische Übernahme unterstützt eigene CII-Rechnungen in EUR mit einem Steuersatz. Bei widersprüchlichen Beträgen, mehrfach belegten Pflichtfeldern oder ungültigen Datumsangaben bricht die Übernahme ab. Prüfen Sie in diesem Fall die Originalrechnung. Bei einer UBL-Rechnung können Sie die archivierte XML ansehen und die Angaben für den Storno manuell eintragen. Sie können den Storno auf Deutsch oder Englisch als PDF mit eingebetteter XML, als einzelne XML oder als Word-Datei ausgeben und eine passende Übersendungs-E-Mail vorbereiten.

Die lokale Nummernliste hilft, einen doppelten Vollstorno zu vermeiden. Sie merkt sich bis zu 500 Belegnummern. Prüfen Sie gerade nach einem Gerätewechsel die bisherigen Belege. Ein anderes Browserprofil kennt die lokal vergebenen Nummern unter Umständen nicht.

### Entwurf bei fehlenden Angaben

Über **Override** können Sie eine unvollständige Rechnung als gekennzeichneten Entwurf in PDF oder Word ausgeben. Der Entwurf enthält die bisherigen Eingaben und keine eingebettete Rechnungs-XML. Für die endgültige E-Rechnung ergänzen Sie die Angaben und verwenden die reguläre Ausgabe.

### Erklärung für Lehrtätigkeiten nach § 127 SGB IV

**Ohne Rechnung** öffnen Sie oben **Erklärung § 127 SGB IV**. Tragen Sie die Lehrperson, den Vertragspartner und das Datum der Erklärung ein. Die Anschriften sind optional. Prüfen Sie den Wortlaut und wählen Sie **PDF speichern** oder **Word speichern**. Eine Rechnungsnummer, Bankverbindung oder ein Honorar brauchen Sie dafür nicht.

Das Fenster übernimmt vorhandene Angaben aus dem Formular. Sie können dort zum Beispiel eine andere Anschrift eintragen, ohne die Rechnung zu ändern. Wählen Sie vor dem Öffnen Deutsch oder Englisch. Ein unter **Grafische Unterschrift** geladenes Bild lässt sich auf Wunsch in die Erklärung einfügen.

**Zusammen mit der Rechnung** öffnen Sie im Formular **Erklärung nach § 127 SGB IV** und setzen den Haken bei **Beim Speichern der Rechnung als separate PDF beilegen**. Über **PDF und Erklärung speichern** erhalten Sie zwei getrennte PDF-Dateien. Die Erklärung liegt auch dem vollständigen Rechnungspaket bei. **Nur XML speichern** gibt weiterhin ausschließlich die Rechnungsdaten aus.

In beiden Varianten können Sie den Umfang der Erklärung festlegen.

- **Allgemein · ohne Veranstaltungsdatum** lässt den Termin weg. Für eine allgemeine Erklärung lassen Sie auch den Veranstaltungsnamen leer. Das Datum der Erklärung bleibt erhalten. Das Leistungsdatum der Rechnung bleibt unverändert.
- **Weitere Veranstaltung** fügt jeweils einen Eintrag hinzu. Wählen Sie für jede Veranstaltung bei Bedarf einen Tag oder einen Zeitraum. Im Text stehen die Namen in Anführungszeichen. Die Einträge sind durch Kommas getrennt.
- **Weitere Unternehmen** klappt die Angaben zu den Unternehmen auf. Fügen Sie die Namen einzeln hinzu oder wählen Sie Vorschläge aus dem Adressbuch. Sie können zusätzlich Tochter- und Schwestergesellschaften einbeziehen. Die Namen stehen wahlweise im ersten oder letzten Absatz. Der Schlusssatz bezieht alle Vorgenannten ein.

Prüfen Sie die Vorschau, die Reichweite der Erklärung und die gesetzlichen Voraussetzungen für jeden Lehrauftrag. [Gesetzestext zu § 127 SGB IV](https://www.gesetze-im-internet.de/sgb_4/__127.html)

### Schrift und Anordnung

In der Rechnungsvorschau können Sie zwischen **Times (11 Punkt)** und **Arial (10 Punkt)** wählen. Bei Arial verwendet das Formular zunächst die mitgelieferte Arial-kompatible Schrift. Unter **„Meine Originalschrift Arial verwenden“** können Sie für Vorschau und PDF Ihre installierte Arial auswählen oder die TTF-Dateien für Standard und Fett angeben.

Sie können Leistungsbeschreibung, Nettobetrag, Umsatzsteuer und Gesamtbetrag in der Vorschau einzeln verschieben. Aktivieren Sie **„Felder verschieben“** und ziehen Sie das gewünschte Feld auf einen freien Platz zwischen Anrede und Unterschrift. Mit den Pfeiltasten können Sie fein ausrichten, mit **„Positionen zurücksetzen“** zur ursprünglichen Anordnung zurückkehren. PDF und Word übernehmen die Anordnung.

## Rechnung bei ELSTER ansehen

Klicken Sie bei der Ausgabe auf [XML oder PDF bei ELSTER prüfen](https://www.elster.de/eportal/e-rechnung). Wählen Sie dort selbst die gespeicherte Rechnungs-XML oder das ZUGFeRD-PDF aus. Das Formular übermittelt keine Rechnung an ELSTER. Die Anzeige dient der Sichtprüfung und belegt keine vollständige Konformität.

<details>
<summary>Anwendungsbereich und technische Prüfung</summary>

Geben Sie vollständige Anschriften, eine eindeutige Rechnungsnummer, das Ausstellungsdatum und Art, Umfang und Zeitpunkt der Leistung an. Bei 0 % wählen Sie den zutreffenden Fall. Für eine Steuerbefreiung ist ein Hinweis auf den Befreiungsgrund erforderlich. Das Formular unterstützt pro Rechnung einen Steuersatz. Reverse Charge, Anzahlungen und Abrechnung durch den Leistungsempfänger erfordern eigene Angaben und Verfahren.

Für XRechnung brauchen Sie zusätzlich unter anderem Verkäuferkontakt mit Telefon und E-Mail, die Käuferreferenz und die elektronische Empfängeradresse. Hat der Empfänger dieselbe Leitweg-ID auch als elektronische Adresse vorgegeben, wählen Sie das Schema `0204`. Dann genügt es, die ID einmal als Käuferreferenz einzutragen. Bei Bundesaufträgen geben Sie außerdem Lieferanten- und Bestellnummer an, wenn sie bei Beauftragung mitgeteilt wurden. [§ 5 ERechV](https://www.gesetze-im-internet.de/erechv/__5.html)

Die ELSTER-Ansicht dient der Sichtprüfung. Für eine technische Prüfung eignen sich der KoSIT-Validator für XRechnung, Mustangproject für ZUGFeRD und veraPDF für PDF/A-3.

</details>

## Download prüfen

Unter [Veröffentlichungen](https://github.com/Klotzkette/E-Rechnung/releases/latest) finden Sie die Datei `SHA256SUMS.txt`. Vergleichen Sie die Prüfsumme Ihrer Datei mit dem gleichnamigen Eintrag. In PowerShell erhalten Sie die Prüfsumme mit `Get-FileHash .\E-Rechnung.html -Algorithm SHA256` oder `Get-FileHash .\E-Rechnung.zip -Algorithm SHA256`.

## Lizenz

Für den eigenen Formularcode können Sie zwischen [MIT](LICENSE-MIT) und [Apache 2.0](LICENSE-APACHE) wählen (`MIT OR Apache-2.0`). Beide Lizenztexte stehen auch im Quelltext der HTML-Datei.

Die eingebetteten Schriften „Rechnung Serif“ und „Rechnung Sans“ basieren auf Liberation Serif und Liberation Sans. Beide stehen unter der SIL Open Font License 1.1. Die Copyright-Vermerke und den Lizenztext finden Sie im Formular unter „Schrift und Lizenz“. Das eingebettete sRGB-Farbprofil trägt den Vermerk „No copyright, use freely“. [Lizenzhinweise zu früheren Veröffentlichungen](https://github.com/Klotzkette/E-Rechnung/blob/4db1685fd874f2351e1139c4673ad800445be3aa/README.md#lizenz)
