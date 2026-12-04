package main

// E-Rechnung-Formular als Windows-App: zeigt die eingebettete HTML-Seite im Browser dieses Rechners.
// Die Rechnung (PDF/A-3 mit eingebetteter XML) erzeugt die Seite selbst; die App legt die Dateien im Ordner
// „Rechnungen“ ab und merkt sich die eigenen Angaben. Keine Internetverbindung, nur 127.0.0.1.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	seite "e-rechnung-formular"
)

var (
	verboten = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]+`)
	leerRe   = regexp.MustCompile(`\s+`)
)

func sicher(s string) string {
	return strings.Trim(leerRe.ReplaceAllString(verboten.ReplaceAllString(s, " "), " "), " .")
}

// dateiname macht aus dem Namenswunsch der Seite einen Namen, der im Ordner „Rechnungen“ bleibt; leer bei anderen Dateitypen.
func dateiname(wunsch string) string {
	name := sicher(filepath.Base(wunsch))
	switch strings.ToLower(filepath.Ext(name)) {
	case ".pdf", ".xml", ".docx", ".xlsx":
	default:
		return ""
	}
	if !filepath.IsLocal(name) { // Windows-Gerätenamen (NUL, CON, COM1 …, je nach Windows auch mit Endung): als Datei ablegen, nicht ans Gerät schreiben
		name = "_" + name
	}
	return name
}

// grund nennt den kurzen Systemgrund eines Dateifehlers, ohne den langen Pfad.
func grund(err error) string {
	var pe *fs.PathError
	if errors.As(err, &pe) {
		return pe.Err.Error()
	}
	var le *os.LinkError
	if errors.As(err, &le) {
		return le.Err.Error()
	}
	return err.Error()
}

// schreibe legt die Datei erst vollständig unter einem Zwischennamen ab und tauscht sie dann gegen die bisherige aus.
// Misslingt das Schreiben (Platte voll, Absturz), bleibt die bisherige Datei unversehrt.
func schreibe(pfad string, roh []byte, modus os.FileMode, ersetzen bool) error {
	// O_EXCL schützt auch vor vorhandenen Verknüpfungen. OpenFile wendet die
	// Benutzer-umask auf den endgültigen Modus an.
	var zufall [16]byte
	if _, err := rand.Read(zufall[:]); err != nil {
		return err
	}
	neu := filepath.Join(filepath.Dir(pfad), ".e-rechnung-"+hex.EncodeToString(zufall[:])+".neu")
	f, err := os.OpenFile(neu, os.O_WRONLY|os.O_CREATE|os.O_EXCL, modus)
	if err != nil {
		return err
	}
	defer os.Remove(neu)
	_, err = f.Write(roh)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil {
		for versuch := 0; ; versuch++ { // Windows: Virenscanner halten neue Dateien manchmal kurz fest
			if ersetzen {
				err = os.Rename(neu, pfad)
			} else {
				err = veroeffentlicheNeu(neu, pfad)
			}
			if err == nil || errors.Is(err, fs.ErrExist) || versuch == 4 {
				break
			}
			time.Sleep(50 * time.Millisecond)
		}
	}
	return err
}

// Der Desktop wird vom Betriebssystem aufgelöst (auch bei OneDrive oder Umleitung).
// Erst beim ersten Speichern entsteht der Unterordner.
func standardOrdner() (string, bool) {
	if desk := desktopPfad(); desk != "" {
		return filepath.Join(desk, "Rechnungen"), false
	}
	if heim, err := os.UserHomeDir(); err == nil {
		return filepath.Join(heim, "Rechnungen"), false
	}
	dir, _ := privaterTempOrdner()
	return dir, true
}

func ausgabeOrdner(wunsch, datenPfad, standard string, fluechtig bool) (string, bool) {
	if wunsch != "" {
		if abs, err := filepath.Abs(wunsch); err == nil {
			return abs, false
		}
		return wunsch, false
	}
	roh, err := os.ReadFile(datenPfad + ".ordner")
	if err == nil && filepath.IsAbs(string(roh)) {
		return string(roh), false
	}
	return standard, fluechtig
}

// Datei für die gemerkten Angaben: im Benutzerprofil (Windows: %AppData%\E-Rechnung-Formular), ersatzweise im Ausgabeordner.
func datenOrt(wunsch, ordner string) string {
	if wunsch != "" {
		return wunsch
	}
	if cfg, err := os.UserConfigDir(); err == nil {
		dir := filepath.Join(cfg, "E-Rechnung-Formular")
		if os.MkdirAll(dir, 0o755) == nil {
			return filepath.Join(dir, "daten.json")
		}
	}
	_ = os.MkdirAll(ordner, 0o755)
	return filepath.Join(ordner, "daten.json")
}

// Fristen des Wächters in Sekunden.
const (
	abschiedsfrist = 4       // nach dem Schließen des letzten Fensters; muss länger sein als der Ping-Takt der Seite, sonst beendet Neuladen die App
	fensterfrist   = 150     // so lange gilt ein Fenster ohne Ping noch als offen: Hintergrund-Tabs pingen gedrosselt nur etwa einmal je Minute
	ruhefrist      = 15 * 60 // ohne jedes Lebenszeichen
)

// waechter entscheidet, wann die App endet: wenn das letzte Fenster geschlossen wurde oder sich lange niemand meldet.
// Er zählt die Sekunden selbst, statt die Uhr zu lesen – Ruhezustand und Uhrzeitsprünge zählen so nicht mit.
type waechter struct {
	mu       sync.Mutex
	stille   int            // Sekunden ohne Lebenszeichen
	abschied int            // Sekunden seit dem letzten Abschied; -1: keiner offen
	fenster  map[string]int // offene Fenster der Seite: Kennung → Sekunden seit dem letzten Ping
}

func neuerWaechter() *waechter { return &waechter{abschied: -1, fenster: map[string]int{}} }

// lebt vermerkt ein Lebenszeichen; f ist die Kennung des Fensters (leer, wenn die Seite keine mitschickt).
func (w *waechter) lebt(f string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.stille, w.abschied = 0, -1
	if f != "" {
		w.fenster[f] = 0
	}
}

// tschuess vermerkt, dass ein Fenster geschlossen wurde.
func (w *waechter) tschuess(f string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	delete(w.fenster, f)
	w.abschied = 0
}

// takt zählt eine Sekunde weiter und meldet, ob die App jetzt enden soll.
// Nach einem Abschied läuft sie weiter, solange sich ein anderes Fenster vor Kurzem gemeldet hat.
func (w *waechter) takt() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.stille++
	if w.abschied >= 0 {
		w.abschied++
	}
	for f := range w.fenster {
		if w.fenster[f]++; w.fenster[f] >= fensterfrist {
			delete(w.fenster, f)
		}
	}
	return (w.abschied > abschiedsfrist && len(w.fenster) == 0) || w.stille > ruhefrist
}

// app bündelt, was die Seite von der App braucht; main() und die Tests bauen sie gleich auf.
type app struct {
	ordner, datenPfad, token string
	fluechtig                bool // der Ordner für die Rechnungen liegt im temporären Ordner
	port                     int
	mu                       sync.Mutex // ein Dateizugriff nach dem anderen
	wacht                    *waechter
	besucht                  atomic.Bool
	ordnerDialog             func(string, bool) (string, error)
	dialogMu                 sync.Mutex
	festesZiel               bool            // -out: der Skriptaufruf verlangt genau diesen Pfad
	aktiverOrdner            string          // zuletzt auf Kollisionen geprüfter Ordner
	tempOrdner               string          // privater letzter Ausweg für diese Sitzung
	gespeichertIn            map[string]bool // nur tatsächlich verwendete Ordner im Explorer öffnen
}

func neueApp(ordner, datenPfad, token string, port int) *app {
	return &app{ordner: ordner, datenPfad: datenPfad, token: token, port: port, wacht: neuerWaechter(), ordnerDialog: ordnerWaehlen, aktiverOrdner: ordner, gespeichertIn: make(map[string]bool)}
}

// Eine neue, zufällig benannte Probe kann keine bereits vorhandene Datei ersetzen.
func pruefeOrdner(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".e-rechnung-*")
	if err != nil {
		return err
	}
	_, err = f.Write([]byte{0})
	if e := f.Close(); err == nil {
		err = e
	}
	if e := os.Remove(f.Name()); err == nil {
		err = e
	}
	return err
}

// Vor dem Bestätigen vorhandener Dateien wird der wirkliche Speicherort festgelegt.
// Der gespeicherte Ordnerwunsch bleibt erhalten und wird bei der nächsten Rechnung erneut geprüft.
func (a *app) waehleSchreibziel() (string, error) {
	err := pruefeOrdner(a.ordner)
	if err == nil {
		return a.ordner, nil
	}
	if a.festesZiel {
		return "", err
	}
	if heim, e := os.UserHomeDir(); e == nil {
		dir := filepath.Join(heim, "Rechnungen")
		if dir != a.ordner && pruefeOrdner(dir) == nil {
			return dir, nil
		}
	}
	if a.tempOrdner == "" {
		a.tempOrdner, err = privaterTempOrdner()
		if err != nil {
			return "", err
		}
	}
	return a.tempOrdner, pruefeOrdner(a.tempOrdner)
}

// erlaubt lässt nur die eigene Seite zu: richtige Adresse (kein fremder Hostname) und das Kennwort dieser Sitzung.
// Das Kennwort gilt in der Adresse (?t=) nur für den Aufruf der Seite und den Abschied (sendBeacon kann keine Kopfzeile setzen).
// Alles andere verlangt die Kopfzeile X-Token: Die kann eine fremde Website nicht ohne Vorabprüfung senden, und die scheitert hier.
func (a *app) erlaubt(w http.ResponseWriter, r *http.Request) bool {
	if r.Host != fmt.Sprintf("127.0.0.1:%d", a.port) && r.Host != fmt.Sprintf("localhost:%d", a.port) {
		http.Error(w, "nicht erlaubt", http.StatusForbidden)
		return false
	}
	t := r.Header.Get("X-Token")
	if t == "" && ((r.URL.Path == "/" && r.Method == http.MethodGet) || r.URL.Path == "/tschuess") {
		t = r.URL.Query().Get("t")
	}
	if t != a.token {
		http.Error(w, "nicht erlaubt", http.StatusForbidden)
		return false
	}
	return true
}

func antwort(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(v)
}

// handler liefert alles, was die Seite aufruft; ohne Netz prüfbar (net/http/httptest).
func (a *app) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/favicon.ico" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		if !a.erlaubt(w, r) {
			return
		}
		a.wacht.lebt("")
		a.besucht.Store(true)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'") // keine fremde Seite darf das Formular in einen Rahmen einbetten
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		anfang, ende, _ := strings.Cut(seite.HTML, "@@APP_TOKEN@@")
		io.WriteString(w, anfang)
		io.WriteString(w, a.token)
		io.WriteString(w, ende)
	})
	mux.HandleFunc("/daten", func(w http.ResponseWriter, r *http.Request) {
		if !a.erlaubt(w, r) {
			return
		}
		if r.Method == http.MethodPost {
			roh, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
			if err != nil || !json.Valid(roh) {
				http.Error(w, "keine gültigen Angaben", http.StatusBadRequest)
				return
			}
			a.mu.Lock()
			defer a.mu.Unlock()
			if alt, err := os.ReadFile(a.datenPfad); err == nil && len(alt) > 0 && !json.Valid(alt) {
				os.Rename(a.datenPfad, a.datenPfad+".defekt") // beschädigte Angaben aufheben statt sie zu überschreiben
			}
			if err := schreibe(a.datenPfad, roh, 0o600, true); err != nil {
				antwort(w, map[string]any{"ok": false, "fehler": err.Error()})
				return
			}
			antwort(w, map[string]any{"ok": true})
			return
		}
		a.mu.Lock()
		roh, err := os.ReadFile(a.datenPfad)
		a.mu.Unlock()
		if (err != nil && !os.IsNotExist(err)) || (err == nil && len(roh) > 0 && !json.Valid(roh)) {
			http.Error(w, "Angaben nicht lesbar", http.StatusInternalServerError) // nicht lesbar ist nicht dasselbe wie leer: Die Seite kann es dann sagen
			return
		}
		if err != nil || len(roh) == 0 {
			roh = []byte("{}")
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(roh)
	})
	mux.HandleFunc("/speichern", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "nur POST", http.StatusMethodNotAllowed)
			return
		}
		if !a.erlaubt(w, r) {
			return
		}
		a.wacht.lebt("")
		name := dateiname(r.URL.Query().Get("n"))
		if name == "" {
			antwort(w, map[string]any{"ok": false, "fehler": "Nur PDF-, XML-, DOCX- und XLSX-Dateien werden gespeichert."})
			return
		}
		roh, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<20))
		if err != nil || len(roh) == 0 {
			antwort(w, map[string]any{"ok": false, "fehler": "Die Datei ist leer oder zu groß."})
			return
		}
		a.mu.Lock()
		defer a.mu.Unlock()
		ziel := r.URL.Query().Get("ziel")
		if ziel == "" { // bestehende Clients ohne Ordnerprüfung bleiben beim gewählten Ordner
			ziel = a.ordner
		} else if ziel != a.aktiverOrdner {
			antwort(w, map[string]any{"ok": false, "fehler": "Der Speicherordner wurde geändert. Bitte erneut speichern.", "code": "directory-changed"})
			return
		}
		if err := os.MkdirAll(ziel, 0o700); err != nil {
			antwort(w, map[string]any{"ok": false, "fehler": "Der Ordner " + ziel + " ist nicht mehr erreichbar (" + grund(err) + ")."})
			return
		}
		vorgabe := r.URL.Query().Get("ersetzen")
		endung := strings.ToLower(filepath.Ext(name))
		altformat := endung == ".pdf" || endung == ".xml" // v1.2 kannte nur PDF/XML und keinen Ersetzen-Parameter
		ersetzen := vorgabe == "1" || (altformat && vorgabe == "" && ziel == a.ordner)
		if err := schreibe(filepath.Join(ziel, name), roh, 0o644, ersetzen); err != nil {
			if !ersetzen && errors.Is(err, fs.ErrExist) {
				antwort(w, map[string]any{"ok": false, "fehler": "Die Datei existiert bereits: " + name, "code": "exists"})
				return
			}
			antwort(w, map[string]any{"ok": false, "fehler": name + " ließ sich nicht speichern – ist die Datei noch in einem anderen Programm geöffnet? (" + grund(err) + ")"})
			return
		}
		a.gespeichertIn[ziel] = true
		antwort(w, map[string]any{"ok": true, "ordner": ziel, "name": name, "fluechtig": ziel == a.tempOrdner || (ziel == a.ordner && a.fluechtig), "ausweich": ziel != a.ordner})
	})
	mux.HandleFunc("/vorhanden", func(w http.ResponseWriter, r *http.Request) { // welche dieser Dateien liegen schon im Ordner? Die Seite fragt nach, bevor sie etwas ersetzt
		if !a.erlaubt(w, r) {
			return
		}
		a.mu.Lock()
		defer a.mu.Unlock()
		ziel, err := a.waehleSchreibziel()
		if err != nil {
			antwort(w, map[string]any{"ok": false, "code": "directory-unavailable", "fehler": "Kein beschreibbarer Speicherordner verfügbar (" + grund(err) + ")."})
			return
		}
		da := []string{}
		for _, n := range r.URL.Query()["n"] {
			if name := dateiname(n); name != "" {
				if _, err := os.Lstat(filepath.Join(ziel, name)); err == nil {
					da = append(da, name)
				} else if !errors.Is(err, fs.ErrNotExist) {
					antwort(w, map[string]any{"ok": false, "code": "directory-unavailable", "fehler": "Dateien in " + ziel + " sind nicht lesbar (" + grund(err) + ")."})
					return
				}
			}
		}
		a.aktiverOrdner = ziel
		antwort(w, map[string]any{"ok": true, "vorhanden": da, "ordner": ziel, "ausweich": ziel != a.ordner})
	})
	mux.HandleFunc("/zielordner", a.zielordner)
	mux.HandleFunc("/ordner", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && a.erlaubt(w, r) {
			a.mu.Lock()
			ordner := r.URL.Query().Get("ziel")
			if ordner == "" {
				ordner = a.aktiverOrdner
			}
			erlaubterOrdner := a.gespeichertIn[ordner] || ordner == a.ordner
			a.mu.Unlock()
			if info, err := os.Stat(ordner); !erlaubterOrdner || err != nil || !info.IsDir() {
				http.Error(w, "Ordner nicht verfügbar", http.StatusBadRequest)
				return
			}
			oeffne(ordner)
			antwort(w, map[string]any{"ok": true})
		}
	})
	mux.HandleFunc("/ping", func(w http.ResponseWriter, r *http.Request) {
		if a.erlaubt(w, r) {
			a.wacht.lebt(r.URL.Query().Get("f"))
			w.WriteHeader(http.StatusNoContent)
		}
	})
	mux.HandleFunc("/tschuess", func(w http.ResponseWriter, r *http.Request) {
		if a.erlaubt(w, r) {
			a.wacht.tschuess(r.URL.Query().Get("f"))
			w.WriteHeader(http.StatusNoContent)
		}
	})
	return mux
}

// Der Browser darf nur einen nativen Dialog öffnen. Beliebige Pfade aus HTTP-Anfragen
// werden nie als neuer Speicherort übernommen.
func (a *app) zielordner(w http.ResponseWriter, r *http.Request) {
	if !a.erlaubt(w, r) {
		return
	}
	switch r.Method {
	case http.MethodGet:
		a.mu.Lock()
		defer a.mu.Unlock()
		antwort(w, map[string]any{"ok": true, "ordner": a.ordner})
	case http.MethodPost:
		a.dialogMu.Lock()
		defer a.dialogMu.Unlock()
		a.mu.Lock()
		start := a.ordner
		a.mu.Unlock()
		ordner, err := a.ordnerDialog(start, r.URL.Query().Get("lang") == "en")
		if err != nil {
			antwort(w, map[string]any{"ok": false, "fehler": err.Error()})
			return
		}
		if ordner == "" {
			antwort(w, map[string]any{"ok": true, "ordner": start, "abgebrochen": true})
			return
		}
		info, err := os.Stat(ordner)
		if !filepath.IsAbs(ordner) || err != nil || !info.IsDir() {
			antwort(w, map[string]any{"ok": false, "fehler": "Der gewählte Ordner ist nicht erreichbar.", "code": "directory-unavailable"})
			return
		}

		a.mu.Lock()
		defer a.mu.Unlock()
		if err := schreibe(a.datenPfad+".ordner", []byte(ordner), 0o600, true); err != nil {
			antwort(w, map[string]any{"ok": false, "fehler": err.Error()})
			return
		}
		a.ordner, a.aktiverOrdner = ordner, ordner
		a.fluechtig, a.festesZiel = false, false
		antwort(w, map[string]any{"ok": true, "ordner": ordner})
	default:
		http.Error(w, "nur GET oder POST", http.StatusMethodNotAllowed)
	}
}

func main() {
	wunschOrdner := flag.String("out", "", "Ordner für die Rechnungen")
	wunschDaten := flag.String("daten", "", "Datei für die gemerkten Angaben")
	flag.Parse()
	standard, fluechtig := standardOrdner()
	if standard == "" {
		if *wunschOrdner == "" {
			fehlermeldung("Die App findet keinen verfügbaren Speicherordner. Bitte mit -out ORDNER starten.")
			os.Exit(1)
		}
		standard = *wunschOrdner
	}
	datenPfad := datenOrt(*wunschDaten, standard)
	ordner, fluechtig := ausgabeOrdner(*wunschOrdner, datenPfad, standard, fluechtig)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fehlermeldung("Die App kann auf diesem Rechner keinen lokalen Anschluss öffnen: " + err.Error())
		os.Exit(1)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	tb := make([]byte, 16)
	rand.Read(tb)
	token := hex.EncodeToString(tb)
	adresse := fmt.Sprintf("http://127.0.0.1:%d/?t=%s", port, token)
	a := neueApp(ordner, datenPfad, token, port)
	a.fluechtig = fluechtig
	a.festesZiel = *wunschOrdner != ""

	go func() { // beenden, wenn das letzte Fenster geschlossen wurde oder sich lange niemand meldet
		for {
			time.Sleep(time.Second)
			if a.wacht.takt() {
				os.Exit(0)
			}
		}
	}()
	fmt.Println("E-Rechnung-Formular läuft:", adresse)
	fmt.Println("Rechnungen:", ordner)
	fmt.Println("Angaben:", datenPfad)
	go func() { // Formular im Standardbrowser zeigen – genau einmal: ein zweiter Aufruf ergäbe bei langsamem Browserstart zwei Tabs; meldet sich keiner, Hinweis mit der Adresse
		oeffne(adresse)
		for i := 0; i < 30; i++ {
			time.Sleep(time.Second)
			if a.besucht.Load() {
				return
			}
		}
		fehlermeldung("Das Formular hat sich nicht von selbst geöffnet.\n\nBitte diese Adresse in den Browser eingeben:\n\n" + adresse +
			"\n\nDie App läuft weiter, bis das Formular geschlossen wird.")
	}()
	srv := &http.Server{Handler: a.handler(), ReadHeaderTimeout: 10 * time.Second}
	if err := srv.Serve(ln); err != nil {
		fehlermeldung("Die App wurde unerwartet beendet: " + err.Error())
	}
}
