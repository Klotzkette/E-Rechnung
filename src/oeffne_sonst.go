//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func oeffne(ziel string) {
	if os.Getenv("RECHNUNG_KEIN_BROWSER") != "" {
		return
	}
	prog := "xdg-open"
	if runtime.GOOS == "darwin" {
		prog = "open"
	}
	exec.Command(prog, ziel).Start()
}

func fehlermeldung(text string) { fmt.Fprintln(os.Stderr, text) }

func desktopPfad() string {
	if h, err := os.UserHomeDir(); err == nil {
		return filepath.Join(h, "Desktop")
	}
	return ""
}

func ordnerWaehlen(start string, englisch bool) (string, error) {
	var c *exec.Cmd
	if runtime.GOOS == "darwin" {
		c = exec.Command("osascript", "-e", "POSIX path of (choose folder)")
	} else {
		c = exec.Command("zenity", "--file-selection", "--directory", "--filename="+start+string(filepath.Separator))
	}
	aus, err := c.Output()
	if err != nil {
		var ende *exec.ExitError
		if errors.As(err, &ende) && ((runtime.GOOS == "darwin" && strings.Contains(string(ende.Stderr), "(-128)")) || (runtime.GOOS != "darwin" && ende.ExitCode() == 1)) {
			return "", nil
		}
		return "", err
	}
	return strings.TrimSuffix(string(aus), "\n"), nil
}

func privaterTempOrdner() (string, error) {
	return os.MkdirTemp("", "E-Rechnung-") // 0700, auch unter einem gemeinsam genutzten /tmp
}

func veroeffentlicheNeu(quelle, ziel string) error {
	// Der Aufrufer entfernt den temporären Namen nach der Veröffentlichung.
	return os.Link(quelle, ziel)
}
