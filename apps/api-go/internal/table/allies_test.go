package table

import (
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
)

// Allies (house decision #228): a creature on the party side is always shown in full, and its side is the one it joined
// on. Every name is our own invention.

// partySides is the sides fixture with the Wardens as the party side.
func partySides() map[string]any {
	return map[string]any{"sides": []any{
		map[string]any{"id": "wardens", "label": "Wardens", "entities": []any{"character"}, "party": true},
		map[string]any{"id": "raiders", "label": "Raiders", "entities": []any{"beast"}},
	}}
}

// combatantOf is the combatant id, side and visibility of an actor in the running fight.
func (p *play) combatantOf(actorID string) (id, side, visibility string) {
	p.t.Helper()
	if err := p.tx.QueryRow(p.t.Context(), `SELECT id::text, side, visibility FROM combatant WHERE actor_id = $1`, actorID).
		Scan(&id, &side, &visibility); err != nil {
		p.t.Fatal(err)
	}
	return
}

// spawned is the one actor a spawn of this name made.
func (p *play) spawned(name string) string {
	return dbtest.Scalar[string](p.t, p.tx, `SELECT id::text FROM actor WHERE campaign_id = $1 AND name = $2`, p.room.ID, name)
}

func TestAnAllyIsSpawnedOnItsSideAndAlwaysShownInFull(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSidesPlay(t, tx, partySides())
		gm := p.room.GM()
		version := p.attachPack()
		// A beast entry, which joins the raiders by its type.
		dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, cite, content_hash, body)
			VALUES ($1, 'boar', 'beast', 'boar', '{}', 'public', 'Fixture p.1', 'h', '{"level": 2}')`, version)
		hero := p.character("Wren", 2)
		p.send(gm, map[string]any{"type": "encounter.start"})
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{hero}, "visibility": "bar"})
		spawn := func(key, name string, over map[string]any) string {
			a := map[string]any{"type": "actor.spawn", "packVersionId": version, "key": key, "count": 1.0, "name": name}
			for k, v := range over {
				a[k] = v
			}
			p.send(gm, a)
			return p.spawned(name)
		}

		// A beast spawned on the Wardens' side is an ally: it joins there, in full though a bar was asked.
		ally := spawn("boar", "Tusk", map[string]any{"side": "wardens", "visibility": "bar"})
		id, side, visibility := p.combatantOf(ally)
		if side != "wardens" || visibility != "full" {
			t.Fatalf("the ally joined %s at %s, want wardens at full", side, visibility)
		}
		p.refused(gm, map[string]any{"type": "encounter.setVisibility", "combatantId": id, "visibility": "bar"}, "allyShown")
		p.refused(gm, map[string]any{"type": "encounter.setVisibility", "combatantId": id, "visibility": "hidden"}, "allyShown")
		p.send(gm, map[string]any{"type": "encounter.setVisibility", "combatantId": id, "visibility": "full"})

		// Without a side, a beast still joins the raiders at the view asked, and that view can change.
		foe := spawn("boar", "Bristle", map[string]any{"visibility": "bar"})
		foeID, side, visibility := p.combatantOf(foe)
		if side != "raiders" || visibility != "bar" {
			t.Fatalf("the foe joined %s at %s, want raiders at bar", side, visibility)
		}
		p.send(gm, map[string]any{"type": "encounter.setVisibility", "combatantId": foeID, "visibility": "hidden"})

		// A side the ruleset does not declare is refused.
		p.refused(gm, map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "boar", "count": 1.0,
			"side": "party"}, "badInput")

		// A character on the party side is no ally: its view changes as before.
		heroID, _, _ := p.combatantOf(hero)
		p.send(gm, map[string]any{"type": "encounter.setVisibility", "combatantId": heroID, "visibility": "hidden"})
		if _, _, v := p.combatantOf(hero); v != "hidden" {
			t.Fatalf("the character is %s, want hidden", v)
		}

		// A sides order that names no party side has no ally.
		plainSides := newSidesPlay(t, tx, nil)
		plainSides.send(plainSides.room.GM(), map[string]any{"type": "encounter.start"})
		odd := plainSides.beast("Odd", 3)
		plainSides.send(plainSides.room.GM(), map[string]any{"type": "encounter.add", "actorIds": []any{odd}, "side": "wardens"})
		if _, _, v := plainSides.combatantOf(odd); v != "bar" {
			t.Fatalf("with no party side the creature is %s, want bar", v)
		}
	})
}

// Under any other order the party side is the side `party` (the second shape).
func TestUnderARankedOrderACreatureOnThePartySideIsAnAlly(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newPlay(t, tx)
		gm := p.room.GM()
		ally := p.room.Actor(t, tx, "creature", "Hound", "character")
		foe := p.room.Actor(t, tx, "creature", "Wolf", "character")
		hero := p.character("Ash", 1)
		p.send(gm, map[string]any{"type": "encounter.start"})
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{ally, hero}, "side": "party", "visibility": "hidden"})
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{foe}, "side": "foe", "visibility": "hidden"})
		allyID, _, v := p.combatantOf(ally)
		if v != "full" {
			t.Fatalf("the ally is %s, want full", v)
		}
		if _, _, v := p.combatantOf(hero); v != "hidden" {
			t.Fatalf("the character is %s, want hidden", v)
		}
		if _, _, v := p.combatantOf(foe); v != "hidden" {
			t.Fatalf("the foe is %s, want hidden", v)
		}
		p.refused(gm, map[string]any{"type": "encounter.setVisibility", "combatantId": allyID, "visibility": "bar"}, "allyShown")

		// A spawn on the side `party` joins it in full; without a side it is a foe at the view asked, as before.
		version := p.attachPack()
		for name, side := range map[string]string{"Pup": "party", "Cub": ""} {
			a := map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "wolf", "count": 1.0, "name": name,
				"visibility": "hidden"}
			if side != "" {
				a["side"] = side
			}
			p.send(gm, a)
		}
		if _, side, v := p.combatantOf(p.spawned("Pup")); side != "party" || v != "full" {
			t.Fatalf("the spawned ally joined %s at %s, want party at full", side, v)
		}
		if _, side, v := p.combatantOf(p.spawned("Cub")); side != "foe" || v != "hidden" {
			t.Fatalf("the spawned foe joined %s at %s, want foe at hidden", side, v)
		}
	})
}
