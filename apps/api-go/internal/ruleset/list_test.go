package ruleset_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"testing"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset"
)

func TestListSaysWhichVersionsHaveABuildBlock(t *testing.T) {
	db := dbtest.Open(t)
	ctx := context.Background()
	owner := fmt.Sprintf("test-ruleset-list-%d", os.Getpid())
	if _, err := db.Exec(ctx, `INSERT INTO app_user (id, name) VALUES ($1, $1)`, owner); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = db.Exec(ctx, `DELETE FROM ruleset WHERE owner_user_id = $1`, owner)
		_, _ = db.Exec(ctx, `DELETE FROM app_user WHERE id = $1`, owner)
	})
	raw, err := os.ReadFile("../pack/testdata/sample-d20.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	doc["id"] = "list-plain"
	plain, err := ruleset.Import(ctx, db, owner, doc)
	if err != nil {
		t.Fatal(err)
	}
	doc["id"] = "list-built"
	built, err := ruleset.Import(ctx, db, owner, doc)
	if err != nil {
		t.Fatal(err)
	}
	// The list only reads whether the key is there; a full build block is the engine's business.
	if _, err := db.Exec(ctx, `UPDATE ruleset_version SET manifest = manifest || '{"build":{}}'::jsonb
		WHERE ruleset_id = $1`, built.RulesetID); err != nil {
		t.Fatal(err)
	}
	list, err := ruleset.List(ctx, db, owner)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]bool{}
	for _, r := range list {
		got[r.ID] = r.Versions[0].Ledger
	}
	if len(got) != 2 || got[plain.RulesetID] || !got[built.RulesetID] {
		t.Fatalf("want plain false and built true, got %v", got)
	}
}
