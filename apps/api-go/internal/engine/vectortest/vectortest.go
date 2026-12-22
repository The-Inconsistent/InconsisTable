// Package vectortest loads engine/testdata/vectors.json for the tests of any package. The file is some 230 MB and a
// test names only a few of its sections, so it is split by top-level key once per test binary and each call decodes
// just the sections asked for.
package vectortest

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync"
	"testing"
)

var sections = sync.OnceValues(func() (map[string]json.RawMessage, error) {
	// From this source file, so it is found from any package's working directory.
	_, here, _, _ := runtime.Caller(0)
	raw, err := os.ReadFile(filepath.Join(filepath.Dir(here), "..", "testdata", "vectors.json"))
	if err != nil {
		return nil, err
	}
	var out map[string]json.RawMessage
	return out, json.Unmarshal(raw, &out)
})

// Decode fills each field of the struct v points to from the section its json tag names, afresh on every call. A
// section the file lacks leaves the field at its zero value. Keys match exactly, so every field needs a tag.
func Decode(t testing.TB, v any) {
	t.Helper()
	all, err := sections()
	if err != nil {
		t.Fatalf("no vectors, run `bun run test:go` from the repo root: %v", err)
	}
	s := reflect.ValueOf(v).Elem()
	for i := range s.NumField() {
		f := s.Type().Field(i)
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		if name == "" || name == "-" || f.Anonymous || !f.IsExported() {
			t.Fatalf("vectortest: field %s needs a json tag on an exported, named field", f.Name)
		}
		raw, ok := all[name]
		if !ok {
			continue
		}
		if err := json.Unmarshal(raw, s.Field(i).Addr().Interface()); err != nil {
			t.Fatalf("vectortest: section %s: %v", name, err)
		}
	}
}
