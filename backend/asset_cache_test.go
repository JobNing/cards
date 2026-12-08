package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestImageCacheVersionAndReplacement(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/card-image/1", nil)
	first := httptest.NewRecorder()
	serveCachedImage(first, request, []byte("original"), "image/jpeg", true)
	version := strings.Trim(first.Header().Get("ETag"), `"`)
	if version == "" {
		t.Fatal("public image needs a content validator")
	}
	request = httptest.NewRequest("GET", "/api/card-image/1?v="+version, nil)
	cached := httptest.NewRecorder()
	serveCachedImage(cached, request, []byte("original"), "image/jpeg", true)
	if !strings.Contains(cached.Header().Get("Cache-Control"), "immutable") {
		t.Fatal("matching image version must be reusable without a network request")
	}
	request.Header.Set("If-None-Match", cached.Header().Get("ETag"))
	validated := httptest.NewRecorder()
	serveCachedImage(validated, request, []byte("original"), "image/jpeg", true)
	if validated.Code != 304 || validated.Body.Len() != 0 {
		t.Fatal("matching validator must return 304 with no image payload")
	}
	replaced := httptest.NewRecorder()
	serveCachedImage(replaced, request, []byte("replacement"), "image/jpeg", true)
	if replaced.Code != 200 || replaced.Header().Get("ETag") == cached.Header().Get("ETag") || strings.Contains(replaced.Header().Get("Cache-Control"), "immutable") {
		t.Fatal("replacing an image must invalidate the old version")
	}
}

func TestPendingImageIsNotPersistentlyCached(t *testing.T) {
	r := httptest.NewRequest("GET", "/api/card-image/1?v=anything", nil)
	w := httptest.NewRecorder()
	serveCachedImage(w, r, []byte("pending"), "image/jpeg", false)
	if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("ETag") != "" {
		t.Fatal("pending images must not be stored in public caches")
	}
}
