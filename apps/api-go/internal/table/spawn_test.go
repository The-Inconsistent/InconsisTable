package table

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// actor.spawn's view, name and size (house decision #75).

// The play fixture with Vigour as its health track, so a combatant carries a bar and numbers.
func newHealthPlay(t *testing.T, tx pgx.Tx) *play {
	var m map[string]any
	if err := json.Unmarshal([]byte(playFixture(t)), &m); err != nil {
		t.Fatal(err)
	}
	m["health"] = map[string]any{"tracks": []any{map[string]any{"resource": "hp"}}, "states": []any{}, "cite": "Fixture p.9"}
	out, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	room := dbtest.NewRoom(t, tx)
	room.Pin(t, tx, string(out))
	dbtest.Exec(t, tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 1)`, room.ID)
	return &play{t, tx, room}
}

// Spawned into a running fight at each view: a player receives nothing of a hidden one, a bar and no numbers of a bar
// one, the numbers of a full one; with no view said they arrive hidden, as before.
func TestSpawnJoinsARunningFightAtTheViewItSays(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHealthPlay(t, tx)
		gm := p.room.GM()
		version := p.attachPack()
		ash := p.character("Ash", 2)
		p.send(gm, map[string]any{"type": "encounter.start"})
		spawn := func(name string, over map[string]any) {
			a := map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "wolf", "count": 1.0, "name": name}
			for k, v := range over {
				a[k] = v
			}
			p.send(gm, a)
		}
		spawn("Lurker", nil)
		spawn("Shade", map[string]any{"visibility": "hidden"})
		spawn("Howler", map[string]any{"visibility": "bar"})
		spawn("Alpha", map[string]any{"visibility": "full"})

		player := p.room.Seat(t, tx, dbtest.User(t, tx, "Pl"), ash)
		got := map[string]cs.Combatant{}
		for _, cb := range p.seatView(player).State.Encounter.Combatants {
			got[cb.Name] = cb
		}
		if len(got) != 2 {
			t.Fatalf("the player receives %d combatants, want the bar one and the full one: %+v", len(got), got)
		}
		if howler, ok := got["Howler"]; !ok || howler.Bar == nil || howler.HP != nil || howler.Visibility != "bar" {
			t.Fatalf("the bar creature arrives as %+v (present %v), want a bar and no numbers", howler, ok)
		}
		if alpha, ok := got["Alpha"]; !ok || alpha.HP == nil || alpha.Visibility != "full" {
			t.Fatalf("the full creature arrives as %+v (present %v), want its numbers", alpha, ok)
		}
		views := map[string]string{}
		for _, cb := range p.seatView(gm).State.Encounter.Combatants {
			views[cb.Name] = cb.Visibility
		}
		if views["Lurker"] != "hidden" || views["Shade"] != "hidden" {
			t.Fatalf("the hidden ones are %v", views)
		}
	})
}

// A name stands in for the entry's own and is numbered the same way, after the ones already at the table; one creature
// alone takes it bare while nobody carries it (house decision #78); with no fight the creatures are placed and join
// nothing.
func TestSpawnTakesANameAndPlacesUpToFifty(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newPlay(t, tx)
		gm := p.room.GM()
		version := p.attachPack()
		spawn := func(count int, over map[string]any) map[string]any {
			a := map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "wolf", "count": float64(count)}
			for k, v := range over {
				a[k] = v
			}
			return a
		}
		named := func(prefix string) int {
			return dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM actor WHERE campaign_id = $1 AND name LIKE $2`,
				p.room.ID, prefix+" %")
		}
		p.send(gm, spawn(2, map[string]any{"name": " Grey Pack ", "visibility": "full"}))
		p.send(gm, spawn(1, map[string]any{"name": "Grey Pack"}))
		for _, name := range []string{"Grey Pack 1", "Grey Pack 2", "Grey Pack"} {
			if dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM actor WHERE campaign_id = $1 AND name = $2`, p.room.ID, name) != 1 {
				t.Fatalf("no %q", name)
			}
		}
		if named("wolf") != 0 {
			t.Fatalf("a named spawn took the entry's name")
		}
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM combatant c JOIN encounter e ON e.id = c.encounter_id
			WHERE e.campaign_id = $1`, p.room.ID); n != 0 {
			t.Fatalf("with no fight %d combatants were made", n)
		}

		p.send(gm, spawn(50, nil))
		if named("wolf") != 50 {
			t.Fatalf("50 wolves placed as %d", named("wolf"))
		}
		for _, bad := range []map[string]any{spawn(51, nil), spawn(1, map[string]any{"name": " "}),
			spawn(1, map[string]any{"visibility": "stats"})} {
			if _, issues := cs.ParseAction(bad); len(issues) == 0 {
				t.Fatalf("%v parses", bad)
			}
		}
	})
}

// One creature spawned under a name takes it as it is; once an actor carries that name, the next one is numbered after
// the highest number of it, as several at once are. Without a name, or as a mob, nothing changed (house decision #78).
func TestALoneNamedCreatureTakesItsNameBare(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newPlay(t, tx)
		gm := p.room.GM()
		version := p.attachPack()
		spawn := func(count int, over map[string]any) {
			a := map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "wolf", "count": float64(count)}
			for k, v := range over {
				a[k] = v
			}
			p.send(gm, a)
		}
		names := func() []string {
			rows, err := tx.Query(context.Background(),
				`SELECT name FROM actor WHERE campaign_id = $1 AND kind = 'creature' ORDER BY id`, p.room.ID)
			if err != nil {
				t.Fatal(err)
			}
			out, err := pgx.CollectRows(rows, pgx.RowTo[string])
			if err != nil {
				t.Fatal(err)
			}
			return out
		}
		spawn(1, map[string]any{"name": "Brute"})
		spawn(1, map[string]any{"name": "Brute"})
		spawn(2, map[string]any{"name": "Brute"})
		spawn(1, map[string]any{"name": "Brute"})
		spawn(1, nil)
		spawn(1, nil)
		spawn(2, map[string]any{"name": "Pair"})
		want := []string{"Brute", "Brute 1", "Brute 2", "Brute 3", "Brute 4", "wolf 1", "wolf 2", "Pair 1", "Pair 2"}
		if got := names(); !slices.Equal(got, want) {
			t.Fatalf("names = %v, want %v", got, want)
		}
	})
}

// A spawn reads as one line in HISTORY and in the fight's log (house decision #238): what was spawned and how many, with
// none of the creatures' own starting writes. Undo removes the creatures and the line stays, undone.
func TestASpawnIsOneLineInTheLogs(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHealthPlay(t, tx)
		gm := p.room.GM()
		version := p.attachPack()
		p.send(gm, map[string]any{"type": "encounter.start"})
		made := p.send(gm, map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "wolf", "count": 2.0, "name": "Sample Goblin"}).ID
		ids := []string{p.spawned("Sample Goblin 1"), p.spawned("Sample Goblin 2")}
		wrote := func() int {
			return dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM session_event WHERE campaign_id = $1 AND type = 'delta'
				AND action_id = $2 AND payload->'target'->>'actorId' = ANY($3::text[])`, p.room.ID, made, ids)
		}
		if wrote() == 0 {
			t.Fatalf("the spawn logged no starting writes: the test would prove nothing")
		}
		history := dbtest.Must[[]cs.HistoryLine](t)(ReadHistory(t.Context(), tx, gm))
		fight := p.seatView(gm).State.Encounter.Log
		if len(history) == 0 || history[0].ID != made || len(fight) == 0 || fight[0].ID != made {
			t.Fatalf("the spawn is not the newest line: %+v / %+v", history, fight)
		}
		if s := history[0].Spawn; s == nil || s.Name != "Sample Goblin" || s.Count != 2 || len(history[0].Writes) != 0 {
			t.Fatalf("HISTORY: spawn %+v, %d writes", history[0].Spawn, len(history[0].Writes))
		}
		if s := fight[0].Spawn; s == nil || s.Name != "Sample Goblin" || s.Count != 2 || len(fight[0].Writes) != 0 {
			t.Fatalf("the fight's log: spawn %+v, %d writes", fight[0].Spawn, len(fight[0].Writes))
		}

		p.send(gm, map[string]any{"type": "event.undo", "actionId": made})
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM session_event WHERE campaign_id = $1 AND action_id = $2
			AND type = 'delta' AND undone_by IS NULL`, p.room.ID, made); n != 0 {
			t.Fatalf("after Undo %d writes of the spawn stand", n)
		}
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM actor WHERE id::text = ANY($1::text[])`, ids); n != 0 {
			t.Fatalf("after Undo %d of the creatures stay", n)
		}
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM actor_field WHERE actor_id::text = ANY($1::text[])`, ids); n != 0 {
			t.Fatalf("after Undo the creatures keep %d field rows", n)
		}
		if h := dbtest.Must[[]cs.HistoryLine](t)(ReadHistory(t.Context(), tx, gm)); !h[0].Undone || h[0].Spawn == nil {
			t.Fatalf("the spawn's line after Undo: %+v", h[0])
		}
	})
}

// Two beasts added to a sides fight, as a named spawn; returns the action and the creatures.
func (p *play) addBoars(version string) (action string, boars [2]string) {
	p.t.Helper()
	action = p.send(p.room.GM(), map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "boar", "count": 2.0,
		"name": "Sample Boar"}).ID
	return action, [2]string{p.spawned("Sample Boar 1"), p.spawned("Sample Boar 2")}
}

// A sides fight with a pack that has a beast entry, and its three characters in it.
func newBoarPlay(t *testing.T, tx pgx.Tx) (p *play, version string, w1, w2, r1 string) {
	p = newSidesPlay(t, tx, nil)
	version = p.attachPack()
	dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, cite, content_hash, body)
		VALUES ($1, 'boar', 'beast', 'boar', '{}', 'public', 'Fixture p.1', 'h', '{"level": 2}')`, version)
	w1, w2, r1 = p.sidesFight()
	return
}

func (p *play) actorsLeft(ids []string) int {
	return dbtest.Scalar[int](p.t, p.tx, `SELECT count(*)::int FROM actor WHERE id::text = ANY($1::text[])`, ids)
}

// Undo of a spawn removes the creatures (house decision #238, owner 2026-12-17): the actors, and in a fight their
// combatants, with the order renumbered; the line stays in HISTORY, undone.
func TestUndoOfASpawnRemovesTheCreaturesAndTheirPlaceInTheFight(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, version, _, _, _ := newBoarPlay(t, tx)
		gm := p.room.GM()
		made, boars := p.addBoars(version)
		if n := len(p.enc().Combatants); n != 5 {
			t.Fatalf("%d combatants after the spawn, want 5", n)
		}
		p.send(gm, undoLine(made))
		if n := p.actorsLeft(boars[:]); n != 0 {
			t.Fatalf("%d creatures stay", n)
		}
		got := p.enc().Combatants
		if len(got) != 3 {
			t.Fatalf("%d combatants after Undo, want 3", len(got))
		}
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM combatant c JOIN encounter e ON e.id = c.encounter_id
			WHERE e.active AND c.ord < 3`); n != 3 {
			t.Fatalf("the order is not numbered 0 to 2 again: %d of 3", n)
		}
		h := dbtest.Must[[]cs.HistoryLine](t)(ReadHistory(t.Context(), tx, gm))
		if h[0].ID != made || !h[0].Undone || h[0].Spawn == nil || h[0].Spawn.Count != 2 {
			t.Fatalf("HISTORY after Undo: %+v", h[0])
		}
	})
}

// With no fight the creatures go the same way, and plain UNDO takes the newest spawn.
func TestUndoOfASpawnWithNoFightRemovesTheCreatures(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newHealthPlay(t, tx)
		gm := p.room.GM()
		version := p.attachPack()
		p.send(gm, map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "wolf", "count": 2.0, "name": "Sample Goblin"})
		ids := []string{p.spawned("Sample Goblin 1"), p.spawned("Sample Goblin 2")}
		p.send(gm, undo)
		if n := p.actorsLeft(ids); n != 0 {
			t.Fatalf("%d creatures stay", n)
		}
	})
}

// A later step that involves a creature refuses the undo, naming it; once that is undone the spawn goes.
func TestUndoOfASpawnWaitsForALaterStepOnItsCreatures(t *testing.T) {
	refusedBy := func(p *play, action map[string]any, blocker string) {
		t.Helper()
		_, err := p.try(p.room.GM(), action)
		var refusal *cs.Error
		if !errors.As(err, &refusal) || refusal.Code != "undoLaterFirst" || refusal.Params["actionId"] != blocker {
			t.Fatalf("want undoLaterFirst naming %s, got %v", blocker, err)
		}
	}
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, version, _, _, _ := newBoarPlay(t, tx)
		gm := p.room.GM()
		made, boars := p.addBoars(version)
		p.hit(boars[0], -1)
		wound := p.newest()
		refusedBy(p, undoLine(made), wound)
		if n := p.actorsLeft(boars[:]); n != 2 {
			t.Fatalf("a refused undo removed creatures: %d left", n)
		}
		p.send(gm, undoLine(wound))
		p.send(gm, undoLine(made))
		if n := p.actorsLeft(boars[:]); n != 0 {
			t.Fatalf("%d creatures stay", n)
		}
	})
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, version, w1, _, _ := newBoarPlay(t, tx)
		gm := p.room.GM()
		made, boars := p.addBoars(version)
		p.send(gm, pick(w1))
		p.send(gm, sidesOp("next", map[string]any{}))
		p.send(gm, pick(boars[1]))
		turnStep := p.newest()
		refusedBy(p, undoLine(made), turnStep)
		p.send(gm, undoLine(turnStep))
		p.send(gm, undoLine(made))
		if n := p.actorsLeft(boars[:]); n != 0 {
			t.Fatalf("%d creatures stay", n)
		}
	})
}

// TURN BACK goes newest first, so a turn in which creatures were added takes them out with the rest.
func TestTurnBackOverASpawnRemovesTheCreatures(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, version, w1, _, _ := newBoarPlay(t, tx)
		gm := p.room.GM()
		p.send(gm, pick(w1))
		_, boars := p.addBoars(version)
		p.hit(boars[0], -1)
		p.send(gm, turnBack)
		if n := p.actorsLeft(boars[:]); n != 0 {
			t.Fatalf("%d creatures stay after TURN BACK", n)
		}
		p.wantCurrent(nil)
		if n := len(p.enc().Combatants); n != 3 {
			t.Fatalf("%d combatants after TURN BACK, want 3", n)
		}
	})
}

// The creatures are gone, so REDO of the undo is refused in words, and a creature deleted by hand does not stop the
// undo of the other.
func TestRedoOfASpawnUndoIsRefusedAndADeletedCreatureIsPassedOver(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, version, _, _, _ := newBoarPlay(t, tx)
		gm := p.room.GM()
		made, boars := p.addBoars(version)
		p.send(gm, map[string]any{"type": "actor.delete", "id": boars[0]})
		p.send(gm, undoLine(made))
		if n := p.actorsLeft(boars[:]); n != 0 {
			t.Fatalf("%d creatures stay", n)
		}
		p.refused(gm, map[string]any{"type": "event.redo", "actionId": made}, "cantRedoSpawn")
	})
}
