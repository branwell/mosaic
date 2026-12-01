// Package icons manages the icon libraries folder: one sub-folder per
// library, each holding SVG files, plus a favorites list. It lists the
// libraries, moves deleted icons aside and writes the favorites. It never
// parses SVG content; files are served to the browser as they are.
package icons

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// FavoritesFile is the name of the favorites list in the icons folder.
const FavoritesFile = "favorites.json"

// DeletedDir is where deleted icons are moved, inside the icons folder.
// Being hidden, it is never listed or served.
const DeletedDir = ".deleted"

const favoritesVersion = 1

// Library is one top-level folder of the icons folder.
type Library struct {
	ID    string   `json:"id"`    // the folder name
	Name  string   `json:"name"`  // display name derived from the folder name
	Icons []string `json:"icons"` // slash-separated paths relative to the icons folder, sorted
}

type favoritesDoc struct {
	Version   int      `json:"version"`
	Favorites []string `json:"favorites"`
}

// ValidPath reports whether p names an icon inside a library: a clean,
// slash-separated relative path ending in .svg, at least one folder deep,
// with no hidden segment.
func ValidPath(p string) bool {
	// Backslashes and colons are refused so a path means the same on Windows.
	if !fs.ValidPath(p) || strings.ContainsAny(p, `\:`) || !strings.HasSuffix(strings.ToLower(p), ".svg") {
		return false
	}
	parts := strings.Split(p, "/")
	if len(parts) < 2 {
		return false
	}
	for _, s := range parts {
		if strings.HasPrefix(s, ".") {
			return false
		}
	}
	return true
}

// List returns the libraries under root, sorted by name, and the favorites
// that name existing icons, in their saved order. A missing root yields no
// libraries and no error.
func List(root string) ([]Library, []string, error) {
	entries, err := os.ReadDir(root)
	if errors.Is(err, fs.ErrNotExist) {
		return []Library{}, []string{}, nil
	}
	if err != nil {
		return nil, nil, fmt.Errorf("list icons: %w", err)
	}

	libs := []Library{}
	exists := map[string]bool{}
	fsys := os.DirFS(root)
	for _, e := range entries {
		if !e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		lib := Library{ID: e.Name(), Name: displayName(e.Name()), Icons: []string{}}
		err := fs.WalkDir(fsys, e.Name(), func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if strings.HasPrefix(d.Name(), ".") {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			if d.Type().IsRegular() && ValidPath(p) {
				lib.Icons = append(lib.Icons, p)
				exists[p] = true
			}
			return nil
		})
		if err != nil {
			return nil, nil, fmt.Errorf("list library %s: %w", e.Name(), err)
		}
		if len(lib.Icons) > 0 {
			sort.Strings(lib.Icons)
			libs = append(libs, lib)
		}
	}
	sort.Slice(libs, func(i, j int) bool { return libs[i].Name < libs[j].Name })

	saved, err := readFavorites(root)
	if err != nil {
		return nil, nil, err
	}
	favorites := []string{}
	for _, p := range saved {
		if exists[p] {
			favorites = append(favorites, p)
		}
	}
	return libs, favorites, nil
}

// Delete moves each icon to the .deleted folder under root, keeping its
// path, so it can be recovered by hand. An earlier deleted copy at the same
// path is replaced. Deleted icons are also removed from the favorites.
func Delete(root string, paths []string) error {
	for _, p := range paths {
		if !ValidPath(p) {
			return fmt.Errorf("delete icon %q: %w", p, ErrInvalidPath)
		}
	}
	gone := map[string]bool{}
	for _, p := range paths {
		src := filepath.Join(root, filepath.FromSlash(p))
		dst := filepath.Join(root, DeletedDir, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return fmt.Errorf("delete icon %s: %w", p, err)
		}
		if err := os.Rename(src, dst); err != nil {
			return fmt.Errorf("delete icon %s: %w", p, err)
		}
		gone[p] = true
	}

	saved, err := readFavorites(root)
	if err != nil {
		return err
	}
	kept := make([]string, 0, len(saved))
	for _, p := range saved {
		if !gone[p] {
			kept = append(kept, p)
		}
	}
	if len(kept) == len(saved) {
		return nil
	}
	return SetFavorites(root, kept)
}

// SetFavorites replaces the favorites list. The file is written to a
// temporary name and renamed, so a failed write never leaves half a file.
func SetFavorites(root string, paths []string) error {
	for _, p := range paths {
		if !ValidPath(p) {
			return fmt.Errorf("set favorites %q: %w", p, ErrInvalidPath)
		}
	}
	if paths == nil {
		paths = []string{}
	}
	data, err := json.MarshalIndent(favoritesDoc{Version: favoritesVersion, Favorites: paths}, "", "  ")
	if err != nil {
		return fmt.Errorf("set favorites: %w", err)
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return fmt.Errorf("set favorites: %w", err)
	}
	tmp, err := os.CreateTemp(root, ".favorites-*.json")
	if err != nil {
		return fmt.Errorf("set favorites: %w", err)
	}
	defer os.Remove(tmp.Name()) // no-op after a successful rename
	if _, err := tmp.Write(append(data, '\n')); err != nil {
		tmp.Close()
		return fmt.Errorf("set favorites: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("set favorites: %w", err)
	}
	if err := os.Rename(tmp.Name(), filepath.Join(root, FavoritesFile)); err != nil {
		return fmt.Errorf("set favorites: %w", err)
	}
	return nil
}

// ErrInvalidPath marks a path that does not name an icon inside a library.
var ErrInvalidPath = errors.New("not an icon path")

// readFavorites returns the saved favorites, or none when the file is
// missing. Entries that are not icon paths are dropped.
func readFavorites(root string) ([]string, error) {
	data, err := os.ReadFile(filepath.Join(root, FavoritesFile))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read favorites: %w", err)
	}
	var doc favoritesDoc
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("read favorites: %w", err)
	}
	if doc.Version > favoritesVersion {
		return nil, fmt.Errorf("read favorites: version %d is newer than %d", doc.Version, favoritesVersion)
	}
	out := make([]string, 0, len(doc.Favorites))
	seen := map[string]bool{}
	for _, p := range doc.Favorites {
		if ValidPath(p) && !seen[p] {
			out = append(out, p)
			seen[p] = true
		}
	}
	return out, nil
}

// displayName turns a folder name into a title: "phosphor-fill" becomes
// "Phosphor Fill".
func displayName(dir string) string {
	words := strings.FieldsFunc(dir, func(r rune) bool { return r == '-' || r == '_' || r == ' ' })
	for i, w := range words {
		words[i] = strings.ToUpper(w[:1]) + w[1:]
	}
	if len(words) == 0 {
		return dir
	}
	return strings.Join(words, " ")
}
