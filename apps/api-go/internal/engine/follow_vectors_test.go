package engine

import (
	"encoding/json"
	"testing"
)

// CodexFollow.Allowed against followAllows in packages/rules-engine/src/manifest.ts (house decision #231).
func TestFollowAllowedMatchesTypeScript(t *testing.T) {
	raw, err := readVectors()
	if err != nil {
		t.Fatalf("no vectors, run `bun run test:go` from the repo root: %v", err)
	}
	var v struct {
		FollowAllows []struct {
			Follow  *CodexFollow   `json:"follow"`
			Fields  map[string]any `json:"fields"`
			List    string         `json:"list"`
			Allowed bool           `json:"allowed"`
		} `json:"followAllows"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	if len(v.FollowAllows) == 0 {
		t.Fatal("no followAllows vectors, so this test would prove nothing")
	}
	for _, x := range v.FollowAllows {
		if got := x.Follow.Allowed(x.List, x.Fields); got != x.Allowed {
			t.Errorf("%s with %v under %+v: want %v, got %v", x.List, x.Fields, x.Follow, x.Allowed, got)
		}
	}
}
