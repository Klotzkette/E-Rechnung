//go:build windows

package main

import (
	"os/exec"
	"syscall"
	"unsafe"
)

// oeffne übergibt eine Adresse oder einen Ordner an Windows (Standardbrowser bzw. Explorer).
func oeffne(ziel string) {
	if err := exec.Command("rundll32", "url.dll,FileProtocolHandler", ziel).Start(); err != nil {
		oeffneErsatz(ziel)
	}
}

// oeffneErsatz: zweiter Weg über die Eingabeaufforderung, ohne sichtbares Fenster.
func oeffneErsatz(ziel string) {
	c := exec.Command("cmd", "/c", "start", "", ziel)
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	c.Start()
}

// fehlermeldung zeigt ein Hinweisfenster – die App hat sonst kein eigenes Fenster.
func fehlermeldung(text string) {
	t, err1 := syscall.UTF16PtrFromString(text)
	k, err2 := syscall.UTF16PtrFromString("E-Rechnung-Formular")
	if err1 != nil || err2 != nil {
		return
	}
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(k)), 0x40)
}
