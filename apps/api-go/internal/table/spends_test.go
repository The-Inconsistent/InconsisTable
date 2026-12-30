package table

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// Spends (house decision #84) on the invented sides and harm fixtures: asked, approved, refused, cleared, done in one
// tap, and undone whole.

// withSpends adds spends (and requests.max) to a fixture's JSON.
func withSpends(t *testing.T, fixture string, spends []any, max float64) string {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(fixture), &m); err != nil {
		t.Fatal(err)
	}
	m["spends"] = spends
	if max > 0 {
		m["requests"] = map[string]any{"max": max}
	}
	if extra, ok := m["resources"].([]any); ok && m["id"] == "fixture-harm" {
		m["resources"] = append(extra, map[string]any{"id": "resolve", "label": "Resolve", "cite": "Fixture p.8",
			"scope": "entity", "entities": []any{"hero"}, "max": "3", "visibility": "party"})
	}
	out, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func spend(id string, cost []any, more map[string]any) map[string]any {
	s := map[string]any{"id": id, "label": id, "cite": "Fixture p.9", "entities": []any{"character"}, "cost": cost}
	for k, v := range more {
		s[k] = v
	}
	return s
}

func poolCost(pool string, amount string, byRun bool) map[string]any {
	return map[string]any{"pool": pool, "amount": amount, "byRun": byRun}
}

var sidesSpends = []any{
	spend("rally", []any{poolCost("momentum", "ctx.dice", false)},
		map[string]any{"inputs": map[string]any{"dice": map[string]any{"label": "Dice", "min": 1, "max": "3"}}}),
	spend("jump", []any{poolCost("momentum", "1", true)}, map[string]any{"if": "ctx.fight.in",
		"run":     []any{map[string]any{"primitive": "initiative.sides", "op": "seize", "input": map[string]any{"id": "ctx.self"}}},
		"clearOn": []any{"encounterEnd"}}),
	spend("shake", []any{poolCost("momentum", "2", true)}, map[string]any{"if": "ctx.fight.barred",
		"run": []any{map[string]any{"primitive": "initiative.sides", "op": "lift", "input": map[string]any{"id": "ctx.self"}}}}),
}

func newSpendsPlay(t *testing.T, tx pgx.Tx, max float64) *play {
	room := dbtest.NewRoom(t, tx)
	room.Pin(t, tx, withSpends(t, sidesFixture(t, nil), sidesSpends, max))
	dbtest.Exec(t, tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 1)`, room.ID)
	return &play{t, tx, room}
}

func ask(actorID, spendID string, inputs map[string]any) map[string]any {
	a := map[string]any{"type": "request.send", "actorId": actorID, "spendId": spendID}
	if inputs != nil {
		a["inputs"] = inputs
	}
	return a
}

func doSpend(actorID, spendID string, inputs map[string]any) map[string]any {
	a := ask(actorID, spendID, inputs)
	a["type"] = "spend.do"
	return a
}

func (p *play) requestStatus(id string) string {
	return dbtest.Scalar[string](p.t, p.tx, `SELECT status FROM spend_request WHERE id = $1`, id)
}

func TestAPoolSpendIsAskedSeenByThePartyAndPaidAtApproval(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 0)
		gm := p.room.GM()
		wren, wick := p.character("Wren", 3), p.character("Wick", 2)
		asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
		other := p.room.Seat(t, tx, dbtest.User(t, tx, "Q"), wick)
		p.fill("momentum", 3)

		p.refused(asker, ask(wren, "rally", map[string]any{"dice": 4.0}), "badInput")
		p.refused(asker, ask(wick, "rally", map[string]any{"dice": 1.0}), "notYourCharacter")
		p.refused(asker, map[string]any{"type": "request.send", "actorId": wren, "spendId": "rally", "amount": 1.0}, "requestKind")
		p.refused(asker, ask(wren, "jump", nil), "spendNotNow")
		id := p.send(asker, ask(wren, "rally", map[string]any{"dice": 2.0})).ID
		p.refused(asker, ask(wren, "rally", map[string]any{"dice": 1.0}), "spendAsked")

		seen := p.seatView(other).State.Requests
		if len(seen) != 1 || seen[0].ID != id || seen[0].SpendID == nil || *seen[0].SpendID != "rally" {
			t.Fatalf("the other player sees the ask on the party's pool: %+v", seen)
		}
		p.refused(other, map[string]any{"type": "request.cancel", "id": id}, "requestNotFound")

		p.send(gm, map[string]any{"type": "request.approve", "id": id})
		wantPool(t, p, "momentum", 1)
		if got := p.requestStatus(id); got != "approved" {
			t.Fatalf("approved: got %s", got)
		}
	})
}

// Abandoning a session cancels every ask left waiting, one an Undo put back to waiting included, whoever abandons it and
// whoever asked (house decision #85): no old ask is approved between sessions, where Undo cannot take it back (issue
// #493), nor in the next session (issue #412).
func TestAbandoningASessionCancelsTheAsksItLeaves(t *testing.T) {
	for _, by := range []string{"gm", "cogm", "admin"} {
		t.Run(by, func(t *testing.T) {
			dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
				p := newSpendsPlay(t, tx, 1)
				gm := p.room.GM()
				who := gm
				switch by {
				case "cogm":
					user := dbtest.User(t, tx, "Co")
					who = p.room.Seat(t, tx, user)
					who.Seat = cs.Seat{Kind: cs.SeatMember, Role: "cogm", Scopes: []string{"session"}}
				case "admin":
					who = adminAt(p.room)
				}
				wren, wick := p.character("Wren", 3), p.character("Wick", 2)
				asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
				guest := cs.Ctx{CampaignID: p.room.ID, CampaignOwnerID: &p.room.Owner,
					Seat: cs.Seat{Kind: cs.SeatToken, Role: "player", CharacterIDs: []string{wick}}}
				p.fill("momentum", 3)
				undone := p.send(asker, ask(wren, "rally", map[string]any{"dice": 1.0})).ID
				p.send(gm, map[string]any{"type": "request.approve", "id": undone})
				p.send(gm, map[string]any{"type": "event.undo"})
				waiting := p.send(guest, ask(wick, "rally", map[string]any{"dice": 1.0})).ID
				if n := len(p.seatView(gm).State.Requests); n != 2 {
					t.Fatalf("both wait before the session is abandoned: %d", n)
				}

				p.send(who, map[string]any{"type": "session.abandon"})
				for _, id := range []string{undone, waiting} {
					if got := p.requestStatus(id); got != "cancelled" {
						t.Errorf("after the abandon: got %s", got)
					}
					p.refused(gm, map[string]any{"type": "request.approve", "id": id}, "requestAnswered")
				}
				for _, seat := range []cs.Ctx{gm, asker, guest} {
					if left := p.seatView(seat).State.Requests; len(left) != 0 {
						t.Errorf("a seat still sees an ask: %+v", left)
					}
				}
				wantPool(t, p, "momentum", 3)

				// In the next session they stay cancelled, the character's limit of one is free again, and a new ask is
				// approved as before.
				p.send(gm, map[string]any{"type": "session.start"})
				p.refused(gm, map[string]any{"type": "request.approve", "id": undone}, "requestAnswered")
				id := p.send(asker, ask(wren, "rally", map[string]any{"dice": 2.0})).ID
				p.send(gm, map[string]any{"type": "request.approve", "id": id})
				wantPool(t, p, "momentum", 1)
			})
		})
	}
}

// An ask still waiting from a session abandoned before abandoning cancelled any is cancelled by the next start.
func TestASessionStartCancelsAnAskLeftWaiting(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 0)
		wren := p.character("Wren", 3)
		p.fill("momentum", 3)
		id := p.send(p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren), ask(wren, "rally", map[string]any{"dice": 1.0})).ID
		dbtest.Exec(t, tx, `UPDATE session SET ended_at = now(), abandoned = true WHERE campaign_id = $1`, p.room.ID)
		p.send(p.room.GM(), map[string]any{"type": "session.start"})
		if got := p.requestStatus(id); got != "cancelled" {
			t.Errorf("after the next start: got %s", got)
		}
	})
}

// An approval and an abandon that meet, each in a transaction of its own as the gateway runs them: the second waits for
// the first on the room's row, then answers to what it wrote. An approval that comes second spends nothing; one that
// comes first is paid whole.
func TestAnApprovalThatMeetsAnAbandonIsPaidWholeOrRefused(t *testing.T) {
	db := dbtest.Open(t)
	ctx := context.Background()
	for _, c := range []struct {
		first, second, status, refused string
		left                           int
	}{
		{"session.abandon", "request.approve", "cancelled", "requestAnswered", 3},
		{"request.approve", "session.abandon", "approved", "", 1},
	} {
		t.Run(c.first+" first", func(t *testing.T) {
			// Both transactions must see the room, so its rows are committed, and deleted after.
			begin := func() pgx.Tx {
				tx := dbtest.Must[pgx.Tx](t)(db.Begin(ctx))
				t.Cleanup(func() { _ = tx.Rollback(ctx) })
				return tx
			}
			commit := func(tx pgx.Tx) {
				t.Helper()
				if err := tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
			}
			setup := begin()
			p := newSpendsPlay(t, setup, 0)
			wren := p.character("Wren", 3)
			player := dbtest.User(t, setup, "P")
			p.fill("momentum", 3)
			id := p.send(p.room.Seat(t, setup, player, wren), ask(wren, "rally", map[string]any{"dice": 2.0})).ID
			commit(setup)
			t.Cleanup(func() {
				for _, sql := range []string{`DELETE FROM campaign WHERE owner_user_id = $1`,
					`DELETE FROM ruleset WHERE owner_user_id = $1`, `DELETE FROM app_user WHERE id = $1`} {
					if _, err := db.Exec(ctx, sql, p.room.Owner); err != nil {
						t.Errorf("%s: %v", sql, err)
					}
				}
				if _, err := db.Exec(ctx, `DELETE FROM app_user WHERE id = $1`, player); err != nil {
					t.Error(err)
				}
			})
			action := func(typ string) cs.Action {
				raw := map[string]any{"type": typ}
				if typ == "request.approve" {
					raw["id"] = id
				}
				a, issues := cs.ParseAction(raw)
				if len(issues) > 0 {
					t.Fatalf("%s does not parse: %v", typ, issues)
				}
				return a
			}

			one, two := begin(), begin()
			if _, err := ApplyAction(ctx, one, p.room.GM(), action(c.first)); err != nil {
				t.Fatal(err)
			}
			second, answered := action(c.second), make(chan error, 1)
			go func() {
				_, err := ApplyAction(ctx, two, p.room.GM(), second)
				answered <- err
			}()
			pid := two.Conn().PgConn().PID()
			for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(5 * time.Millisecond) {
				var waits bool
				if err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted)`, pid).Scan(&waits); err != nil {
					t.Fatal(err)
				}
				if waits {
					break
				}
				if time.Now().After(deadline) {
					t.Fatalf("%s did not wait for %s", c.second, c.first)
				}
			}
			commit(one)
			err := <-answered
			var refusal *cs.Error
			switch {
			case c.refused == "" && err != nil:
				t.Fatal(err)
			case c.refused != "" && (!errors.As(err, &refusal) || refusal.Code != c.refused):
				t.Errorf("%s: want %s, got %v", c.second, c.refused, err)
			}
			if err == nil {
				commit(two)
			}

			after := &play{t, begin(), p.room}
			if got := after.requestStatus(id); got != c.status {
				t.Errorf("the ask is %s, want %s", got, c.status)
			}
			wantPool(t, after, "momentum", c.left)
			if !dbtest.Scalar[bool](t, after.tx, `SELECT abandoned FROM session WHERE campaign_id = $1`, p.room.ID) {
				t.Error("the session is abandoned either way")
			}
		})
	}
}

// Undo of an approved spend gives its cost back and leaves the ask waiting, to be answered again (#227, house decision
// #119), as an applied offer is applicable again.
func TestUndoOfAnApprovedSpendLeavesItsAskPending(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 0)
		gm := p.room.GM()
		wren := p.character("Wren", 3)
		asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
		p.fill("momentum", 3)
		id := p.send(asker, ask(wren, "rally", map[string]any{"dice": 2.0})).ID
		p.send(gm, map[string]any{"type": "request.approve", "id": id})
		wantPool(t, p, "momentum", 1)
		p.send(gm, map[string]any{"type": "event.undo"})
		wantPool(t, p, "momentum", 3)
		if got := p.requestStatus(id); got != "pending" {
			t.Fatalf("after undo: got %s", got)
		}
		if seen := p.seatView(gm).State.Requests; len(seen) != 1 || seen[0].ID != id {
			t.Fatalf("the GM side sees the ask again: %+v", seen)
		}
		p.send(gm, map[string]any{"type": "request.approve", "id": id})
		wantPool(t, p, "momentum", 1)
	})
}

// In a room without a GM nobody answers, so a spend ask is done at once as the table, and no request waits.
func TestASpendAskWithoutAGMIsDoneAtOnce(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 0)
		wren := p.character("Wren", 3)
		asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
		p.fill("momentum", 3)
		dbtest.Exec(t, tx, `UPDATE campaign SET table_mode = 'gmless' WHERE id = $1`, p.room.ID)
		p.refused(asker, ask(wren, "rally", map[string]any{"dice": 4.0}), "badInput")
		p.send(asker, ask(wren, "rally", map[string]any{"dice": 2.0}))
		wantPool(t, p, "momentum", 1)
		if n := dbtest.Scalar[int64](t, tx, `SELECT count(*) FROM spend_request WHERE campaign_id = $1`, p.room.ID); n != 0 {
			t.Fatalf("requests waiting: %d", n)
		}
	})
}

func TestASpendThePoolCannotPayAtApprovalStaysPending(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 0)
		gm := p.room.GM()
		wren := p.character("Wren", 3)
		asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
		p.fill("momentum", 2)
		id := p.send(asker, ask(wren, "rally", map[string]any{"dice": 2.0})).ID
		p.fill("momentum", -1)
		p.refused(gm, map[string]any{"type": "request.approve", "id": id}, "cannotPay")
		wantPool(t, p, "momentum", 1)
		if got := p.requestStatus(id); got != "pending" {
			t.Fatalf("refused at approval: got %s", got)
		}
		p.send(gm, map[string]any{"type": "request.deny", "id": id})
	})
}

// The cap counts per character, as Auspex's three per Agent (house decision #169): a user holding two characters may
// have the cap waiting on each, and the next ask on either is refused.
func TestTheRulesetCapsPendingAsksPerCharacter(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 1)
		wren, wick, _ := p.sidesFight()
		asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren, wick)
		p.fill("momentum", 5)
		p.send(asker, ask(wren, "rally", map[string]any{"dice": 1.0}))
		p.send(asker, ask(wick, "rally", map[string]any{"dice": 1.0}))
		p.refused(asker, ask(wren, "jump", nil), "requestLimit")
		p.refused(asker, ask(wick, "jump", nil), "requestLimit")
	})
}

func TestAFightsAsksAreClearedWhenItEnds(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 0)
		gm := p.room.GM()
		wren, _, _ := p.sidesFight()
		asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
		p.fill("momentum", 5)
		jump := p.send(asker, ask(wren, "jump", nil)).ID
		rally := p.send(asker, ask(wren, "rally", map[string]any{"dice": 1.0})).ID
		p.send(gm, map[string]any{"type": "encounter.end"})
		if a, b := p.requestStatus(jump), p.requestStatus(rally); a != "cancelled" || b != "pending" {
			t.Fatalf("jump %s (want cancelled), rally %s (want pending)", a, b)
		}
	})
}

// House decision #169: an ask clears when the round moves, for a spend that says so, or when its `if` stops holding.
func TestAnAskClearsWhenTheRoundMovesOrItsIfStopsHolding(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		room := dbtest.NewRoom(t, tx)
		brace := spend("brace", []any{poolCost("momentum", "1", false)}, map[string]any{"clearOn": []any{"roundEnd"}})
		room.Pin(t, tx, withSpends(t, sidesFixture(t, nil), append(slices.Clone(sidesSpends), brace), 0))
		dbtest.Exec(t, tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 1)`, room.ID)
		p := &play{t, tx, room}
		gm := p.room.GM()
		wren, _, _ := p.sidesFight()
		asker := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), wren)
		p.fill("momentum", 5)

		// Barred, Wren asks to shake it off; the GM lifts the bar by hand, and the ask means nothing any more.
		p.send(gm, sidesOp("bar", map[string]any{"id": wren, "barred": true}))
		shake := p.send(asker, ask(wren, "shake", nil)).ID
		rally := p.send(asker, ask(wren, "rally", map[string]any{"dice": 1.0})).ID
		braced := p.send(asker, ask(wren, "brace", nil)).ID
		p.send(gm, sidesOp("bar", map[string]any{"id": wren, "barred": false}))
		if a, b, c := p.requestStatus(shake), p.requestStatus(rally), p.requestStatus(braced); a != "cancelled" || b != "pending" || c != "pending" {
			t.Fatalf("after the lift: shake %s (want cancelled), rally %s, brace %s (want pending)", a, b, c)
		}

		// A new round clears the ask that clears on it, and only that one.
		round := p.turn().Round
		p.send(gm, sidesOp("newRound", map[string]any{}))
		if p.turn().Round == round {
			t.Fatal("the round did not move")
		}
		if b, c := p.requestStatus(rally), p.requestStatus(braced); b != "pending" || c != "cancelled" {
			t.Fatalf("after the round: rally %s (want pending), brace %s (want cancelled)", b, c)
		}
	})
}

func TestAnOutOfTurnSpendInOneTapIsUndoneWhole(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newSpendsPlay(t, tx, 0)
		gm := p.room.GM()
		w1, w2, _ := p.sidesFight()
		p.fill("momentum", 3)
		p.send(gm, pick(w1))
		p.send(gm, sidesOp("next", map[string]any{})) // the Raiders are up now
		p.send(gm, doSpend(w2, "jump", nil))
		wantPool(t, p, "momentum", 2) // the op's own charge, once
		p.wantCurrent(&w2)
		p.send(gm, map[string]any{"type": "event.undo"})
		wantPool(t, p, "momentum", 3)
		p.wantCurrent(nil)

		// A lifted bar: the lift pays its own charge.
		p.send(gm, sidesOp("bar", map[string]any{"id": w2, "barred": true}))
		p.send(gm, doSpend(w2, "shake", nil))
		wantPool(t, p, "momentum", 1)
		if got := p.turn().Barred; len(got) != 0 {
			t.Fatalf("lifted: barred %v", got)
		}
		p.refused(gm, doSpend(w2, "shake", nil), "spendNotNow")
	})
}

var harmSpends = []any{
	map[string]any{"id": "retry", "label": "Retry", "cite": "Fixture p.8", "entities": []any{"hero"},
		"cost": []any{map[string]any{"resource": "resolve", "amount": "1"}}},
	map[string]any{"id": "steady", "label": "Steady", "cite": "Fixture p.8", "entities": []any{"hero"},
		"cost": []any{map[string]any{"resource": "resolve", "amount": "1"}}, "if": "res.strain > 0",
		"run": []any{map[string]any{"primitive": "health.harm", "op": "hit", "input": map[string]any{"actorId": "ctx.self", "shock": "-grit"}}}},
	map[string]any{"id": "endure", "label": "Endure", "cite": "Fixture p.9", "entities": []any{"hero"}, "cost": []any{},
		"inputs": map[string]any{"marks": map[string]any{"label": "Marks", "min": 1, "max": "grit * 2"}},
		"run":    []any{map[string]any{"primitive": "health.harm", "op": "convert", "input": map[string]any{"actorId": "ctx.self", "amount": "ctx.marks"}}}},
}

func TestAPersonalSpendAndAConversionAreOneActionEach(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		var m map[string]any
		if err := json.Unmarshal([]byte(harmFixture), &m); err != nil {
			t.Fatal(err)
		}
		m["id"] = "fixture-harm"
		profiles := m["health"].(map[string]any)["harm"].(map[string]any)["profiles"].([]any)
		profiles[0].(map[string]any)["convert"] = true
		raw, _ := json.Marshal(m)
		room := dbtest.NewRoom(t, tx)
		room.Pin(t, tx, withSpends(t, string(raw), harmSpends, 0))
		dbtest.Exec(t, tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 1)`, room.ID)
		p := &play{t, tx, room}
		gm := room.GM()
		hero := p.hero("Ash", 4, 1)
		p.counters(hero, map[string]int{"resolve": 1})

		p.send(gm, doSpend(hero, "steady", nil)) // resolve 1 → 0, strain 1 - grit 2 → 0
		if r, s := p.res(hero, "resolve"), p.res(hero, "strain"); r != 0 || s != 0 {
			t.Fatalf("steady: resolve %d strain %d", r, s)
		}
		p.refused(gm, doSpend(hero, "retry", nil), "cannotPay")

		p.send(gm, doSpend(hero, "endure", map[string]any{"marks": 3.0}))
		if w, s := p.res(hero, "wounds"), p.res(hero, "strain"); w != 1 || s != 3 {
			t.Fatalf("endure: wounds %d strain %d", w, s)
		}
		p.send(gm, map[string]any{"type": "event.undo"})
		if w, s := p.res(hero, "wounds"), p.res(hero, "strain"); w != 4 || s != 0 {
			t.Fatalf("undone: wounds %d strain %d", w, s)
		}
		p.refused(gm, doSpend(hero, "endure", map[string]any{"marks": 5.0}), "badInput")

		// A player of the hero asks; without the GM's approval nothing moves.
		player := room.Seat(t, tx, dbtest.User(t, tx, "P"), hero)
		id := p.send(player, ask(hero, "endure", map[string]any{"marks": 2.0})).ID
		if seen := p.seatView(room.Seat(t, tx, dbtest.User(t, tx, "Q"), p.hero("Bo", 0, 0))).State.Requests; len(seen) != 0 {
			t.Fatalf("an ask on no pool stays with its asker: %+v", seen)
		}
		p.send(gm, map[string]any{"type": "request.approve", "id": id})
		if w, s := p.res(hero, "wounds"), p.res(hero, "strain"); w != 2 || s != 2 {
			t.Fatalf("approved: wounds %d strain %d", w, s)
		}
	})
}

// Issue #481: approving or doing a spend that injures or restores takes `session` for the spend and, for its op, what
// the hit pad asks: `combat` or `party`. Neither `session` nor `combat` is enough alone.
func TestASpendThatInjuresOrRestoresAsksWhatTheHitPadAsks(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		run := func(op string) map[string]any {
			return map[string]any{"id": op, "label": op, "cite": "Fixture p.8", "entities": []any{"hero"}, "cost": []any{},
				"run": []any{map[string]any{"primitive": "health.harm", "op": op, "input": map[string]any{"actorId": "ctx.self"}}}}
		}
		p := newHarmPlay(t, tx)
		p.room.Pin(t, tx, withSpends(t, strings.Replace(harmFixture, `"go-harm"`, `"go-harm-spends"`, 1),
			[]any{run("injure"), run("restore")}, 0))
		seats := []struct {
			who, want string
			c         cs.Ctx
		}{
			{"gm", "ok", p.room.GM()},
			{"session and combat", "ok", p.cogm("session", "combat")},
			{"session and party", "ok", p.cogm("session", "party")},
			{"session", "notYourCharacter", p.cogm("session")},
			{"combat", "noPermission", p.cogm("combat")},
			{"combat and party", "noPermission", p.cogm("combat", "party")},
		}
		for _, s := range seats {
			for _, op := range []string{"injure", "restore"} {
				for _, how := range []string{"approves", "does"} {
					hero := p.hero("Hal", 0, 0)
					dbtest.Exec(t, tx, `INSERT INTO actor_field (actor_id, field_id, ordinal, int_value)
						VALUES ($1, 'scars', 0, 1), ($1, 'gone', 0, 1)`, hero)
					action := doSpend(hero, op, nil)
					if how == "approves" {
						player := p.room.Seat(t, tx, dbtest.User(t, tx, "P"), hero)
						action = map[string]any{"type": "request.approve", "id": p.send(player, ask(hero, op, nil)).ID}
					}
					if got := p.asked(s.c, action); got != s.want {
						t.Errorf("%s %s %s: answers %s, want %s", s.who, how, op, got, s.want)
					}
					scars, gone := 1, true
					if s.want == "ok" && op == "injure" {
						scars = 2
					}
					if s.want == "ok" && op == "restore" {
						gone = false
					}
					if got := p.intField(hero, "scars"); *got != scars || p.boolField(hero, "gone") != gone {
						t.Errorf("%s %s %s: scars %d gone %v", s.who, how, op, *got, p.boolField(hero, "gone"))
					}
				}
			}
		}
	})
}
