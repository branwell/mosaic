package icons

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>`

// tree creates files (slash paths relative to a new root) and returns the root.
func tree(t *testing.T, files ...string) string {
	t.Helper()
	root := t.TempDir()
	for _, f := range files {
		p := filepath.Join(root, filepath.FromSlash(f))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(svg), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func TestValidPath(t *testing.T) {
	for p, want := range map[string]bool{
		"lucide/house.svg":       true,
		"lucide/sub/house.SVG":   true,
		"house.svg":              false, // not inside a library
		"lucide/house.png":       false,
		"../lucide/house.svg":    false,
		"/lucide/house.svg":      false,
		"lucide/../x/house.svg":  false,
		".deleted/lucide/a.svg":  false,
		"lucide/.hidden/a.svg":   false,
		"lucide/.a.svg":          false,
		`lucide\..\..\house.svg`: false, // backslashes would traverse on Windows
		"lucide/c:house.svg":     false,
		"":                       false,
	} {
		if got := ValidPath(p); got != want {
			t.Errorf("ValidPath(%q) = %v, want %v", p, got, want)
		}
	}
}

func TestListLibraries(t *testing.T) {
	root := tree(t,
		"phosphor-fill/house-fill.svg",
		"lucide/house.svg",
		"lucide/arrows/up.svg",
		"lucide/LICENSE",
		"lucide/.hidden/x.svg",
		"empty-lib/readme.txt",
		".deleted/lucide/gone.svg",
		"top.svg",
	)
	libs, favs, err := List(root)
	if err != nil {
		t.Fatal(err)
	}
	want := []Library{
		{ID: "lucide", Name: "Lucide", Icons: []string{"lucide/arrows/up.svg", "lucide/house.svg"}},
		{ID: "phosphor-fill", Name: "Phosphor Fill", Icons: []string{"phosphor-fill/house-fill.svg"}},
	}
	if !reflect.DeepEqual(libs, want) {
		t.Errorf("libraries = %+v, want %+v", libs, want)
	}
	if len(favs) != 0 {
		t.Errorf("favorites = %v, want none", favs)
	}
}

func TestListMissingRoot(t *testing.T) {
	libs, favs, err := List(filepath.Join(t.TempDir(), "nope"))
	if err != nil || len(libs) != 0 || len(favs) != 0 {
		t.Fatalf("List = %v, %v, %v; want empty, no error", libs, favs, err)
	}
}

func TestFavoritesRoundTrip(t *testing.T) {
	root := tree(t, "lucide/a.svg", "lucide/b.svg")
	if err := SetFavorites(root, []string{"lucide/b.svg", "lucide/missing.svg", "lucide/a.svg"}); err != nil {
		t.Fatal(err)
	}
	_, favs, err := List(root)
	if err != nil {
		t.Fatal(err)
	}
	// Order kept; icons that no longer exist are left out.
	if want := []string{"lucide/b.svg", "lucide/a.svg"}; !reflect.DeepEqual(favs, want) {
		t.Errorf("favorites = %v, want %v", favs, want)
	}
}

func TestSetFavoritesRejectsInvalidPath(t *testing.T) {
	root := tree(t, "lucide/a.svg")
	err := SetFavorites(root, []string{"../a.svg"})
	if !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("err = %v, want ErrInvalidPath", err)
	}
	if _, err := os.Stat(filepath.Join(root, FavoritesFile)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("favorites file written despite invalid path")
	}
}

func TestDeleteMovesAsideAndUnfavorites(t *testing.T) {
	root := tree(t, "lucide/a.svg", "lucide/sub/b.svg", "lucide/c.svg")
	if err := SetFavorites(root, []string{"lucide/a.svg", "lucide/c.svg"}); err != nil {
		t.Fatal(err)
	}
	if err := Delete(root, []string{"lucide/a.svg", "lucide/sub/b.svg"}); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{".deleted/lucide/a.svg", ".deleted/lucide/sub/b.svg"} {
		if _, err := os.Stat(filepath.Join(root, filepath.FromSlash(p))); err != nil {
			t.Errorf("%s: %v", p, err)
		}
	}
	libs, favs, err := List(root)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"lucide/c.svg"}; !reflect.DeepEqual(libs[0].Icons, want) || !reflect.DeepEqual(favs, want) {
		t.Errorf("after delete: icons %v, favorites %v; want %v for both", libs[0].Icons, favs, want)
	}
}

func TestDeleteRejectsInvalidPathBeforeMoving(t *testing.T) {
	root := tree(t, "lucide/a.svg")
	err := Delete(root, []string{"lucide/a.svg", "../../etc/passwd.svg"})
	if !errors.Is(err, ErrInvalidPath) {
		t.Fatalf("err = %v, want ErrInvalidPath", err)
	}
	if _, err := os.Stat(filepath.Join(root, "lucide", "a.svg")); err != nil {
		t.Errorf("valid icon moved although the request was refused: %v", err)
	}
}

func TestDisplayName(t *testing.T) {
	for in, want := range map[string]string{"phosphor-fill": "Phosphor Fill", "lucide": "Lucide", "my_icons": "My Icons"} {
		if got := displayName(in); got != want {
			t.Errorf("displayName(%q) = %q, want %q", in, got, want)
		}
	}
}
