package main

import (
	"embed"
	"io/fs"
)

//go:embed web/index.html web/app.js web/fonts/*.woff2
var webFS embed.FS

func uiSubFS() fs.FS {
	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		return nil
	}
	return sub
}
