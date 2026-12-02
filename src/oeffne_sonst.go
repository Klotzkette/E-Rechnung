//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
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

func oeffneErsatz(ziel string) { oeffne(ziel) }

func fehlermeldung(text string) { fmt.Fprintln(os.Stderr, text) }
