package table

import (
	"encoding/json"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
)

// countedKit switches the room to a new version of its ruleset whose kit is counted: the rows held already keep no
// quantity (issue #426).
func (r *itemRoom) countedKit() {
	r.t.Helper()
	var raw []byte
	var rulesetID string
	if err := r.tx.QueryRow(r.t.Context(), `SELECT v.manifest, v.ruleset_id::text FROM campaign c
		JOIN ruleset_version v ON v.id = c.ruleset_version_id WHERE c.id = $1`, r.room.ID).Scan(&raw, &rulesetID); err != nil {
		r.t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		r.t.Fatal(err)
	}
	m["version"] = "9.0.0"
	items := m["items"].(map[string]any)
	for _, k := range items["kinds"].([]any) {
		if k := k.(map[string]any); k["id"] == "kit" {
			k["stacks"] = true
		}
	}
	items["give"].(map[string]any)["loose"] = "arms" // a GIVE's hand-written line cannot be counted
	out, err := json.Marshal(m)
	if err != nil {
		r.t.Fatal(err)
	}
	version := r.room.AddVersion(r.t, r.tx, string(out), "9.0.0", rulesetID)
	dbtest.Exec(r.t, r.tx, `UPDATE session SET ended_at = now() WHERE campaign_id = $1`, r.room.ID)
	r.send(r.gm, map[string]any{"type": "campaign.setRuleset", "rulesetVersionId": version})
	dbtest.Exec(r.t, r.tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 2)`, r.room.ID)
}

func TestAnItemHeldFromBeforeItsKindWasCountedReadsAsOne(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		r := newItemRoom(t, tx, lib)
		named := func(name string, quantity float64) map[string]any {
			return map[string]any{"type": "item.add", "actorId": r.hero, "kind": "kit", "name": name, "quantity": quantity}
		}
		r.add(r.hero, "kit", "wargear.rope")
		r.send(r.gm, named("Torn map", 1))
		r.send(r.gm, named("Chalk", 1))
		r.send(r.gm, named("Wax", 1))
		r.countedKit()

		r.send(r.gm, map[string]any{"type": "item.add", "actorId": r.hero, "kind": "kit", "entry": "wargear.rope", "quantity": 2.0})
		r.send(r.gm, named("Torn map", 1))
		adjust := func(name string, by float64) map[string]any {
			return map[string]any{"type": "item.adjust", "itemId": r.id(r.hero, name), "by": by}
		}
		r.send(r.gm, adjust("Chalk", 2))
		r.send(r.gm, adjust("Wax", -1))
		if got := r.line(r.hero); got != "Ropex3,Torn mapx2,Chalkx3" {
			t.Fatalf("after the upgrade: %s", got)
		}
		// Undo puts the spent row back as it was held, with no quantity.
		undoAs(r.play, r.gm)
		if got := r.line(r.hero); got != "Ropex3,Torn mapx2,Chalkx3,Wax" {
			t.Fatalf("after Undo: %s", got)
		}
	})
}
