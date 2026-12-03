// Package migrations holds the SQL files. They are built into the binary
// and run automatically when the server starts.
package migrations

import "embed"

//go:embed *.sql
var FS embed.FS
