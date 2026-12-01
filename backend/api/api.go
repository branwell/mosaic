// Package api exposes the local HTTP API used by the frontend: packing and
// unpacking .mmsc files, and listing and curating the icon libraries. It
// translates between HTTP and the mmsc and icons packages and does nothing
// else.
package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"path"

	"mosaic/icons"
	"mosaic/mmsc"
)

const (
	// maxBody bounds a single request so a runaway upload cannot exhaust
	// memory. Compositions are in-memory on both sides anyway.
	maxBody = 1 << 30 // 1 GiB

	// multipartMemory is how much of a multipart body stays in memory before
	// Go spills parts to temporary files.
	multipartMemory = 64 << 20

	// maxIconRequest bounds the JSON body of the icon curation requests.
	maxIconRequest = 4 << 20
)

// Register mounts the API handlers on mux. iconsDir is the icon libraries
// folder (see package icons).
func Register(mux *http.ServeMux, iconsDir string) {
	mux.HandleFunc("POST /api/pack", handlePack)
	mux.HandleFunc("POST /api/unpack", handleUnpack)
	mux.HandleFunc("GET /api/icons", func(w http.ResponseWriter, r *http.Request) { handleIcons(w, iconsDir) })
	mux.HandleFunc("POST /api/icons/delete", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Paths []string `json:"paths"`
		}
		if decodeJSON(w, r, &req) {
			iconChange(w, iconsDir, icons.Delete(iconsDir, req.Paths))
		}
	})
	mux.HandleFunc("PUT /api/icons/favorites", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Favorites []string `json:"favorites"`
		}
		if decodeJSON(w, r, &req) {
			iconChange(w, iconsDir, icons.SetFavorites(iconsDir, req.Favorites))
		}
	})
}

// handleIcons responds with the libraries and favorites:
// {"libraries": [{"id", "name", "icons": [...]}], "favorites": [...]}.
func handleIcons(w http.ResponseWriter, dir string) {
	libs, favs, err := icons.List(dir)
	if err != nil {
		httpError(w, http.StatusInternalServerError, err)
		return
	}
	resp := struct {
		Libraries []icons.Library `json:"libraries"`
		Favorites []string        `json:"favorites"`
	}{libs, favs}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		log.Printf("icons: write response: %v", err)
	}
}

// iconChange answers a curation request: the fresh listing on success, 400
// for a path that is not an icon, 500 otherwise.
func iconChange(w http.ResponseWriter, dir string, err error) {
	switch {
	case errors.Is(err, icons.ErrInvalidPath):
		httpError(w, http.StatusBadRequest, err)
	case err != nil:
		httpError(w, http.StatusInternalServerError, err)
	default:
		handleIcons(w, dir)
	}
}

func decodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxIconRequest)).Decode(v); err != nil {
		httpError(w, http.StatusBadRequest, fmt.Errorf("read request: %w", err))
		return false
	}
	return true
}

// handlePack accepts multipart/form-data with a "document" field (JSON text)
// and any number of "image" file parts named "<id>.<ext>", and responds with
// the .mmsc bytes.
func handlePack(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBody)
	if err := r.ParseMultipartForm(multipartMemory); err != nil {
		httpError(w, http.StatusBadRequest, fmt.Errorf("parse form: %w", err))
		return
	}
	defer r.MultipartForm.RemoveAll()

	doc := r.FormValue("document")
	if doc == "" {
		httpError(w, http.StatusBadRequest, fmt.Errorf("missing document field"))
		return
	}

	images := make(map[string][]byte)
	for _, fh := range r.MultipartForm.File["image"] {
		name := path.Base(fh.Filename)
		b, err := readPart(fh)
		if err != nil {
			httpError(w, http.StatusBadRequest, fmt.Errorf("read image %s: %w", name, err))
			return
		}
		images[name] = b
	}

	packed, err := mmsc.Pack([]byte(doc), images)
	if err != nil {
		httpError(w, http.StatusBadRequest, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", fmt.Sprint(len(packed)))
	if _, err := w.Write(packed); err != nil {
		log.Printf("pack: write response: %v", err)
	}
}

// handleUnpack accepts raw .mmsc bytes and responds with JSON:
// {"document": <document.json>, "images": {"<id>.<ext>": "<base64>"}}.
func handleUnpack(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		httpError(w, http.StatusBadRequest, fmt.Errorf("read body: %w", err))
		return
	}
	doc, images, err := mmsc.Unpack(data)
	if err != nil {
		httpError(w, http.StatusBadRequest, err)
		return
	}
	// encoding/json base64-encodes []byte values, which is the wire format
	// the frontend expects.
	resp := struct {
		Document json.RawMessage   `json:"document"`
		Images   map[string][]byte `json:"images"`
	}{Document: doc, Images: images}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		log.Printf("unpack: write response: %v", err)
	}
}

func readPart(fh *multipart.FileHeader) ([]byte, error) {
	f, err := fh.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(f)
}

func httpError(w http.ResponseWriter, status int, err error) {
	if status >= 500 {
		log.Printf("api: %v", err)
	}
	http.Error(w, err.Error(), status)
}
