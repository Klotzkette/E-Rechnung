//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

var (
	shell32 = syscall.NewLazyDLL("shell32.dll")
	ole32   = syscall.NewLazyDLL("ole32.dll")
	user32  = syscall.NewLazyDLL("user32.dll")
)

// ShellExecuteW startet den Standardbrowser bzw. Explorer direkt ohne Hilfsprozess.
func oeffne(ziel string) {
	p, err := syscall.UTF16PtrFromString(ziel)
	if err != nil {
		return
	}
	// Shell-Erweiterungen können COM für den Standardbrowser benötigen.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	hr, _, _ := ole32.NewProc("OleInitialize").Call(0)
	if int32(hr) >= 0 {
		defer ole32.NewProc("OleUninitialize").Call()
	}
	shell32.NewProc("ShellExecuteW").Call(0, 0, uintptr(unsafe.Pointer(p)), 0, 0, 1)
}

func desktopPfad() string {
	// FOLDERID_Desktop, KF_FLAG_DONT_VERIFY: auch ein umgeleiteter Desktop
	// kann ohne Netzwerkzugriff beim Programmstart aufgelöst werden.
	id := syscall.GUID{Data1: 0xB4BFCC3A, Data2: 0xDB2C, Data3: 0x424C, Data4: [8]byte{0xB0, 0x29, 0x7F, 0xE9, 0x9A, 0x87, 0xC6, 0x41}}
	var p *uint16
	hr, _, _ := shell32.NewProc("SHGetKnownFolderPath").Call(uintptr(unsafe.Pointer(&id)), 0x4000, 0, uintptr(unsafe.Pointer(&p)))
	if p != nil {
		defer ole32.NewProc("CoTaskMemFree").Call(uintptr(unsafe.Pointer(p)))
	}
	if hr != 0 || p == nil {
		return ""
	}
	n, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("lstrlenW").Call(uintptr(unsafe.Pointer(p)))
	return syscall.UTF16ToString(unsafe.Slice(p, n))
}

// BROWSEINFOW, wie von SHBrowseForFolderW erwartet.
type browseInfo struct {
	fenster, wurzel uintptr
	name, titel     *uint16
	flags           uint32
	callback        uintptr
	daten           *uint16
	bild            int32
}

var dialogStart = syscall.NewCallback(func(fenster, nachricht, lparam, start uintptr) uintptr {
	if nachricht == 1 { // BFFM_INITIALIZED
		user32.NewProc("SendMessageW").Call(fenster, 0x467, 1, start) // BFFM_SETSELECTIONW
		user32.NewProc("SetForegroundWindow").Call(fenster)
	}
	return 0
})

func ordnerWaehlen(start string, englisch bool) (string, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	hr, _, _ := ole32.NewProc("OleInitialize").Call(0)
	if int32(hr) < 0 {
		return "", errors.New("Windows folder dialog unavailable")
	}
	defer ole32.NewProc("OleUninitialize").Call()

	titel := "Speicherordner für Rechnungen wählen"
	if englisch {
		titel = "Choose where to save invoices"
	}
	t, _ := syscall.UTF16PtrFromString(titel)
	s, err := syscall.UTF16PtrFromString(start)
	if err != nil {
		return "", err
	}
	var name [260]uint16
	info := browseInfo{name: &name[0], titel: t, flags: 0x41, callback: dialogStart, daten: s} // BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE
	pidl, _, _ := shell32.NewProc("SHBrowseForFolderW").Call(uintptr(unsafe.Pointer(&info)))
	if pidl == 0 { // abgebrochen
		return "", nil
	}
	defer ole32.NewProc("CoTaskMemFree").Call(pidl)
	buf := make([]uint16, 32768)
	ok, _, _ := shell32.NewProc("SHGetPathFromIDListEx").Call(pidl, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)), 0)
	if ok == 0 {
		return "", errors.New("Windows could not resolve the selected folder")
	}
	return syscall.UTF16ToString(buf), nil
}

func fehlermeldung(text string) {
	t, err1 := syscall.UTF16PtrFromString(text)
	k, err2 := syscall.UTF16PtrFromString("E-Rechnung-Formular")
	if err1 != nil || err2 != nil {
		return
	}
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(k)), 0x40)
}

// Lokales Benutzerprofil statt eines eventuell gemeinsam genutzten %TEMP%.
// Die neue Mappe erbt die Zugriffsrechte aus dem privaten Profil.
func privaterTempOrdner() (string, error) {
	basis, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(basis, "Temp")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return os.MkdirTemp(dir, "E-Rechnung-")
}

func veroeffentlicheNeu(quelle, ziel string) error {
	von, err := syscall.UTF16PtrFromString(quelle)
	if err != nil {
		return err
	}
	nach, err := syscall.UTF16PtrFromString(ziel)
	if err != nil {
		return err
	}
	// MoveFileW ersetzt nie eine inzwischen angelegte Zieldatei.
	return syscall.MoveFile(von, nach)
}
