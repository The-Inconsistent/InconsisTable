package item

import (
	"testing"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/actor"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
)

// A counted kind's row with no quantity, held from before the kind was counted (issue #426), is one of it.
func TestARowWithNoQuantityGrantsAsOne(t *testing.T) {
	yes := true
	kind := &engine.ItemKind{ID: "kit", Entry: "wargear", Stacks: &yes}
	key := "wargear.rope"
	b := &actor.Built{Items: []actor.ItemRow{{ID: "a", Kind: "kit", EntryKey: &key}}}
	raised := func(how string, deltas []engine.Delta, want float64) {
		t.Helper()
		if len(deltas) != 1 || deltas[0].Target.Item != "a" {
			t.Fatalf("%s: want one write to the row, got %+v", how, deltas)
		}
		if got := deltas[0].Value.(map[string]any)["quantity"]; got != want {
			t.Fatalf("%s: quantity %v, want %v", how, got, want)
		}
	}

	given, err := Given(b, kind, []string{key, key})
	if err != nil {
		t.Fatal(err)
	}
	raised("Given", given, 3)

	r := &room{}
	r.addCounted(b, kind, kind.Entry, key, 2)
	raised("addCounted", r.deltas, 3)
}
