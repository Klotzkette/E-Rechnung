// Package seite stellt die Website (docs/index.html) für die Windows-App bereit.
// Die Seite liegt nur einmal im Repository; sie wird beim Bauen unmittelbar eingebettet.
package seite

import _ "embed"

//go:embed docs/index.html
var HTML string
