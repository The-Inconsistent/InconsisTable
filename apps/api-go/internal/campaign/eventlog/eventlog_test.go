package eventlog

import (
	"testing"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
)

func TestAboutNamesTheWriteWithoutAnId(t *testing.T) {
	row := map[string]any{"conditionId": "dazed", "actorId": "a1"}
	cases := []struct {
		name         string
		w            Written
		what, target string
		key, actor   any
	}{
		{"resource", Written{Target: engine.DeltaTarget{ActorID: "a1", Resource: "hp"}}, "resource", "that character's resource", "hp", "a1"},
		{"field", Written{Target: engine.DeltaTarget{ActorID: "a1", Field: "might"}}, "field", "that character's field", "might", "a1"},
		{"pool", Written{Target: engine.DeltaTarget{Pool: "momentum"}}, "pool", "a shared pool", "momentum", nil},
		{"condition", Written{Target: engine.DeltaTarget{ActorID: "a1", Condition: "row-uuid"}, Before: row},
			"condition", "a condition", "dazed", "a1"},
		{"item", Written{Target: engine.DeltaTarget{Item: "i1"}, After: map[string]any{"actorId": "a2"}}, "item", "that item", nil, "a2"},
		{"turn", Written{Target: engine.DeltaTarget{Turn: "currentId"}}, "turn", "the turn", nil, nil},
		{"test", Written{Target: engine.DeltaTarget{Test: "t1"}}, "test", "that Test", nil, nil},
	}
	for _, c := range cases {
		got := About(c.w)
		if got["what"] != c.what || got["target"] != c.target || got["key"] != c.key || got["actorId"] != c.actor {
			t.Errorf("%s: %v", c.name, got)
		}
	}
}

func TestInvertQuotesOnlyPlainValues(t *testing.T) {
	field := engine.DeltaTarget{ActorID: "a1", Field: "might"}
	_, r := Invert(Written{Target: field, Kind: "set", Before: 1.0, After: 2.0}, 3.0)
	if r == nil || r.Code != "undoChanged" || r.Params["now"] != "3" || r.Params["left"] != "2" {
		t.Fatalf("a number: %+v", r)
	}
	_, r = Invert(Written{Target: field, Kind: "set", Before: nil, After: []any{"a"}}, []any{"b"})
	if r == nil || r.Code != "undoChangedRow" || r.Params["now"] != nil {
		t.Fatalf("a list: %+v", r)
	}
	row := map[string]any{"conditionId": "dazed", "stacks": 1.0}
	_, r = Invert(Written{Target: engine.DeltaTarget{ActorID: "a1", Condition: "c1"}, Kind: "set", After: row}, nil)
	if r == nil || r.Code != "undoChangedRow" || r.Params["key"] != "dazed" {
		t.Fatalf("a condition row: %+v", r)
	}
}
