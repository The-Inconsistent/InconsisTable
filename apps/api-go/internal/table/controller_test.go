package table

import (
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// Who runs an ally (house decision #230): the GM names the character whose player runs it; that player's seat asks its
// spends and sends its owner's strikes on its turn, and nothing else of it. Every name is our own invention.

const nobody = "00000000-0000-4000-8000-000000000000"

// newAlliesPlay is the sides fixture with the Wardens as the party side and a beast's "rally beside the wardens", paid
// in momentum while it fights on their side.
func newAlliesPlay(t *testing.T, tx pgx.Tx) *play {
	room := dbtest.NewRoom(t, tx)
	rally := spend("rallyBeside", []any{poolCost("momentum", "1", false)},
		map[string]any{"entities": []any{"beast"}, "if": "ctx.fight.party"})
	room.Pin(t, tx, withSpends(t, sidesFixture(t, partySides()), []any{rally}, 0))
	dbtest.Exec(t, tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 1)`, room.ID)
	return &play{t, tx, room}
}

func setController(combatantID string, actorID any) map[string]any {
	return map[string]any{"type": "encounter.setController", "combatantId": combatantID, "actorId": actorID}
}

// controllerOf is who runs a combatant, "" for the GM.
func (p *play) controllerOf(combatantID string) string {
	p.t.Helper()
	var id *string
	if err := p.tx.QueryRow(p.t.Context(), `SELECT controller_actor_id::text FROM combatant WHERE id = $1`, combatantID).
		Scan(&id); err != nil {
		p.t.Fatal(err)
	}
	if id == nil {
		return ""
	}
	return *id
}

func TestTheGMNamesWhoRunsAnAlly(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newAlliesPlay(t, tx)
		gm := p.room.GM()
		wren, wick := p.character("Wren", 3), p.character("Wick", 2)
		tusk, rook := p.beast("Tusk", 5), p.beast("Rook", 5)
		runner := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
		other := p.room.Seat(t, tx, dbtest.User(t, tx, "Q"), wick)
		p.fill("momentum", 3)
		p.send(gm, map[string]any{"type": "encounter.start"})

		// Only an ally joins with a runner, and only a character of the party runs one.
		p.refused(gm, map[string]any{"type": "encounter.add", "actorIds": []any{rook}, "controllerId": wren}, "notAnAlly")
		p.refused(gm, map[string]any{"type": "encounter.add", "actorIds": []any{tusk}, "side": "wardens", "controllerId": rook},
			"characterNotFound")
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{wren, wick, rook}})
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{tusk}, "side": "wardens", "controllerId": wren})
		ally := p.combatant(tusk)
		if got := p.controllerOf(ally); got != wren {
			t.Fatalf("the ally joined run by %q, want Wren", got)
		}
		// Every seat that receives the ally is told who runs it.
		for _, seat := range []cs.Ctx{runner, other} {
			found := false
			for _, cb := range p.seatView(seat).State.Encounter.Combatants {
				if cb.ActorID == tusk {
					found = cb.ControllerID != nil && *cb.ControllerID == wren
				}
			}
			if !found {
				t.Fatalf("a seat is not told Wren runs the ally")
			}
		}

		p.refused(gm, setController(p.combatant(rook), wren), "notAnAlly")
		p.refused(gm, setController(p.combatant(wick), wren), "notAnAlly") // a character on the party side is no ally
		p.refused(gm, setController(ally, rook), "characterNotFound")
		p.refused(gm, setController(ally, nobody), "characterNotFound")
		p.refused(gm, setController(nobody, wren), "notInFight")
		p.refused(runner, setController(ally, wren), "noPermission")

		// The runner asks the ally's spend; another player may not.
		asked := p.send(runner, ask(tusk, "rallyBeside", nil)).ID
		p.refused(other, ask(tusk, "rallyBeside", nil), "notYourCharacter")
		// Running it is not holding it: its fields, Tests, phase and acquisitions stay its holder's (here the GM's).
		p.refused(runner, map[string]any{"type": "field.set", "actorId": tusk, "field": "level", "value": 2.0}, "notYourCharacter")
		p.refused(runner, map[string]any{"type": "test.report", "callId": nobody, "actorId": tusk,
			"roll": map[string]any{"faces": []any{12.0}}}, "notYourCharacter")
		p.refused(runner, map[string]any{"type": "phase.done", "actorId": tusk}, "notYourCharacter")
		p.refused(runner, map[string]any{"type": "request.send", "actorId": tusk,
			"acquire": map[string]any{"type": "beast", "entry": "boar"}}, "notYourCharacter")

		// The GM hands it to Wick: Wren's ask goes, and only Wick asks for it now.
		handed := p.send(gm, setController(ally, wick)).ID
		if handed == "" {
			t.Fatal("handing the ally on logged nothing")
		}
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM spend_request WHERE id = $1`, asked); n != 0 {
			t.Fatal("the former runner's ask is still there")
		}
		// The room still loads with the step in its log, and HISTORY lists it to the GM.
		if h := dbtest.Must[[]cs.HistoryLine](t)(ReadHistory(t.Context(), tx, gm)); len(h) == 0 || h[0].ID != handed {
			t.Fatalf("the GM's HISTORY does not start with the hand-on: %+v", h)
		}
		p.seatView(runner)
		p.refused(runner, ask(tusk, "rallyBeside", nil), "notYourCharacter")
		id := p.send(other, ask(tusk, "rallyBeside", nil)).ID
		p.send(gm, map[string]any{"type": "request.approve", "id": id})
		wantPool(t, p, "momentum", 2)

		// Undo hands it back to Wren, Redo to Wick again.
		p.send(gm, map[string]any{"type": "event.undo", "actionId": handed})
		if got := p.controllerOf(ally); got != wren {
			t.Fatalf("after Undo the ally is run by %q, want Wren", got)
		}
		p.send(gm, map[string]any{"type": "event.redo", "actionId": handed})
		if got := p.controllerOf(ally); got != wick {
			t.Fatalf("after Redo the ally is run by %q, want Wick", got)
		}

		// The GM takes it back; then deleting the character that runs it hands it to the GM too.
		p.send(gm, setController(ally, nil))
		if got := p.controllerOf(ally); got != "" {
			t.Fatalf("cleared, the ally is run by %q", got)
		}
		named := p.send(gm, setController(ally, wren)).ID
		p.send(gm, map[string]any{"type": "actor.delete", "id": wren})
		if got := p.controllerOf(ally); got != "" {
			t.Fatalf("its runner deleted, the ally is run by %q", got)
		}
		// Undo of naming the deleted runner has nothing to take back: it is passed over, not refused.
		p.send(gm, map[string]any{"type": "event.undo", "actionId": named})
		if got := p.controllerOf(ally); got != "" {
			t.Fatalf("after Undo the ally is run by %q, want the GM", got)
		}
	})
}

// A spawn names its runner as it joins; one named outside a fight is dropped with the side.
func TestASpawnedAllyJoinsWithItsRunner(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSidesPlay(t, tx, partySides())
		gm := p.room.GM()
		version := p.attachPack()
		dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, cite, content_hash, body)
			VALUES ($1, 'boar', 'beast', 'boar', '{}', 'public', 'Fixture p.1', 'h', '{"level": 2}')`, version)
		hero := p.character("Wren", 2)
		spawn := func(name string, over map[string]any) map[string]any {
			a := map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "boar", "count": 1.0, "name": name}
			for k, v := range over {
				a[k] = v
			}
			return a
		}
		p.send(gm, spawn("Early", map[string]any{"side": "wardens", "controllerId": nobody}))
		p.send(gm, map[string]any{"type": "encounter.start"})
		p.refused(gm, spawn("Foe", map[string]any{"controllerId": hero}), "notAnAlly")
		p.refused(gm, spawn("Stray", map[string]any{"side": "wardens", "controllerId": nobody}), "characterNotFound")
		p.send(gm, spawn("Tusk", map[string]any{"side": "wardens", "controllerId": hero}))
		id, _, _ := p.combatantOf(p.spawned("Tusk"))
		if got := p.controllerOf(id); got != hero {
			t.Fatalf("the spawned ally is run by %q, want Wren", got)
		}
	})
}

// The GM hands a player only an ally its codex entry's category lets a player run (house decision #231, on the
// follower fixture of field_test.go); an ally fielded from no entry is unrestricted.
func TestOnlyTheGMRunsAnAllyItsCategoryKeeps(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		r.send(r.gm, map[string]any{"type": "encounter.start"})
		guardEntry := r.person("Gate guard", "guard", "wolf")
		r.send(r.gm, field(guardEntry, map[string]any{"side": "party"}))
		r.send(r.gm, field(r.person("Old Hask", "friend", "lich"), map[string]any{"side": "party"}))
		guard, hask := r.combatant(r.spawned("Gate guard")), r.combatant(r.spawned("Old Hask"))
		r.refused(r.gm, setController(guard, r.hero), "entryGMRuns")
		r.send(r.gm, setController(guard, nil))
		r.send(r.gm, setController(hask, r.hero))
		if got := r.controllerOf(hask); got != r.hero {
			t.Fatalf("the friend is run by %q", got)
		}
		// Its entry deleted, the guard was fielded from none, so a player may run it.
		r.send(r.gm, map[string]any{"type": "codex.delete", "id": guardEntry})
		r.send(r.gm, setController(guard, r.hero))
	})
}

// Under a seated order the party side is the side `party` (the second shape): the player who runs the ally sends its
// owner's strike on the ally's turn only, and nobody else's seat may.
func TestThePlayerWhoRunsAnAllySendsItsStrikeOnItsTurn(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newStrikePlay(t, tx, func(m map[string]any) {
			for _, s := range m["strikes"].([]any) {
				if s := s.(map[string]any); s["id"] == "sweep" {
					s["entities"] = []any{"hero", "brute"}
				}
			}
		})
		gm := p.room.GM()
		hal, ivy := p.hero("Hal", 0, 0), p.hero("Ivy", 0, 0)
		ogre := p.brute("Ogre", 5)
		rats := p.swarm("Rats", 6)
		runner := p.room.Seat(t, tx, dbtest.User(t, tx, "Player"), hal)
		other := p.room.Seat(t, tx, dbtest.User(t, tx, "Other"), ivy)
		next := map[string]any{"type": "rule.op", "primitive": "initiative.seated", "op": "next", "input": map[string]any{}}
		p.send(gm, map[string]any{"type": "encounter.start"})
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{hal}, "side": "party", "visibility": "full"})
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{ogre}, "side": "party", "controllerId": hal})
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{rats}, "side": "foe", "visibility": "full"})
		p.send(gm, next) // Hal's turn
		p.refused(runner, sweepOf(ogre, rats, 9, 0), "strikeNotYourTurn")
		p.send(gm, next) // the Ogre's turn
		p.refused(other, sweepOf(ogre, rats, 9, 0), "notYourCharacter")
		p.send(runner, sweepOf(ogre, rats, 9, 0))
		if m := p.res(rats, "members"); m != 5 {
			t.Fatalf("Rats' members: want 5, got %d", m)
		}
	})
}
