package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	seite "e-rechnung-formular"
)

const (
	prüfToken = "0123456789abcdef0123456789abcdef"
	prüfHost  = "127.0.0.1:4711"
)

// prüfApp baut die App wie main(), aber mit eigenen Ordnern und ohne Netz.
func prüfApp(t *testing.T) (*app, http.Handler) {
	t.Helper()
	t.Setenv("RECHNUNG_KEIN_BROWSER", "1")
	dir := t.TempDir()
	a := neueApp(filepath.Join(dir, "Rechnungen"), filepath.Join(dir, "daten.json"), prüfToken, 4711)
	if err := os.MkdirAll(a.ordner, 0o755); err != nil {
		t.Fatal(err)
	}
	return a, a.handler()
}

// ruf schickt eine Anfrage an die App; kopf ist das Kennwort in der Kopfzeile X-Token (leer: keine Kopfzeile).
func ruf(h http.Handler, methode, ziel, host, kopf string, rumpf []byte) *httptest.ResponseRecorder {
	r := httptest.NewRequest(methode, ziel, bytes.NewReader(rumpf))
	r.Host = host
	if kopf != "" {
		r.Header.Set("X-Token", kopf)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func alsJSON(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &m); err != nil {
		t.Fatalf("keine JSON-Antwort (%d): %s", w.Code, w.Body.String())
	}
	return m
}

// reste zählt liegengebliebene Zwischendateien (.neu) unterhalb von dir.
func reste(dir string) (gefunden []string) {
	filepath.Walk(dir, func(p string, _ os.FileInfo, _ error) error {
		if strings.HasSuffix(p, ".neu") {
			gefunden = append(gefunden, p)
		}
		return nil
	})
	return
}

func TestSeiteEingebettet(t *testing.T) {
	if n := strings.Count(seite.HTML, "@@APP_TOKEN@@"); n != 1 {
		t.Fatalf("die Seite enthält die Marke @@APP_TOKEN@@ %d-mal, erwartet 1", n)
	}
	quelle, err := os.ReadFile(filepath.Join("..", "docs", "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	if string(quelle) != seite.HTML {
		t.Fatal("die eingebettete Seite weicht von docs/index.html ab")
	}
	_, h := prüfApp(t)
	w := ruf(h, "GET", "/?t="+prüfToken, prüfHost, "", nil)
	if aus := w.Body.String(); aus != strings.Replace(seite.HTML, "@@APP_TOKEN@@", prüfToken, 1) || strings.Contains(aus, "@@APP_TOKEN@@") {
		t.Error("die App liefert nicht docs/index.html mit eingesetztem Kennwort")
	}
	for name, soll := range map[string]string{"Cache-Control": "no-store", "Content-Security-Policy": "frame-ancestors 'none'",
		"Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff"} {
		if ist := w.Header().Get(name); ist != soll {
			t.Errorf("Kopfzeile %s: %q statt %q", name, ist, soll)
		}
	}
}

func TestZugang(t *testing.T) {
	a, h := prüfApp(t)
	mit := "?t=" + prüfToken
	for _, f := range []struct {
		name, methode, ziel, host, kopf string
		code                            int
	}{
		{"Seite ohne Kennwort", "GET", "/", prüfHost, "", 403},
		{"Seite, falsches Kennwort", "GET", "/?t=falsch", prüfHost, "", 403},
		{"Seite, Kennwort in der Adresse", "GET", "/" + mit, prüfHost, "", 200},
		{"Seite, Kennwort in der Kopfzeile", "GET", "/", prüfHost, prüfToken, 200},
		{"Seite über localhost", "GET", "/" + mit, "localhost:4711", "", 200},
		{"fremder Hostname (DNS-Rebinding)", "GET", "/" + mit, "boese.example:4711", "", 403},
		{"fremder Hostname mit Kopfzeile", "GET", "/daten", "boese.example:4711", prüfToken, 403},
		{"anderer Anschluss", "GET", "/" + mit, "127.0.0.1:80", "", 403},
		{"unbekannter Pfad", "GET", "/x" + mit, prüfHost, "", 404},
		{"Symbolbild", "GET", "/favicon.ico", prüfHost, "", 204},
		// Das Kennwort in der Adresse genügt nur für die Seite selbst und den Abschied – sonst könnte es jede fremde Website mitschicken.
		{"Seite per POST, Kennwort in der Adresse", "POST", "/" + mit, prüfHost, "", 403},
		{"Angaben lesen, Kennwort in der Adresse", "GET", "/daten" + mit, prüfHost, "", 403},
		{"Angaben schreiben, Kennwort in der Adresse", "POST", "/daten" + mit, prüfHost, "", 403},
		{"Speichern, Kennwort in der Adresse", "POST", "/speichern?n=fremd.pdf&t=" + prüfToken, prüfHost, "", 403},
		{"Vorhanden, Kennwort in der Adresse", "GET", "/vorhanden?n=a.pdf&t=" + prüfToken, prüfHost, "", 403},
		{"Ordner öffnen, Kennwort in der Adresse", "POST", "/ordner" + mit, prüfHost, "", 403},
		{"Ping, Kennwort in der Adresse", "POST", "/ping" + mit, prüfHost, "", 403},
		{"Angaben ohne Kennwort", "GET", "/daten", prüfHost, "", 403},
		{"Ping ohne Kennwort", "POST", "/ping", prüfHost, "", 403},
		{"Abschied ohne Kennwort", "POST", "/tschuess", prüfHost, "", 403},
		{"Angaben lesen, Kopfzeile", "GET", "/daten", prüfHost, prüfToken, 200},
		{"Vorhanden, Kopfzeile", "GET", "/vorhanden?n=a.pdf", prüfHost, prüfToken, 200},
		{"Ping, Kopfzeile", "POST", "/ping?f=eins", prüfHost, prüfToken, 204},
		{"Abschied, Kennwort in der Adresse", "POST", "/tschuess" + mit + "&f=eins", prüfHost, "", 204},
	} {
		if w := ruf(h, f.methode, f.ziel, f.host, f.kopf, []byte(`{"x":1}`)); w.Code != f.code {
			t.Errorf("%s: %d statt %d", f.name, w.Code, f.code)
		}
	}
	if liegt, _ := filepath.Glob(filepath.Join(a.ordner, "*")); len(liegt) != 0 {
		t.Errorf("abgewiesene Aufrufe haben Dateien abgelegt: %v", liegt)
	}
	if _, err := os.Stat(a.datenPfad); err == nil {
		t.Error("abgewiesene Aufrufe haben die Angaben geschrieben")
	}
}

func TestDateiname(t *testing.T) {
	for ein, aus := range map[string]string{
		"a.pdf": "a.pdf", `a<b>:c?.xml`: "a b c .xml", "  a   b .pdf. ": "a b .pdf", "...": "", "a\x00b\tc.pdf": "a b c.pdf",
		"17 - E-Rechnung ZUGFeRD Müller & Söhne Dezember - 17.pdf": "17 - E-Rechnung ZUGFeRD Müller & Söhne Dezember - 17.pdf",
	} {
		if ist := sicher(ein); ist != aus {
			t.Errorf("sicher(%q) = %q, erwartet %q", ein, ist, aus)
		}
	}
	for ein, aus := range map[string]string{
		"2026-001 - xrechnung - 2026-001.xml": "2026-001 - xrechnung - 2026-001.xml", "GROSS.PDF": "GROSS.PDF",
		"../../raus.pdf": "raus.pdf", "/etc/raus.pdf": "raus.pdf", "unter/ordner.xml": "ordner.xml", `..\..\raus.pdf`: "raus.pdf", `C:\raus.pdf`: "C raus.pdf",
		"a.pdf:b.xml": "a.pdf b.xml", "a.exe": "", "a.pdf.bat": "", ".pdf": "", "..pdf": "", "..": "", "": "", "daten.json": "", "a.html": "",
	} {
		if ist := dateiname(ein); ist != aus {
			t.Errorf("dateiname(%q) = %q, erwartet %q", ein, ist, aus)
		}
	}
}

func TestSpeichern(t *testing.T) {
	a, h := prüfApp(t)
	speichere := func(name string, rumpf []byte) map[string]any {
		t.Helper()
		return alsJSON(t, ruf(h, "POST", "/speichern?n="+url.QueryEscape(name), prüfHost, prüfToken, rumpf))
	}
	inhalt := []byte("%PDF-1.7\n\xe2\xe3\xcf\xd3 Müller")
	m := speichere("R 1.pdf", inhalt)
	if m["ok"] != true || m["name"] != "R 1.pdf" || m["ordner"] != a.ordner || m["fluechtig"] != false {
		t.Fatalf("Antwort: %v", m)
	}
	if ist, _ := os.ReadFile(filepath.Join(a.ordner, "R 1.pdf")); !bytes.Equal(ist, inhalt) {
		t.Error("Inhalt nicht bytegleich gespeichert")
	}
	if fi, err := os.Stat(filepath.Join(a.ordner, "R 1.pdf")); err == nil && runtime.GOOS != "windows" && fi.Mode().Perm() != 0o644 {
		t.Errorf("Rechnung mit Rechten %v", fi.Mode().Perm())
	}
	speichere("R 1.pdf", []byte("zweite Fassung"))
	if ist, _ := os.ReadFile(filepath.Join(a.ordner, "R 1.pdf")); string(ist) != "zweite Fassung" {
		t.Errorf("vorhandene Datei nicht ersetzt: %q", ist)
	}

	// Namen bleiben im Ordner „Rechnungen“; Gerätenamen von Windows (NUL, CON …) werden zu gewöhnlichen Dateien.
	for _, name := range []string{"../../raus.pdf", "/etc/raus2.pdf", `..\..\raus3.pdf`, "NUL.pdf", "CON.pdf", "COM1.xml", "LPT1 .pdf", "AUX.12 - Muster GmbH - AUX.12.pdf"} {
		m := speichere(name, []byte("x"))
		if m["ok"] != true {
			t.Errorf("%s: %v", name, m)
			continue
		}
		if runtime.GOOS != "windows" && m["name"] != sicher(filepath.Base(strings.ReplaceAll(name, `\`, "/"))) {
			t.Errorf("%s: unter dem Namen %q gespeichert", name, m["name"])
		}
		if ist, err := os.ReadFile(filepath.Join(a.ordner, m["name"].(string))); err != nil || string(ist) != "x" {
			t.Errorf("%s: liegt nicht als Datei im Ordner Rechnungen (%v)", name, err)
		}
	}
	if draussen, _ := filepath.Glob(filepath.Join(filepath.Dir(a.ordner), "*.pdf")); len(draussen) != 0 {
		t.Errorf("Dateien außerhalb des Ordners: %v", draussen)
	}

	for _, name := range []string{"a.exe", "a.pdf.bat", ".pdf", "", "daten.json", "a.html"} {
		if m := speichere(name, []byte("x")); m["ok"] != false || !strings.Contains(m["fehler"].(string), "Nur PDF- und XML-Dateien") {
			t.Errorf("%q hätte abgelehnt werden müssen: %v", name, m)
		}
	}
	if m := speichere("leer.pdf", nil); m["ok"] != false {
		t.Error("leere Datei angenommen")
	}
	if m := speichere("riesig.pdf", make([]byte, 32<<20+1)); m["ok"] != false {
		t.Error("Datei über 32 MB angenommen")
	}
	if w := ruf(h, "GET", "/speichern?n=a.pdf", prüfHost, prüfToken, nil); w.Code != 405 {
		t.Errorf("GET /speichern: %d", w.Code)
	}

	// Schreiben scheitert (unter dem Namen liegt ein Verzeichnis): Meldung mit Grund, nichts bleibt liegen.
	os.Mkdir(filepath.Join(a.ordner, "belegt.pdf"), 0o755)
	if m := speichere("belegt.pdf", []byte("x")); m["ok"] != false || !strings.HasPrefix(m["fehler"].(string), "belegt.pdf ließ sich nicht speichern – ist die Datei noch in einem anderen Programm geöffnet? (") {
		t.Errorf("Verzeichnis als Ziel: %v", m)
	}
	if r := reste(filepath.Dir(a.ordner)); len(r) != 0 {
		t.Errorf("Zwischendateien blieben liegen: %v", r)
	}

	// Der Ordner wurde bei laufender App gelöscht: Er wird wie beim Start neu angelegt.
	os.RemoveAll(a.ordner)
	if m := speichere("wieder.pdf", []byte("x")); m["ok"] != true {
		t.Errorf("Ordner fehlt: %v", m)
	}
	if _, err := os.Stat(filepath.Join(a.ordner, "wieder.pdf")); err != nil {
		t.Errorf("Ordner nicht neu angelegt: %v", err)
	}
	// An seiner Stelle liegt eine Datei: eigene Meldung statt „noch geöffnet?“.
	os.RemoveAll(a.ordner)
	os.WriteFile(a.ordner, []byte("kein Ordner"), 0o644)
	if m := speichere("a.pdf", []byte("x")); m["ok"] != false || !strings.HasPrefix(m["fehler"].(string), "Der Ordner "+a.ordner+" ist nicht mehr erreichbar (") {
		t.Errorf("Ordner nicht erreichbar: %v", m)
	}
}

func TestSpeichernFluechtig(t *testing.T) {
	a, h := prüfApp(t)
	a.fluechtig = true
	if m := alsJSON(t, ruf(h, "POST", "/speichern?n=a.pdf", prüfHost, prüfToken, []byte("x"))); m["ok"] != true || m["fluechtig"] != true {
		t.Errorf("flüchtiger Ordner wird der Seite nicht gemeldet: %v", m)
	}
}

func TestVorhanden(t *testing.T) {
	a, h := prüfApp(t)
	frage := func(namen ...string) string {
		q := url.Values{"n": namen}
		return strings.TrimSpace(ruf(h, "GET", "/vorhanden?"+q.Encode(), prüfHost, prüfToken, nil).Body.String())
	}
	if ist := frage("a.pdf", "a.xml"); ist != `{"ok":true,"vorhanden":[]}` {
		t.Errorf("leerer Ordner: %s", ist)
	}
	os.WriteFile(filepath.Join(a.ordner, "a.pdf"), []byte("x"), 0o644)
	os.WriteFile(filepath.Join(a.ordner, "notiz.txt"), []byte("x"), 0o644)
	os.WriteFile(a.datenPfad, []byte("{}"), 0o600)
	if ist := frage("a.pdf", "a.xml"); ist != `{"ok":true,"vorhanden":["a.pdf"]}` {
		t.Errorf("a.pdf vorhanden, a.xml nicht: %s", ist)
	}
	if ist := frage("notiz.txt", "../daten.json", "", ".."); ist != `{"ok":true,"vorhanden":[]}` {
		t.Errorf("fremde Endungen und Pfade: %s", ist)
	}
	if ist := frage("../../a.pdf"); ist != `{"ok":true,"vorhanden":["a.pdf"]}` { // derselbe Name, unter dem /speichern ablegen würde
		t.Errorf("Name wie beim Speichern bereinigt: %s", ist)
	}
	if ist := frage(); ist != `{"ok":true,"vorhanden":[]}` {
		t.Errorf("ohne Namen: %s", ist)
	}
}

func TestSchreibe(t *testing.T) {
	dir := t.TempDir()
	pfad := filepath.Join(dir, "datei.json")
	if err := schreibe(pfad, []byte("eins"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := schreibe(pfad, []byte("zwei"), 0o600); err != nil {
		t.Fatal(err)
	}
	if ist, _ := os.ReadFile(pfad); string(ist) != "zwei" {
		t.Errorf("nicht ersetzt: %q", ist)
	}
	// Das Schreiben scheitert schon an der Zwischendatei: Die bisherige Datei bleibt unversehrt.
	os.Mkdir(pfad+".neu", 0o755)
	if err := schreibe(pfad, []byte("drei"), 0o600); err == nil {
		t.Error("Fehler beim Schreiben nicht gemeldet")
	}
	if ist, _ := os.ReadFile(pfad); string(ist) != "zwei" {
		t.Errorf("bisherige Datei nach misslungenem Schreiben: %q", ist)
	}
	os.Remove(pfad + ".neu")
	// Das Austauschen scheitert (Ziel ist ein Verzeichnis): Fehler, keine Zwischendatei bleibt liegen.
	ziel := filepath.Join(dir, "verzeichnis")
	os.Mkdir(ziel, 0o755)
	if err := schreibe(ziel, []byte("x"), 0o600); err == nil {
		t.Error("Fehler beim Austauschen nicht gemeldet")
	}
	if err := schreibe(filepath.Join(dir, "fehlt", "datei.json"), []byte("x"), 0o600); err == nil {
		t.Error("fehlender Ordner nicht gemeldet")
	}
	if r := reste(dir); len(r) != 0 {
		t.Errorf("Zwischendateien blieben liegen: %v", r)
	}
}

func TestDaten(t *testing.T) {
	a, h := prüfApp(t)
	lies := func() *httptest.ResponseRecorder { return ruf(h, "GET", "/daten", prüfHost, prüfToken, nil) }
	sichere := func(rumpf string) *httptest.ResponseRecorder {
		return ruf(h, "POST", "/daten", prüfHost, prüfToken, []byte(rumpf))
	}
	if w := lies(); w.Code != 200 || strings.TrimSpace(w.Body.String()) != "{}" {
		t.Errorf("ohne Datei: %d %q", w.Code, w.Body.String())
	}
	angaben := `{"absender":{"name":"Müller & Söhne"},"letzte":"2026-001","empfaenger":[]}`
	if w := sichere(angaben); w.Code != 200 || alsJSON(t, w)["ok"] != true {
		t.Fatalf("POST /daten: %d %s", w.Code, w.Body.String())
	}
	if w := lies(); w.Body.String() != angaben {
		t.Errorf("gelesen: %q", w.Body.String())
	}
	if fi, err := os.Stat(a.datenPfad); err == nil && runtime.GOOS != "windows" && fi.Mode().Perm() != 0o600 {
		t.Errorf("daten.json mit Rechten %v", fi.Mode().Perm())
	}
	if w := sichere(`{kaputt`); w.Code != 400 {
		t.Errorf("ungültige Angaben: %d", w.Code)
	}
	if w := sichere(`{"zu":"` + strings.Repeat("x", 1<<20) + `"}`); w.Code != 400 {
		t.Errorf("Angaben über 1 MB: %d", w.Code)
	}
	if ist, _ := os.ReadFile(a.datenPfad); string(ist) != angaben {
		t.Error("abgewiesene Angaben haben die gespeicherten überschrieben")
	}

	// Leere Datei gilt als „noch nichts gemerkt“.
	os.WriteFile(a.datenPfad, nil, 0o600)
	if w := lies(); w.Code != 200 || strings.TrimSpace(w.Body.String()) != "{}" {
		t.Errorf("leere Datei: %d %q", w.Code, w.Body.String())
	}
	sichere(angaben)
	if _, err := os.Stat(a.datenPfad + ".defekt"); err == nil {
		t.Error("leere Datei wurde als beschädigt aufgehoben")
	}

	// Beschädigte Datei: Die App sagt es der Seite (statt „leer“ zu liefern) und hebt die Datei beim nächsten Schreiben auf.
	beschädigt := angaben[:len(angaben)-25]
	os.WriteFile(a.datenPfad, []byte(beschädigt), 0o600)
	if w := lies(); w.Code != 500 {
		t.Errorf("beschädigte Datei: %d %q", w.Code, w.Body.String())
	}
	if ist, _ := os.ReadFile(a.datenPfad); string(ist) != beschädigt {
		t.Error("Lesen hat die beschädigte Datei verändert")
	}
	neu := `{"absender":{"name":"M"},"letzte":"","empfaenger":[]}`
	if w := sichere(neu); alsJSON(t, w)["ok"] != true {
		t.Errorf("Schreiben über beschädigte Datei: %s", w.Body.String())
	}
	if ist, _ := os.ReadFile(a.datenPfad + ".defekt"); string(ist) != beschädigt {
		t.Errorf("beschädigte Datei nicht als daten.json.defekt aufgehoben: %q", ist)
	}
	if w := lies(); w.Code != 200 || w.Body.String() != neu {
		t.Errorf("nach dem Schreiben: %d %q", w.Code, w.Body.String())
	}

	// Nicht lesbar und nicht schreibbar (an der Stelle der Datei liegt ein Verzeichnis): beides wird gemeldet.
	os.Remove(a.datenPfad)
	os.Mkdir(a.datenPfad, 0o755)
	if w := lies(); w.Code != 500 {
		t.Errorf("Verzeichnis statt Datei, lesen: %d", w.Code)
	}
	if m := alsJSON(t, sichere(neu)); m["ok"] != false || m["fehler"] == "" {
		t.Errorf("Verzeichnis statt Datei, schreiben: %v", m)
	}
	if r := reste(filepath.Dir(a.datenPfad)); len(r) != 0 {
		t.Errorf("Zwischendateien blieben liegen: %v", r)
	}
}

// takte zählt den Wächter n Sekunden weiter – ohne zu warten – und meldet, in welcher Sekunde die App enden soll (0: gar nicht).
func takte(w *waechter, n int) int {
	for i := 1; i <= n; i++ {
		if w.takt() {
			return i
		}
	}
	return 0
}

func TestWaechter(t *testing.T) {
	// Ohne jedes Lebenszeichen: Ende nach 15 Minuten. Gezählt werden wache Sekunden, nicht die Uhr –
	// nach dem Ruhezustand des Rechners fehlen dem Wächter deshalb keine 15 Minuten.
	if ende := takte(neuerWaechter(), 2000); ende != 901 {
		t.Errorf("ohne Lebenszeichen: Ende in Sekunde %d, erwartet 901", ende)
	}
	w := neuerWaechter()
	takte(w, 900)
	w.lebt("")
	if ende := takte(w, 2000); ende != 901 {
		t.Errorf("nach einem Lebenszeichen: Ende in Sekunde %d, erwartet 901", ende)
	}

	// Fenster geschlossen: Ende nach gut 4 Sekunden (in der 5. gezählten Sekunde) – genug Zeit für das Neuladen der Seite.
	w = neuerWaechter()
	w.lebt("")
	w.tschuess("")
	if ende := takte(w, 100); ende != 5 {
		t.Errorf("nach dem Abschied: Ende in Sekunde %d, erwartet 5", ende)
	}
	// Neu laden: Der Abschied der alten Seite trifft nach dem Abruf der neuen ein, ihr Ping hebt ihn auf.
	w = neuerWaechter()
	w.lebt("alt")
	w.lebt("")
	w.tschuess("alt")
	takte(w, 4)
	w.lebt("neu")
	if ende := takte(w, 100); ende != 0 {
		t.Errorf("Neuladen: Ende in Sekunde %d", ende)
	}
	w.tschuess("neu")
	if ende := takte(w, 100); ende != 5 {
		t.Errorf("Fenster nach dem Neuladen geschlossen: Ende in Sekunde %d", ende)
	}

	// Zwei Fenster: Schließt eines, läuft die App weiter, auch wenn das andere (im Hintergrund gedrosselt) nur jede Minute pingt.
	w = neuerWaechter()
	w.lebt("eins")
	w.lebt("zwei")
	takte(w, 5)
	w.tschuess("zwei")
	if ende := takte(w, 55); ende != 0 {
		t.Errorf("zweites Fenster geschlossen, erstes offen: Ende in Sekunde %d", ende)
	}
	w.lebt("eins")
	if ende := takte(w, 60); ende != 0 {
		t.Errorf("erstes Fenster pingt weiter: Ende in Sekunde %d", ende)
	}
	w.tschuess("eins")
	if ende := takte(w, 100); ende != 5 {
		t.Errorf("letztes Fenster geschlossen: Ende in Sekunde %d, erwartet 5", ende)
	}

	// Ein Fenster verschwindet ohne Abschied (Absturz): Es gilt noch 150 Sekunden als offen, dann zählt der Abschied des anderen.
	w = neuerWaechter()
	w.lebt("eins")
	for i := 0; i < 4; i++ {
		w.lebt("zwei")
		takte(w, 5)
	}
	w.tschuess("zwei")
	if ende := takte(w, 1000); ende != 130 { // 150 Sekunden nach seinem letzten Ping, davon sind 20 schon vergangen
		t.Errorf("Fenster ohne Abschied verschwunden: Ende %d Sekunden nach dem Abschied des anderen, erwartet 130", ende)
	}

	// Seite ohne Fenster-Kennung: wie bisher – ein Abschied beendet, ein Lebenszeichen hebt ihn auf.
	w = neuerWaechter()
	w.lebt("")
	w.tschuess("")
	takte(w, 2)
	w.lebt("")
	if ende := takte(w, 100); ende != 0 {
		t.Errorf("Lebenszeichen nach dem Abschied: Ende in Sekunde %d", ende)
	}
}

func TestLebenszeichenDerSeite(t *testing.T) {
	a, h := prüfApp(t)
	mit := "?t=" + prüfToken
	ruf(h, "GET", "/"+mit, prüfHost, "", nil)
	if !a.besucht.Load() {
		t.Error("Abruf der Seite nicht vermerkt")
	}
	ruf(h, "POST", "/ping?f=eins", prüfHost, prüfToken, nil)
	ruf(h, "POST", "/ping?f=zwei", prüfHost, prüfToken, nil)
	ruf(h, "POST", "/tschuess"+mit+"&f=zwei", prüfHost, "", nil)
	if ende := takte(a.wacht, 100); ende != 0 {
		t.Errorf("ein Fenster geschlossen, eines offen: Ende in Sekunde %d", ende)
	}
	ruf(h, "POST", "/tschuess?t=falsch&f=eins", prüfHost, "", nil) // falsches Kennwort: wirkungslos
	ruf(h, "POST", "/ping?t=falsch&f=eins", prüfHost, "", nil)
	if ende := takte(a.wacht, 40); ende != 0 {
		t.Errorf("Abschied mit falschem Kennwort: Ende in Sekunde %d", ende)
	}
	ruf(h, "POST", "/tschuess"+mit+"&f=eins", prüfHost, "", nil)
	if ende := takte(a.wacht, 100); ende != 5 {
		t.Errorf("letztes Fenster geschlossen: Ende in Sekunde %d, erwartet 5", ende)
	}
	// Speichern zählt als Lebenszeichen und hebt einen Abschied auf (Neuladen kurz vor dem Speichern).
	ruf(h, "POST", "/tschuess"+mit, prüfHost, "", nil)
	ruf(h, "POST", "/speichern?n=a.pdf", prüfHost, prüfToken, []byte("x"))
	if ende := takte(a.wacht, 100); ende != 0 {
		t.Errorf("Speichern nach dem Abschied: Ende in Sekunde %d", ende)
	}
}

func TestOrdnerwahl(t *testing.T) {
	blockiere := func(dir string) string { // an der Stelle von „Rechnungen“ liegt eine Datei
		os.MkdirAll(dir, 0o755)
		os.WriteFile(filepath.Join(dir, "Rechnungen"), []byte("keine Mappe"), 0o644)
		return dir
	}
	neu := func(teile ...string) string {
		dir := filepath.Join(teile...)
		os.MkdirAll(dir, 0o755)
		return dir
	}
	w := t.TempDir()
	if e, err := filepath.EvalSymlinks(w); err == nil {
		w = e
	}
	for _, f := range []struct {
		name, wunsch, app, heim, temp, soll string
		fluechtig                           bool
	}{
		{"App in festem Ordner", "", neu(w, "n1", "fest"), neu(w, "n1", "heim"), neu(w, "n1", "tmp"), filepath.Join(w, "n1", "fest", "Rechnungen"), false},
		{"App im temporären Ordner (aus ZIP gestartet)", "", neu(w, "n2", "tmp", "Temp1_E-Rechnung.zip"), neu(w, "n2", "heim"), neu(w, "n2", "tmp"), filepath.Join(w, "n2", "heim", "Rechnungen"), false},
		{"App im temporären Ordner, Benutzerordner gesperrt", "", neu(w, "n3", "tmp", "zip"), blockiere(filepath.Join(w, "n3", "heim")), neu(w, "n3", "tmp"), filepath.Join(w, "n3", "tmp", "zip", "Rechnungen"), true},
		{"nur der temporäre Ordner beschreibbar", "", blockiere(filepath.Join(w, "n4", "fest")), blockiere(filepath.Join(w, "n4", "heim")), neu(w, "n4", "tmp"), filepath.Join(w, "n4", "tmp", "Rechnungen"), true},
		{"ausdrücklicher Wunsch im temporären Ordner", filepath.Join(w, "n5", "tmp", "wunsch"), neu(w, "n5", "fest"), neu(w, "n5", "heim"), neu(w, "n5", "tmp"), filepath.Join(w, "n5", "tmp", "wunsch"), false},
		{"Namensvetter des temporären Ordners", "", neu(w, "n7", "tmp2", "app"), neu(w, "n7", "heim"), neu(w, "n7", "tmp"), filepath.Join(w, "n7", "tmp2", "app", "Rechnungen"), false},
		{"Wunsch nicht beschreibbar, Rückfall in den temporären Ordner", filepath.Join(blockiere(filepath.Join(w, "n8", "wunsch")), "Rechnungen"), blockiere(filepath.Join(w, "n8", "fest")), "", neu(w, "n8", "tmp"), filepath.Join(w, "n8", "tmp", "Rechnungen"), true},
	} {
		ordner, fluechtig := waehleOrdner(f.wunsch, f.app, f.heim, f.temp)
		if ordner != f.soll || fluechtig != f.fluechtig {
			t.Errorf("%s: %q (flüchtig %v), erwartet %q (flüchtig %v)", f.name, ordner, fluechtig, f.soll, f.fluechtig)
		}
		if liegt, _ := filepath.Glob(filepath.Join(ordner, "*")); len(liegt) != 0 {
			t.Errorf("%s: Schreibprobe blieb liegen: %v", f.name, liegt)
		}
	}
	// App-Pfad über eine Verknüpfung in den temporären Ordner: wird trotzdem als temporär erkannt.
	echt, verweis := neu(w, "n6", "echt", "tmp", "zip"), filepath.Join(w, "n6", "verweis")
	if err := os.Symlink(echt, verweis); err == nil {
		if ordner, fluechtig := waehleOrdner("", verweis, neu(w, "n6", "heim"), filepath.Join(w, "n6", "echt", "tmp")); ordner != filepath.Join(w, "n6", "heim", "Rechnungen") || fluechtig {
			t.Errorf("App über Verknüpfung im temporären Ordner: %q (flüchtig %v)", ordner, fluechtig)
		}
	}

	for _, f := range []struct {
		pfad, basis string
		soll        bool
	}{
		{filepath.Join(w, "n1", "tmp"), filepath.Join(w, "n1", "tmp"), true},
		{filepath.Join(w, "n2", "tmp", "Temp1_E-Rechnung.zip"), filepath.Join(w, "n2", "tmp"), true},
		{filepath.Join(w, "n7", "tmp2", "app"), filepath.Join(w, "n7", "tmp"), false},
		{filepath.Join(w, "n1"), filepath.Join(w, "n1", "tmp"), false},
		{filepath.Join(w, "n1", "heim"), filepath.Join(w, "n1", "tmp"), false},
	} {
		if ist := unterhalb(f.pfad, f.basis); ist != f.soll {
			t.Errorf("unterhalb(%q, %q) = %v", f.pfad, f.basis, ist)
		}
	}
	if ist := datenOrt(filepath.Join(w, "d.json"), filepath.Join(w, "n1")); ist != filepath.Join(w, "d.json") {
		t.Errorf("datenOrt = %q", ist)
	}
}
