package main

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"strings"
)

func serveCachedImage(w http.ResponseWriter, r *http.Request, data []byte, mime string, public bool) {
	sum := sha256.Sum256(data)
	version := fmt.Sprintf("%x", sum)[:16]
	etag := `"` + version + `"`
	w.Header().Set("Content-Type", mime)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if !public {
		w.Header().Set("Cache-Control", "no-store")
		w.Write(data)
		return
	}
	w.Header().Set("ETag", etag)
	if r.URL.Query().Get("v") == version {
		w.Header().Set("Cache-Control", "public, max-age=2592000, immutable")
	} else {
		w.Header().Set("Cache-Control", "public, no-cache")
	}
	for _, candidate := range strings.Split(r.Header.Get("If-None-Match"), ",") {
		if tag := strings.TrimSpace(candidate); tag == etag || tag == "W/"+etag || tag == "*" {
			w.WriteHeader(http.StatusNotModified)
			return
		}
	}
	w.Write(data)
}
