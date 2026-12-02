package main

// E-Rechnung-Formular als Windows-App: zeigt die eingebettete HTML-Seite im Browser dieses Rechners.
// Die Rechnung (PDF/A-3 mit eingebetteter XML) erzeugt die Seite selbst; die App legt die Dateien im Ordner
// „Rechnungen“ ab und merkt sich die eigenen Angaben. Keine Internetverbindung, nur 127.0.0.1.

import (
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Die Seite liegt nur einmal im Repository: docs/index.html. „go generate“ holt sie als seite.html hierher.
//
//go:generate go run seite_holen.go

//go:embed seite.html
var seite string

var (
	verboten = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]+`)
	leerRe   = regexp.MustCompile(`\s+`)
)

func sicher(s string) string {
	return strings.Trim(leerRe.ReplaceAllString(verboten.ReplaceAllString(s, " "), " "), " .")
}

// Ordner für die Rechnungen: neben der App, sonst im Benutzerordner, zuletzt im temporären Ordner.
func ausgabeOrdner(wunsch string) string {
	var kandidaten []string
	if wunsch != "" {
		kandidaten = append(kandidaten, wunsch)
	}
	if exe, err := os.Executable(); err == nil {
		kandidaten = append(kandidaten, filepath.Join(filepath.Dir(exe), "Rechnungen"))
	}
	if heim, err := os.UserHomeDir(); err == nil {
		kandidaten = append(kandidaten, filepath.Join(heim, "Rechnungen"))
	}
	kandidaten = append(kandidaten, filepath.Join(os.TempDir(), "Rechnungen"))
	for _, k := range kandidaten {
		if os.MkdirAll(k, 0o755) != nil {
			continue
		}
		probe := filepath.Join(k, ".schreibprobe")
		if os.WriteFile(probe, []byte("x"), 0o644) == nil {
			os.Remove(probe)
			if abs, err := filepath.Abs(k); err == nil {
				return abs
			}
			return k
		}
	}
	return "."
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
	return filepath.Join(ordner, "daten.json")
}

func main() {
	wunschOrdner := flag.String("out", "", "Ordner für die Rechnungen")
	wunschDaten := flag.String("daten", "", "Datei für die gemerkten Angaben")
	flag.Parse()
	ordner := ausgabeOrdner(*wunschOrdner)
	datenPfad := datenOrt(*wunschDaten, ordner)
	var mu sync.Mutex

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

	var letzterPing, abschied atomic.Int64
	var besucht atomic.Bool
	letzterPing.Store(time.Now().UnixNano())
	lebt := func() { letzterPing.Store(time.Now().UnixNano()); abschied.Store(0) }
	erlaubt := func(w http.ResponseWriter, r *http.Request) bool {
		if r.Host != fmt.Sprintf("127.0.0.1:%d", port) && r.Host != fmt.Sprintf("localhost:%d", port) {
			http.Error(w, "nicht erlaubt", http.StatusForbidden)
			return false
		}
		t := r.Header.Get("X-Token")
		if t == "" {
			t = r.URL.Query().Get("t")
		}
		if t != token {
			http.Error(w, "nicht erlaubt", http.StatusForbidden)
			return false
		}
		return true
	}
	antwort := func(w http.ResponseWriter, v any) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(v)
	}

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
		if !erlaubt(w, r) {
			return
		}
		lebt()
		besucht.Store(true)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		io.WriteString(w, strings.Replace(seite, "@@APP_TOKEN@@", token, 1))
	})
	mux.HandleFunc("/daten", func(w http.ResponseWriter, r *http.Request) {
		if !erlaubt(w, r) {
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if r.Method == http.MethodPost {
			roh, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
			if err != nil || !json.Valid(roh) {
				http.Error(w, "keine gültigen Angaben", http.StatusBadRequest)
				return
			}
			if err := os.WriteFile(datenPfad, roh, 0o600); err != nil {
				antwort(w, map[string]any{"ok": false, "fehler": err.Error()})
				return
			}
			antwort(w, map[string]any{"ok": true})
			return
		}
		roh, err := os.ReadFile(datenPfad)
		if err != nil || !json.Valid(roh) {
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
		if !erlaubt(w, r) {
			return
		}
		lebt()
		name := sicher(filepath.Base(r.URL.Query().Get("n")))
		endung := strings.ToLower(filepath.Ext(name))
		if name == "" || (endung != ".pdf" && endung != ".xml") {
			antwort(w, map[string]any{"ok": false, "fehler": "Nur PDF- und XML-Dateien werden gespeichert."})
			return
		}
		roh, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<20))
		if err != nil || len(roh) == 0 {
			antwort(w, map[string]any{"ok": false, "fehler": "Die Datei ist leer oder zu groß."})
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if err := os.WriteFile(filepath.Join(ordner, name), roh, 0o644); err != nil {
			antwort(w, map[string]any{"ok": false, "fehler": name + " ließ sich nicht speichern (ist die Datei noch geöffnet?)."})
			return
		}
		antwort(w, map[string]any{"ok": true, "ordner": ordner, "name": name})
	})
	mux.HandleFunc("/ordner", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && erlaubt(w, r) {
			oeffne(ordner)
			antwort(w, map[string]any{"ok": true})
		}
	})
	mux.HandleFunc("/ping", func(w http.ResponseWriter, r *http.Request) {
		if erlaubt(w, r) {
			lebt()
			w.WriteHeader(http.StatusNoContent)
		}
	})
	mux.HandleFunc("/tschuess", func(w http.ResponseWriter, r *http.Request) {
		if erlaubt(w, r) {
			abschied.Store(time.Now().UnixNano())
			w.WriteHeader(http.StatusNoContent)
		}
	})

	go func() { // beenden, wenn das Fenster geschlossen wurde oder sich lange niemand meldet
		for {
			time.Sleep(time.Second)
			jetzt := time.Now().UnixNano()
			if a := abschied.Load(); a != 0 && jetzt-a > int64(4*time.Second) {
				os.Exit(0)
			}
			if jetzt-letzterPing.Load() > int64(15*time.Minute) {
				os.Exit(0)
			}
		}
	}()
	fmt.Println("E-Rechnung-Formular läuft:", adresse)
	fmt.Println("Rechnungen:", ordner)
	fmt.Println("Angaben:", datenPfad)
	go func() { // Formular im Standardbrowser zeigen; meldet sich keiner, zweiter Versuch und zuletzt ein Hinweis mit der Adresse
		time.Sleep(200 * time.Millisecond)
		oeffne(adresse)
		for versuch := 0; versuch < 2; versuch++ {
			time.Sleep(10 * time.Second)
			if besucht.Load() {
				return
			}
			if versuch == 0 {
				oeffneErsatz(adresse)
			}
		}
		fehlermeldung("Das Formular hat sich nicht von selbst geöffnet.\n\nBitte diese Adresse in den Browser eingeben:\n\n" + adresse +
			"\n\nDie App läuft weiter, bis das Formular geschlossen wird.")
	}()
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	if err := srv.Serve(ln); err != nil {
		fehlermeldung("Die App wurde unerwartet beendet: " + err.Error())
	}
}
