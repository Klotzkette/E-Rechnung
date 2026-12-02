//go:build ignore

// Holt die Website (../docs/index.html) als seite.html neben die App, damit sie eingebettet werden kann.
// Aufruf: go generate
package main

import (
	"fmt"
	"os"
)

func main() {
	daten, err := os.ReadFile("../docs/index.html")
	if err != nil {
		fmt.Fprintln(os.Stderr, "docs/index.html fehlt:", err)
		os.Exit(1)
	}
	if err := os.WriteFile("seite.html", daten, 0o644); err != nil {
		fmt.Fprintln(os.Stderr, "seite.html lässt sich nicht schreiben:", err)
		os.Exit(1)
	}
	fmt.Println("seite.html aus docs/index.html übernommen:", len(daten), "Bytes")
}
