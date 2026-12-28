package table

import (
	"errors"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// A list the ruleset reads pack entries from takes, from each seat, only the keys of entries that seat reads. The held
// and strike fixtures keep every entry `gm`; their lists are the owner's to edit here.

func ownersList(field string) func(m map[string]any) {
	return func(m map[string]any) {
		hero := m["entities"].([]any)[0].(map[string]any)
		hero["fields"].(map[string]any)[field].(map[string]any)["editableBy"] = "owner"
	}
}

func setList(actorID, field string, keys ...any) map[string]any {
	return map[string]any{"type": "field.set", "actorId": actorID, "field": field, "value": keys}
}

func (p *play) list(id, field string) string {
	return strings.Join(dbtest.Scalar[[]string](p.t, p.tx, `SELECT coalesce(array_agg(text_value ORDER BY ordinal), '{}')
		FROM actor_field WHERE actor_id = $1 AND field_id = $2`, id, field), ",")
}

func (p *play) wantList(id, field, want string) {
	p.t.Helper()
	if got := p.list(id, field); got != want {
		p.t.Fatalf("%s: want %q, got %q", field, want, got)
	}
}

// refusedKeys wants the field's own refusal, which names no entry.
func (p *play) refusedKeys(c cs.Ctx, action map[string]any, label string) {
	p.t.Helper()
	_, err := p.try(c, action)
	var refusal *cs.Error
	if !errors.As(err, &refusal) || refusal.Code != "fieldInvalid" || refusal.Params["label"] != label ||
		refusal.Params["detail"] != "no such entry in this room's packs" {
		p.t.Fatalf("want fieldInvalid on %s, got %v", label, err)
	}
}

func TestAPlayerAddsToAHeldListOnlyEntriesItReads(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHeldPlay(t, tx, ownersList("growths"))
		dbtest.Exec(t, tx, `UPDATE pack_entry SET visibility = 'party' WHERE key = 'scales'`)
		gm := p.room.GM()
		hal := p.hero("Hal", 0, 0)
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), hal)

		// A readable key and a word that names no entry pass; a `gm` key among them does not, and nothing is written.
		p.send(ana, setList(hal, "growths", "scales", "a free word"))
		p.refusedKeys(ana, setList(hal, "growths", "scales", "horn"), "Growths")
		p.wantList(hal, "growths", "scales,a free word")

		// What the GM gave stays while the player changes the rest around it.
		p.send(gm, setList(hal, "growths", "horn", "a free word"))
		p.send(ana, setList(hal, "growths", "horn"))
		p.send(ana, setList(hal, "growths", "scales", "horn"))
		p.wantList(hal, "growths", "scales,horn")
		p.refusedKeys(ana, setList(hal, "growths", "scales", "horn", "wings"), "Growths")
		p.wantList(hal, "growths", "scales,horn")
	})
}

// The entry asked about is the one the readers resolve: the first by pack slug, whatever a later pack holds.
func TestAListKeyIsReadFromTheFirstPackThatHasIt(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHeldPlay(t, tx, ownersList("growths"))
		hal := p.hero("Hal", 0, 0)
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), hal)
		pack := dbtest.Scalar[string](t, tx, `INSERT INTO pack (owner_user_id, slug, ruleset_id, license)
			SELECT owner_user_id, 'z-growths', ruleset_id, license FROM pack WHERE slug = 'p-growths' AND owner_user_id = $1
			RETURNING id::text`, p.room.Owner)
		version := dbtest.Scalar[string](t, tx, `INSERT INTO pack_version (pack_id, version, hash, ruleset_version_id, ruleset_range,
				sources, entry_count, bytes)
			SELECT $1, '1.0.0', 'z', ruleset_version_id, '^1', '[]', 1, 0 FROM campaign WHERE id = $2 RETURNING id::text`, pack, p.room.ID)
		dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, content_hash, body)
			VALUES ($1, 'horn', 'growth', 'Horn', '{}', 'public', 'h', '{}')`, version)
		dbtest.Exec(t, tx, `INSERT INTO campaign_pack (campaign_id, pack_version_id) VALUES ($1, $2)`, p.room.ID, version)
		p.refusedKeys(ana, setList(hal, "growths", "horn"), "Growths")
		dbtest.Exec(t, tx, `UPDATE pack SET slug = 'a-growths' WHERE id = $1`, pack)
		p.send(ana, setList(hal, "growths", "horn"))
	})
}

func TestAPlayerAddsToAStrikesListOnlyEntriesItReads(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newStrikePlay(t, tx, ownersList("arms"))
		dbtest.Exec(t, tx, `UPDATE pack_entry SET visibility = 'party' WHERE key = 'sling'`)
		hal := p.hero("Hal", 0, 0)
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), hal)
		p.send(ana, setList(hal, "arms", "sling"))
		p.refusedKeys(ana, setList(hal, "arms", "sling", "maul"), "Arms")
		p.wantList(hal, "arms", "sling")
		p.send(p.room.GM(), setList(hal, "arms", "sling", "maul"))
		p.wantList(hal, "arms", "sling,maul")
	})
}

func TestWithoutAGmNoPlayerAddsAGmEntryToAList(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHeldPlay(t, tx, ownersList("growths"))
		hal := p.hero("Hal", 0, 0)
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), hal)
		dbtest.Exec(t, tx, `UPDATE campaign SET table_mode = 'gmless' WHERE id = $1`, p.room.ID)
		p.refusedKeys(ana, setList(hal, "growths", "horn"), "Growths")
		p.wantList(hal, "growths", "")
	})
}

// A seat that may not write the list is refused for that, whichever key it sends.
func TestAListTheSeatMayNotWriteSaysSoWhateverTheKey(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHeldPlay(t, tx)
		hal := p.hero("Hal", 0, 0)
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), hal)
		p.refused(ana, setList(hal, "growths", "horn"), "gmOnly")
		p.refused(ana, setList(hal, "growths", "a free word"), "gmOnly")
	})
}

// A creation step the player types a list into follows the same rule.
func TestACreationStepsListTakesOnlyEntriesTheSeatReads(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHeldPlay(t, tx, func(m map[string]any) {
			m["creation"] = []any{map[string]any{"id": "born", "label": "Born", "actor": "hero", "kind": "fields", "fields": []any{"grit", "growths"},
				"cite": "Fixture p.1"}}
		})
		dbtest.Exec(t, tx, `UPDATE pack_entry SET visibility = 'party' WHERE key = 'scales'`)
		hal := p.room.Actor(t, tx, "pc", "Hal", "")
		pip := p.room.Actor(t, tx, "pc", "Pip", "")
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), hal)
		build := func(id string, keys ...any) map[string]any {
			return map[string]any{"type": "actor.build", "actorId": id,
				"answers": map[string]any{"born": map[string]any{"grit": 2.0, "growths": keys}}}
		}
		p.refusedKeys(ana, build(hal, "horn"), "Growths")
		p.wantList(hal, "growths", "")
		p.send(ana, build(hal, "scales", "a free word"))
		p.wantList(hal, "growths", "scales,a free word")
		p.send(p.room.GM(), build(pip, "horn"))
		p.wantList(pip, "growths", "horn")
	})
}
