# E-Rechnung

Ein E-Rechnungsformular für Windows und den Browser, das ZUGFeRD-Rechnungen als PDF mit eingebettetem XML-Datensatz erzeugt.

## Lizenz

Nutzer können zwischen der MIT-Lizenz ([LICENSE-MIT](LICENSE-MIT)) und der Apache License 2.0 ([LICENSE-APACHE](LICENSE-APACHE)) wählen.

SPDX-License-Identifier: `MIT OR Apache-2.0`

## Website

Die Browser-Version liegt unter [`docs/`](docs/): eine einzelne, in sich geschlossene Seite (`docs/index.html`) ohne Server und ohne fremde Bibliotheken. Sie läuft per Doppelklick im Browser und lässt sich über GitHub Pages ausliefern (Quelle: Branch `main`, Ordner `/docs`).

## Windows-App bauen und starten

Der Quellcode liegt unter [`src/`](src/) (Go ab Version 1.22, nur Standardbibliothek). Die App zeigt dieselbe Seite im Browser des Rechners, legt die Rechnungen im Ordner „Rechnungen“ neben der App ab und merkt sich die eigenen Angaben.

```
cd src
go generate
go build -trimpath -ldflags "-H windowsgui" -o E-Rechnung-Formular.exe .
```

`go generate` holt `docs/index.html` als `seite.html` in die App. Unter Linux oder macOS dem Befehl `go build` die Angaben `GOOS=windows GOARCH=amd64` voranstellen. Gestartet wird per Doppelklick auf `E-Rechnung-Formular.exe`; das Formular öffnet sich im Standardbrowser, und die App beendet sich, wenn es geschlossen wird.
