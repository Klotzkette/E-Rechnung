# E-Rechnung

**Dieses Formular ist ein Experiment für die lokale Nutzung. Alle Angaben ohne Gewähr.** Der E-Rechnungsgenerator richtet sich insbesondere an Solo-Selbstständige, die ihre Leistungen auf Deutsch oder Englisch abrechnen. Bitte prüfen Sie jede Rechnung vor dem Versand.

## Herunterladen und starten

**[HTML-Datei herunterladen](https://github.com/Klotzkette/E-Rechnung/releases/latest/download/E-Rechnung.html)**

1. Speichern Sie `E-Rechnung.html` auf dem Desktop und öffnen Sie die Datei mit einem Doppelklick. Das Formular läuft lokal im Browser, auch ohne Internet.
2. Tragen Sie unter **Meine Angaben** Ihre Absenderdaten ein. Ergänzen Sie Empfänger, Rechnungsdatum, Leistungsbeschreibung und Honorar. Für längere Beschreibungen können Sie mehrere Absätze verwenden. Die Vorschau zeigt den Umbruch auf bis zu drei Rechnungsseiten.
3. Prüfen Sie die Vorschau. Mit **PDF, Word und Excel speichern** erhalten Sie die Rechnung als ZUGFeRD-PDF mit eingebetteter XML sowie eine Word- und eine Excel-Datei.

### Rechnungsformat und Übersendungs-E-Mail

In der Voreinstellung verwendet das Formular das ZUGFeRD-Profil EN 16931. Sind auch die Zusatzangaben für XRechnung vollständig, bettet es die XRechnungs-XML in die PDF ein. Das aktive Profil steht oben im Formular. Mit **Nur XML speichern** können Sie die Rechnungsdaten auch einzeln herunterladen. Verlangt der Empfänger ausdrücklich eine XRechnung, wählen Sie **Nur XRechnung (XML)**. In dieser Einstellung prüft das Formular die erforderlichen Zusatzangaben vor der Ausgabe.

Mit **Übersendungs-E-Mail** erstellen Sie einen Nachrichtentext in der Rechnungssprache. Er übernimmt die Anrede, das Rechnungsdatum, das Format und, falls vorhanden, die Empfängeradresse. Prüfen und bearbeiten Sie den Text, kopieren Sie ihn oder öffnen Sie ihn im E-Mail-Programm. Hängen Sie dort die angegebene PDF- oder XML-Datei an und senden Sie die Nachricht selbst.

### Entwurf bei fehlenden Angaben

Über **Override** können Sie eine unvollständige Rechnung als gekennzeichneten Entwurf in PDF oder Word ausgeben. Der Entwurf enthält die bisherigen Eingaben und keine eingebettete Rechnungs-XML. Für die endgültige E-Rechnung ergänzen Sie die Angaben und verwenden die reguläre Ausgabe.

### Erklärung für Lehrtätigkeiten nach § 127 SGB IV

Öffnen Sie **Erklärung nach § 127 SGB IV**, wenn Sie als Lehrkraft eine Zustimmung für die dort geregelte Übergangszeit abgeben möchten. Prüfen Sie, ob die Voraussetzungen auf Ihr Vertragsverhältnis zutreffen. Die Erklärung übernimmt Absender, Empfänger und Leistungszeitraum aus dem Formular. Bei Bedarf können Sie die Lehrperson gesondert eintragen.

Die Erklärung enthält eine Namenszeile. Ein eigenes Unterschriftsbild können Sie unter **Unterschrift** laden und für die Erklärung gesondert auswählen.

Mit **Nur Erklärung als PDF** oder **Nur Erklärung als Word** laden Sie die Erklärung auch ohne vollständige Rechnung herunter. Wenn Sie **Beim Speichern der Rechnung als separate PDF beilegen** wählen, erhalten Sie zwei eigenständige Dokumente. [Gesetzestext zu § 127 SGB IV](https://www.gesetze-im-internet.de/sgb_4/__127.html)

### Schrift und Anordnung

In der Rechnungsvorschau können Sie zwischen **Times (11 Punkt)** und **Arial (10 Punkt)** wählen. Bei Arial verwendet das Formular zunächst die mitgelieferte Arial-kompatible Schrift. Unter **„Meine Originalschrift Arial verwenden“** können Sie für Vorschau und PDF Ihre installierte Arial auswählen oder die TTF-Dateien für Standard und Fett angeben.

Sie können Leistungsbeschreibung, Nettobetrag, Umsatzsteuer und Gesamtbetrag in der Vorschau einzeln verschieben. Aktivieren Sie **„Felder verschieben“** und ziehen Sie das gewünschte Feld auf einen freien Platz zwischen Anrede und Unterschrift. Mit den Pfeiltasten können Sie fein ausrichten, mit **„Positionen zurücksetzen“** zur ursprünglichen Anordnung zurückkehren. PDF und Word übernehmen die Anordnung.

## Rechnung bei ELSTER ansehen

Nach dem Speichern finden Sie den ELSTER-Link direkt bei den erzeugten Dateien. Für die Sichtprüfung speichern Sie bei Bedarf über **„XML speichern“** die Rechnungs-XML. Öffnen Sie dann den Link und wählen Sie die XML-Datei bei ELSTER selbst aus. [E-Rechnung bei ELSTER ansehen](https://www.elster.de/eportal/e-rechnung)

<details>
<summary>Anwendungsbereich und technische Prüfung</summary>

Das Formular ist für Rechnungen mit einem deutschen Umsatzsteuersatz von 19 % oder 7 % ausgelegt. Für steuerfreie Umsätze, Reverse Charge, Gutschriften und Anzahlungen sind andere Angaben erforderlich.

Für eine technische Prüfung eignen sich der KoSIT-Validator für XRechnung, Mustangproject für ZUGFeRD und veraPDF für PDF/A-3.

</details>

## Lizenz

Für den eigenen Formularcode können Sie zwischen [MIT](LICENSE-MIT) und [Apache 2.0](LICENSE-APACHE) wählen (`MIT OR Apache-2.0`). Beide Lizenztexte stehen auch im Quelltext der HTML-Datei.

Die eingebetteten Schriften „Rechnung Serif“ und „Rechnung Sans“ basieren auf Liberation Serif und Liberation Sans. Beide stehen unter der SIL Open Font License 1.1. Die Copyright-Vermerke und den Lizenztext finden Sie im Formular unter „Schrift und Lizenz“. Das eingebettete sRGB-Farbprofil trägt den Vermerk „No copyright, use freely“. [Lizenzhinweise zu früheren Veröffentlichungen](https://github.com/Klotzkette/E-Rechnung/blob/4db1685fd874f2351e1139c4673ad800445be3aa/README.md#lizenz)
