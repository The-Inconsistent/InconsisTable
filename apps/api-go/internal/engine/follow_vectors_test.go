package engine

import (
	"testing"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine/vectortest"
)

// CodexFollow.Allowed against followAllows in packages/rules-engine/src/manifest.ts (house decision #231).
func TestFollowAllowedMatchesTypeScript(t *testing.T) {
	var v struct {
		FollowAllows []struct {
			Follow  *CodexFollow   `json:"follow"`
			Fields  map[string]any `json:"fields"`
			List    string         `json:"list"`
			Allowed bool           `json:"allowed"`
		} `json:"followAllows"`
	}
	vectortest.Decode(t, &v)
	if len(v.FollowAllows) == 0 {
		t.Fatal("no followAllows vectors, so this test would prove nothing")
	}
	for _, x := range v.FollowAllows {
		if got := x.Follow.Allowed(x.List, x.Fields); got != x.Allowed {
			t.Errorf("%s with %v under %+v: want %v, got %v", x.List, x.Fields, x.Follow, x.Allowed, got)
		}
	}
}
