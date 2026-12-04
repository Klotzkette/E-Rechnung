# E-Rechnung

**Dieses Formular ist ein Experiment für die lokale Nutzung.** Bitte prüfen Sie jede Rechnung vor dem Versand.

## Im Browser

**[HTML-Datei herunterladen](https://github.com/Klotzkette/E-Rechnung/releases/latest/download/E-Rechnung.html)**

1. Speichern Sie `E-Rechnung.html` auf dem Desktop.
2. Öffnen Sie die Datei mit einem Doppelklick. Das Formular läuft im Browser, auch ohne Internet.
3. Tragen Sie Absender, Empfänger und Leistung ein und klicken Sie auf **„PDF, Word und Excel speichern“**.

Das Formular erzeugt ein ZUGFeRD-PDF mit eingebetteter Rechnungs-XML. Sind die Zusatzangaben vollständig, unterstützt es auch XRechnung. Sprache und Datumsformat lassen sich zwischen Deutsch und Englisch wechseln.

## Rechnung bei ELSTER ansehen

Nach dem Speichern finden Sie den ELSTER-Link direkt bei den erzeugten Dateien. Für die Sichtprüfung speichern Sie bei Bedarf über **„XML speichern“** die Rechnungs-XML. Öffnen Sie dann den Link und wählen Sie die XML-Datei bei ELSTER selbst aus. [E-Rechnung bei ELSTER ansehen](https://www.elster.de/eportal/e-rechnung)

<details>
<summary>Anwendungsbereich und technische Prüfung</summary>

Das Formular ist für Rechnungen mit einem deutschen Umsatzsteuersatz von 19 % oder 7 % ausgelegt. Für steuerfreie Umsätze, Reverse Charge, Gutschriften und Anzahlungen sind andere Angaben erforderlich. Eine Gewähr für die Richtigkeit gibt es nicht.

Für eine technische Prüfung eignen sich der KoSIT-Validator für XRechnung, Mustangproject für ZUGFeRD und veraPDF für PDF/A-3.

</details>

## Lizenz

Für den eigenen Formularcode können Sie zwischen [MIT](LICENSE-MIT) und [Apache 2.0](LICENSE-APACHE) wählen (`MIT OR Apache-2.0`). Beide Lizenztexte stehen auch im Quelltext der HTML-Datei.

Die eingebettete Schrift „Rechnung Serif“ basiert auf Liberation Serif und steht unter der SIL Open Font License 1.1. Die Copyright-Vermerke und den Lizenztext finden Sie im Formular unter „Schrift und Lizenz“. Das eingebettete sRGB-Farbprofil trägt den Vermerk „No copyright, use freely“. [Lizenzhinweise zu früheren Veröffentlichungen](https://github.com/Klotzkette/E-Rechnung/blob/4db1685fd874f2351e1139c4673ad800445be3aa/README.md#lizenz)
