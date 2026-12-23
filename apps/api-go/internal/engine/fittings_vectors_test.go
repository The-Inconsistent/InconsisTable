package engine

import (
	"reflect"
	"testing"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine/vectortest"
)

// withFittedCard against packages/rules-engine/src/acquire.ts (house decision #102).
func TestWithFittedCardMatchesTypeScript(t *testing.T) {
	var v struct {
		Fittings struct {
			Cases []struct {
				Card   map[string]any `json:"card"`
				Fitted []Fitted       `json:"fitted"`
				Result any            `json:"result"`
			} `json:"cases"`
		} `json:"fittings"`
	}
	vectortest.Decode(t, &v)
	if len(v.Fittings.Cases) == 0 {
		t.Fatal("no fitting vectors, so this test would prove nothing")
	}
	failed := 0
	for i, x := range v.Fittings.Cases {
		card, by := WithFittedCard(x.Card, x.Fitted)
		got := viaJSON(t, map[string]any{"card": card, "by": by})
		if !reflect.DeepEqual(got, x.Result) {
			failed++
			if failed <= 20 {
				t.Errorf("case %d: want %v, got %v", i, x.Result, got)
			}
		}
	}
	if failed > 0 {
		t.Errorf("%d of %d fitting cases differ", failed, len(v.Fittings.Cases))
	}
}
