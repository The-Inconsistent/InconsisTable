package table

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// Deleting a character that is in the running fight passes the turn on as removing it from the fight does (issue #413).
// Every name is our own invention.

// orderFixture is the two-type play fixture with this turn order and phases, and a condition for each expiry.
func orderFixture(t *testing.T, initiative map[string]any, phases ...any) string {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(scopedFixture(t)), &m); err != nil {
		t.Fatal(err)
	}
	m["conditions"] = []any{
		map[string]any{"id": "staggered", "label": "Staggered", "cite": "Fixture p.8", "duration": "ownTurnEnd"},
		map[string]any{"id": "dazed", "label": "Dazed", "cite": "Fixture p.8", "duration": "roundEnd"},
	}
	m["initiative"] = initiative
	if len(phases) > 0 {
		m["phases"] = phases
	}
	out, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func rankedOrder() map[string]any {
	return map[string]any{"strategy": "ranked", "score": "level", "cite": "Fixture p.4"}
}

func seatedOrder() map[string]any {
	return map[string]any{"strategy": "seated", "firstPlayer": "rotate", "cite": "Fixture p.4"}
}

func phase(id, mode string) any {
	return map[string]any{"id": id, "label": id, "mode": mode, "cite": "Fixture p.4"}
}

func planThenAct() []any { return []any{phase("plan", "simultaneous"), phase("act", "turns")} }

// newOrderPlay is a running fight of Ash, Bo and Cy, in that order, with this many turn steps taken.
func newOrderPlay(t *testing.T, tx pgx.Tx, manifest string, steps int) (*play, map[string]string) {
	t.Helper()
	room := dbtest.NewRoom(t, tx)
	room.Pin(t, tx, manifest)
	p := &play{t, tx, room}
	p.startSession()
	gm := room.GM()
	ids := map[string]string{}
	p.send(gm, map[string]any{"type": "encounter.start"})
	for _, name := range []string{"Ash", "Bo", "Cy"} {
		ids[name] = p.character(name, 2)
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{ids[name]}, "side": "party"})
	}
	for range steps {
		p.send(gm, map[string]any{"type": "turn.next"})
	}
	return p, ids
}

// at is the turn as "round/phase/who acts/first player", in names.
func (p *play) at(ids map[string]string) string {
	p.t.Helper()
	name := func(id *string) string {
		for n, known := range ids {
			if id != nil && *id == known {
				return n
			}
		}
		return ""
	}
	turn := p.turn()
	phase := ""
	if turn.PhaseID != nil {
		phase = *turn.PhaseID
	}
	return fmt.Sprintf("%v/%s/%s/%s", turn.Round, phase, name(turn.CurrentID), name(turn.FirstID))
}

func deletes(id string) map[string]any { return map[string]any{"type": "actor.delete", "id": id} }

func TestDeletingACombatantPassesTheTurnOnAsRemovingItDoes(t *testing.T) {
	cases := []struct {
		name       string
		initiative map[string]any
		phases     []any
		steps      int
		leaves     string
		before     string
		after      string
		next       string // after one more turn.next
	}{
		{"ranked, the one acting", rankedOrder(), nil, 2, "Bo", "1//Bo/", "1//Cy/", "2//Ash/"},
		{"ranked, the last of the order acting", rankedOrder(), nil, 3, "Cy", "1//Cy/", "2//Ash/", "2//Bo/"},
		{"ranked, one not acting", rankedOrder(), nil, 2, "Ash", "1//Bo/", "1//Bo/", "1//Cy/"},
		{"seated, the one acting", seatedOrder(), nil, 2, "Bo", "1//Bo/Ash", "1//Cy/Ash", "2//Cy/Cy"},
		{"seated, the last of the round acting", seatedOrder(), nil, 3, "Cy", "1//Cy/Ash", "2//Bo/Bo", "2//Ash/Bo"},
		{"seated, the first player acting", seatedOrder(), nil, 1, "Ash", "1//Ash/Ash", "1//Bo/Bo", "1//Cy/Bo"},
		{"seated, the first player not acting", seatedOrder(), nil, 2, "Ash", "1//Bo/Ash", "1//Bo/Bo", "1//Cy/Bo"},
		{"ranked with phases, the one acting", rankedOrder(), planThenAct(), 2, "Bo", "1/act/Bo/", "1/act/Cy/", "2/plan//"},
		{"ranked with phases, the last of the round acting", rankedOrder(), planThenAct(), 3, "Cy", "1/act/Cy/", "2/plan//", "2/act/Ash/"},
		{"ranked with phases, the last before a phase played at once", rankedOrder(),
			[]any{phase("act", "turns"), phase("close", "simultaneous")}, 3, "Cy", "1/act/Cy/", "1/close//", "2/act/Ash/"},
		{"ranked with phases, the last before a phase of turns", rankedOrder(),
			[]any{phase("a", "turns"), phase("b", "turns")}, 3, "Cy", "1/a/Cy/", "1/b/Ash/", "1/b/Bo/"},
		{"phases, the one acting", seatedOrder(), planThenAct(), 2, "Bo", "1/act/Bo/Ash", "1/act/Cy/Ash", "2/plan//Cy"},
		{"phases, the last of the round acting", seatedOrder(), planThenAct(), 3, "Cy", "1/act/Cy/Ash", "2/plan//Bo", "2/act/Bo/Bo"},
		{"phases, a phase played at once", seatedOrder(), planThenAct(), 0, "Ash", "1/plan//Ash", "1/plan//Bo", "1/act/Bo/Bo"},
	}
	ways := map[string]func(p *play, id string) map[string]any{
		"removed": func(p *play, id string) map[string]any {
			return map[string]any{"type": "encounter.remove", "combatantId": p.combatant(id)}
		},
		"deleted": func(_ *play, id string) map[string]any { return deletes(id) },
	}
	for _, c := range cases {
		for way, leave := range ways {
			t.Run(c.name+", "+way, func(t *testing.T) {
				dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
					p, ids := newOrderPlay(t, tx, orderFixture(t, c.initiative, c.phases...), c.steps)
					want := func(when, want string) {
						t.Helper()
						if got := p.at(ids); got != want {
							t.Fatalf("%s: want %s, got %s", when, want, got)
						}
					}
					want("before", c.before)
					p.send(p.room.GM(), leave(p, ids[c.leaves]))
					want("after", c.after)
					p.send(p.room.GM(), map[string]any{"type": "turn.next"})
					want("next", c.next)
				})
			})
		}
	}
}

// Under a sides order nobody acts then, as when it is removed: the turn does not pass on (house decision #60).
func TestDeletingTheOneActingInASidesOrderLeavesNobodyActing(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSidesPlay(t, tx, nil)
		w1, w2, r1 := p.sidesFight()
		p.send(p.room.GM(), pick(w1))
		p.send(p.room.GM(), deletes(w1))
		p.wantCurrent(nil)
		if got := p.turn().Order; !slices.Equal(got, []string{w2, r1}) {
			t.Fatalf("left in the fight: %v", got)
		}
	})
}

// The last one in the fight, and a character that is in no fight, are deleted as before.
func TestDeletingTheOnlyCombatantAndOneOutsideTheFight(t *testing.T) {
	for _, manifest := range []string{orderFixture(t, rankedOrder()), orderFixture(t, seatedOrder()),
		orderFixture(t, seatedOrder(), planThenAct()...)} {
		dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
			p, ids := newOrderPlay(t, tx, manifest, 2)
			gm := p.room.GM()
			before := p.at(ids)
			p.send(gm, deletes(p.character("Dee", 2)))
			if got := p.at(ids); got != before {
				t.Fatalf("one outside the fight moved the turn from %s to %s", before, got)
			}
			for _, name := range []string{"Ash", "Bo", "Cy"} {
				p.send(gm, deletes(ids[name]))
			}
			if turn := p.turn(); len(turn.Order) != 0 || turn.CurrentID != nil || turn.FirstID != nil {
				t.Fatalf("an empty fight still has a turn: %+v", turn)
			}
		})
	}
}

// The last of a ranked order leaves on their turn: the round ends, so its conditions tick, once (house decision #27).
// Between sessions the round moves on and nothing ticks (#28); a co-GM without the combat scope may still delete.
func TestTheLastOfARankedOrderLeavingEndsTheRound(t *testing.T) {
	remove := func(p *play, id string) map[string]any {
		return map[string]any{"type": "encounter.remove", "combatantId": p.combatant(id)}
	}
	deleted := func(_ *play, id string) map[string]any { return deletes(id) }
	for _, c := range []struct {
		name   string
		leave  func(*play, string) map[string]any
		as     func(*play) cs.Ctx
		paused bool
		held   int
	}{
		{"removed", remove, func(p *play) cs.Ctx { return p.room.GM() }, false, 0},
		{"deleted", deleted, func(p *play) cs.Ctx { return p.room.GM() }, false, 0},
		{"deleted by a co-GM of the party", deleted, partyCoGM, false, 0},
		{"deleted between sessions", deleted, func(p *play) cs.Ctx { return p.room.GM() }, true, 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
				p, ids := newOrderPlay(t, tx, orderFixture(t, rankedOrder()), 3)
				rook := p.beast("Rook", 5) // a creature outside the fight, which only the GM may edit
				p.addCondition(rook, "dazed")
				if c.paused {
					dbtest.Exec(t, tx, `UPDATE session SET ended_at = now() WHERE campaign_id = $1`, p.room.ID)
				}
				p.send(c.as(p), c.leave(p, ids["Cy"]))
				if got := p.at(ids); got != "2//Ash/" {
					t.Fatalf("the turn is at %s", got)
				}
				if n := p.conditions(rook); n != c.held {
					t.Fatalf("Rook holds %d conditions, want %d", n, c.held)
				}
				if c.paused {
					return
				}
				// Undo takes the round's end back; the turn cannot return to the one who left.
				p.send(p.room.GM(), map[string]any{"type": "event.undo"})
				if got, n := p.at(ids), p.conditions(rook); got != "1//Ash/" || n != 1 {
					t.Fatalf("after Undo the turn is at %s and Rook holds %d conditions", got, n)
				}
			})
		})
	}
}

// Between sessions a character can still be deleted. The turn passes on, and no condition ticks (house decision #28).
func TestDeletingTheOneActingBetweenSessionsTicksNothing(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, ids := newOrderPlay(t, tx, orderFixture(t, seatedOrder(), planThenAct()...), 3)
		gm := p.room.GM()
		p.addCondition(ids["Ash"], "dazed")
		dbtest.Exec(t, tx, `UPDATE session SET ended_at = now() WHERE campaign_id = $1`, p.room.ID)
		p.refused(gm, map[string]any{"type": "encounter.remove", "combatantId": p.combatant(ids["Cy"])}, "sessionPaused")
		p.send(gm, deletes(ids["Cy"]))
		if got := p.at(ids); got != "2/plan//Bo" {
			t.Fatalf("the turn is at %s", got)
		}
		if n := p.conditions(ids["Ash"]); n != 1 {
			t.Fatalf("Ash holds %d conditions, want the 1 that has not ticked", n)
		}
	})
}

// A co-GM who keeps the party but does not run the fight may delete a character, so the round's end that follows
// ticks a creature's condition without asking whether that seat may edit the creature.
func TestACoGMOfThePartyDeletesTheOneActing(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, ids := newOrderPlay(t, tx, orderFixture(t, seatedOrder(), planThenAct()...), 0)
		gm := p.room.GM()
		rook := p.beast("Rook", 5)
		p.send(gm, map[string]any{"type": "encounter.add", "actorIds": []any{rook}, "side": "foe"})
		p.send(gm, map[string]any{"type": "encounter.move", "combatantId": p.combatant(ids["Cy"]), "direction": "down"})
		p.addCondition(rook, "dazed")
		for range 4 { // out of plan to Ash, then Bo, Rook and Cy
			p.send(gm, map[string]any{"type": "turn.next"})
		}
		cy := ids["Cy"]
		p.wantCurrent(&cy)
		co := partyCoGM(p)
		p.refused(co, map[string]any{"type": "encounter.remove", "combatantId": p.combatant(ids["Cy"])}, "noPermission")
		p.send(co, deletes(ids["Cy"]))
		if got := p.at(ids); got != "2/plan//Bo" {
			t.Fatalf("the turn is at %s", got)
		}
		if n := p.conditions(rook); n != 0 {
			t.Fatalf("Rook still holds %d conditions at the round's end", n)
		}
	})
}

// A phase of the round is still to come when the last of a ranked order leaves, so what ends with the round stays; when
// it was the last phase it ends, except between sessions (house decisions #27, #28 and #37).
func TestTheLastOfARankedOrderLeavingEndsOnlyItsPhase(t *testing.T) {
	for _, c := range []struct {
		name   string
		phases []any
		paused bool
		at     string
		held   int
	}{
		{"a phase to come", []any{phase("act", "turns"), phase("close", "simultaneous")}, false, "1/close//", 1},
		{"the last phase", planThenAct(), false, "2/plan//", 0},
		{"the last phase, between sessions", planThenAct(), true, "2/plan//", 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
				p, ids := newOrderPlay(t, tx, orderFixture(t, rankedOrder(), c.phases...), 3)
				p.addCondition(ids["Ash"], "dazed")
				if c.paused {
					dbtest.Exec(t, tx, `UPDATE session SET ended_at = now() WHERE campaign_id = $1`, p.room.ID)
				}
				p.send(p.room.GM(), deletes(ids["Cy"]))
				if got, n := p.at(ids), p.conditions(ids["Ash"]); got != c.at || n != c.held {
					t.Fatalf("the turn is at %s and Ash holds %d conditions, want %s and %d", got, n, c.at, c.held)
				}
			})
		})
	}
}

// A ruleset that rolls initiative again each round cannot start the next one yet: the last one may still leave, and
// nobody acts.
func TestTheLastOfAnOrderRolledEachRoundMayLeave(t *testing.T) {
	order := rankedOrder()
	order["rerollEachRound"] = true
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p, ids := newOrderPlay(t, tx, orderFixture(t, order), 0)
		for range 3 {
			p.send(p.room.GM(), map[string]any{"type": "rule.op", "primitive": "initiative.ranked", "op": "next", "input": map[string]any{}})
		}
		if got := p.at(ids); got != "1//Cy/" {
			t.Fatalf("before: %s", got)
		}
		p.send(p.room.GM(), deletes(ids["Cy"]))
		if got := p.at(ids); got != "1///" {
			t.Fatalf("after: %s", got)
		}
	})
}

// Undoing a spawn takes the creature back out without ending the round, even when it was last and acting: nobody acts.
func TestUndoingASpawnNeverEndsTheRound(t *testing.T) {
	for way, leave := range map[string]func(*play, string) map[string]any{
		"removed": func(p *play, id string) map[string]any {
			return map[string]any{"type": "encounter.remove", "combatantId": p.combatant(id)}
		},
		"deleted": func(_ *play, id string) map[string]any { return deletes(id) },
	} {
		t.Run("the one before it "+way, func(t *testing.T) {
			dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
				p, ids := newOrderPlay(t, tx, orderFixture(t, rankedOrder()), 3)
				gm := p.room.GM()
				version := p.attachPack()
				dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, cite, content_hash, body)
					VALUES ($1, 'boar', 'beast', 'boar', '{}', 'public', 'Fixture p.1', 'h', '{"level": 2}')`, version)
				made := p.send(gm, map[string]any{"type": "actor.spawn", "packVersionId": version, "key": "boar",
					"count": 1.0, "name": "Sample Boar"}).ID
				p.addCondition(ids["Ash"], "dazed")
				p.send(gm, leave(p, ids["Cy"])) // the boar is up, and last
				p.send(gm, undoLine(made))
				if got, n := p.at(ids), p.conditions(ids["Ash"]); got != "1///" || n != 1 {
					t.Fatalf("the turn is at %s and Ash holds %d conditions, want 1/// and 1", got, n)
				}
			})
		})
	}
}

// Whoever may remove a combatant may do so on its turn even when the round's end takes a condition that seat may not
// edit, in a room without a GM too; TURN NEXT still refuses the same seat (house decision #53, owner 2026-12-30).
func TestRemovingTheOneActingIsNotAskedForTheConditionsThatEnd(t *testing.T) {
	seats := map[string]struct {
		mode string
		as   func(p *play, holds string) cs.Ctx
	}{
		"a co-GM of the fight": {"gm", func(p *play, _ string) cs.Ctx { return coGM(p, "combat") }},
		"a player without a GM": {"gmless", func(p *play, holds string) cs.Ctx {
			return p.room.Seat(p.t, p.tx, dbtest.User(p.t, p.tx, "Player"), holds)
		}},
		"a guest without a GM": {"gmless", func(p *play, holds string) cs.Ctx {
			c := p.room.GM()
			c.UserID, c.Creator = nil, false
			c.Seat = cs.Seat{Kind: cs.SeatToken, Role: "player", CharacterIDs: []string{holds}}
			return c
		}},
	}
	orders := map[string]string{
		"ranked": orderFixture(t, rankedOrder()),
		"phases": orderFixture(t, seatedOrder(), planThenAct()...),
	}
	for order, manifest := range orders {
		for who, seat := range seats {
			t.Run(order+", "+who, func(t *testing.T) {
				dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
					p, ids := newOrderPlay(t, tx, manifest, 3)
					p.addCondition(ids["Ash"], "dazed") // `gm`, on a character the seat does not hold
					dbtest.Exec(t, tx, `UPDATE campaign SET table_mode = $1 WHERE id = $2`, seat.mode, p.room.ID)
					c := seat.as(p, ids["Bo"])

					// A refusal rolls back, as the gateway's transaction does.
					nested := dbtest.Must[pgx.Tx](t)(tx.Begin(t.Context()))
					(&play{t, nested, p.room}).refused(c, map[string]any{"type": "turn.next"}, "notYourCharacter")
					if err := nested.Rollback(t.Context()); err != nil {
						t.Fatal(err)
					}

					p.send(c, map[string]any{"type": "encounter.remove", "combatantId": p.combatant(ids["Cy"])})
					if turn := p.turn(); turn.Round != 2 {
						t.Fatalf("the turn is at %s", p.at(ids))
					}
					if n := p.conditions(ids["Ash"]); n != 0 {
						t.Fatalf("Ash still holds %d conditions", n)
					}
				})
			})
		}
	}
}

func partyCoGM(p *play) cs.Ctx { return coGM(p, "party") }

func coGM(p *play, scope string) cs.Ctx {
	c := p.room.GM()
	co := dbtest.User(p.t, p.tx, "Co")
	c.UserID = &co
	c.Seat = cs.Seat{Kind: cs.SeatMember, Role: "cogm", Scopes: []string{scope}}
	return c
}
