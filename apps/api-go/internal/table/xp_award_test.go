package table

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// XP given to one character at any time (house decision #233), on the invented ledger ruleset (award.max 50, an XP
// field with no minimum) and on a second shape, the d20 sample's ledger copy with an award of its own (award.max 30, an
// XP field with a minimum of 0) and a notice crossed on the XP itself.

func awardXP(actorID string, amount int, reason string) map[string]any {
	a := map[string]any{"type": "character.awardXp", "actorId": actorID, "amount": float64(amount)}
	if reason != "" {
		a["reason"] = reason
	}
	return a
}

func takeBackXP(awardID string) map[string]any {
	return map[string]any{"type": "character.takeBackXp", "awardId": awardID}
}

func undoXP(actionID string) map[string]any {
	a := map[string]any{"type": "event.undo"}
	if actionID != "" {
		a["actionId"] = actionID
	}
	return a
}

// awards is the character's award list as the seat receives it.
func (p *play) awards(c cs.Ctx, actorID string) []cs.XPAward {
	p.t.Helper()
	for _, a := range p.seatView(c).State.Actors {
		if a.ID == actorID {
			return a.XPAwards
		}
	}
	p.t.Fatalf("the seat is not sent %s", actorID)
	return nil
}

func (p *play) awardRows() int {
	p.t.Helper()
	return dbtest.Scalar[int](p.t, p.tx, `SELECT count(*)::int FROM xp_award WHERE campaign_id = $1`, p.room.ID)
}

// awarded is the journal's worked-out sum of single awards for the session of that number, as the GM reads it.
func (p *play) awarded(number int) int {
	p.t.Helper()
	for _, s := range p.seatView(p.room.GM()).State.Journal {
		if s.Number == number {
			return s.Awarded
		}
	}
	p.t.Fatalf("no session %d", number)
	return 0
}

func TestAnAwardGivesOneCharacterXPWithAReasonOnlyItsHolderReads(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		p := ledgerPlay(t, tx, lib)
		gm := p.room.GM()
		wren, ash := p.made("Wren", 3), p.made("Ash", 0)
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), wren)
		ben := p.room.Seat(t, tx, dbtest.User(t, tx, "Ben"), ash)
		keeper := p.room.Actor(t, tx, "npc", "Keeper", "hero")
		unbuilt := p.room.Actor(t, tx, "pc", "Unbuilt", "")
		other := ledgerPlay(t, tx, lib)
		stranger := other.made("Stranger", 0)

		// Before the first session the award counts toward none.
		first := p.send(gm, awardXP(wren, 5, "  Kept the secret pact  ")).ID
		if p.xp(wren) != 8 || p.xp(ash) != 0 {
			t.Fatalf("xp %d %d", p.xp(wren), p.xp(ash))
		}
		got := p.awards(ana, wren)
		if len(got) != 1 || got[0].ID != first || got[0].Amount != 5 || got[0].Reason == nil ||
			*got[0].Reason != "Kept the secret pact" || got[0].Session != nil {
			t.Fatalf("the holder reads %+v", got)
		}

		// The limits are the session award's, and only the characters it gives to take one.
		p.refused(gm, awardXP(wren, 51, ""), "awardTooHigh")
		for _, id := range []string{keeper, unbuilt, stranger} {
			p.refused(gm, awardXP(id, 1, ""), "characterNotFound")
		}
		p.refused(ana, awardXP(wren, 1, ""), "noPermission")
		plain := newPlay(t, tx)
		plain.refused(plain.room.GM(), awardXP(plain.character("Ash", 1), 1, ""), "noAward")

		// During a session it counts toward that session; between sessions, toward the last one.
		p.send(gm, map[string]any{"type": "session.start"})
		p.send(gm, awardXP(ash, 4, ""))
		p.send(gm, endSession(0))
		p.send(gm, awardXP(wren, 2, ""))
		if p.xp(wren) != 10 || p.xp(ash) != 4 {
			t.Fatalf("xp %d %d", p.xp(wren), p.xp(ash))
		}
		got = p.awards(gm, wren)
		if len(got) != 2 || got[1].Amount != 2 || got[1].Reason != nil || got[1].Session == nil || *got[1].Session != 1 {
			t.Fatalf("the GM reads %+v", got)
		}
		if p.awarded(1) != 6 {
			t.Fatalf("session 1 awarded %d", p.awarded(1))
		}

		// Another player sees Wren's XP, never its awards; its own character's list carries no reason it was not given.
		if len(p.awards(ben, wren)) != 0 {
			t.Fatal("another player read Wren's awards")
		}
		if got := p.awards(ben, ash); len(got) != 1 || got[0].Reason != nil {
			t.Fatalf("Ben reads %+v", got)
		}
		for _, a := range p.seatView(ben).State.Actors {
			if a.ID == wren && fmt.Sprint(a.Fields["xp"]) != "10" {
				t.Fatalf("Ben reads Wren's XP as %v", a.Fields["xp"])
			}
		}

		// A deleted session leaves its awards undated, and its sum with them.
		p.send(gm, map[string]any{"type": "session.delete", "sessionId": dbtest.Scalar[string](t, tx,
			`SELECT id::text FROM session WHERE campaign_id = $1 AND number = 1`, p.room.ID)})
		if got := p.awards(gm, ash); len(got) != 1 || got[0].Session != nil {
			t.Fatalf("after the delete %+v", got)
		}
	})
}

func TestUndoTakesAnAwardBackWithItsXPAndTakeBackWorksBetweenSessions(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		p := ledgerPlay(t, tx, lib)
		gm := p.room.GM()
		wren := p.made("Wren", 3)
		p.send(gm, map[string]any{"type": "session.start"})

		// Undo takes back the record and the XP together; Redo gives both back, under the same id.
		id := p.send(gm, awardXP(wren, 5, "A")).ID
		p.send(gm, undoXP(""))
		if p.xp(wren) != 3 || p.awardRows() != 0 {
			t.Fatalf("after undo: xp %d, %d rows", p.xp(wren), p.awardRows())
		}
		p.send(gm, map[string]any{"type": "event.redo", "actionId": p.newest()})
		if got := p.awards(gm, wren); p.xp(wren) != 8 || len(got) != 1 || got[0].ID != id || *got[0].Reason != "A" {
			t.Fatalf("after redo: xp %d, %+v", p.xp(wren), got)
		}

		// A later award moved the XP: the earlier one is undone after it, and the refusal leaves its record.
		earlier := p.newest()
		p.send(gm, awardXP(wren, 2, ""))
		p.refused(gm, undoXP(earlier), "undoLaterFirst")
		// XP moved outside the log: the undo is refused as changed, and the record stays.
		p.setXP(wren, 40)
		p.refused(gm, undoXP(""), "undoChanged")
		if p.awardRows() != 2 || p.xp(wren) != 40 {
			t.Fatalf("a refused undo wrote: %d rows, xp %d", p.awardRows(), p.xp(wren))
		}

		// Between sessions Undo refuses; take back works, from the XP as it stands, and is logged with no session.
		p.send(gm, endSession(0))
		p.refused(gm, undoXP(""), "noSessionRunning")
		p.send(gm, takeBackXP(id))
		if p.xp(wren) != 35 || p.awardRows() != 1 {
			t.Fatalf("after take back: xp %d, %d rows", p.xp(wren), p.awardRows())
		}
		p.refused(gm, takeBackXP(id), "awardNotFound")
		other := ledgerPlay(t, tx, lib)
		elsewhere := other.send(other.room.GM(), awardXP(other.made("Stranger", 0), 1, "")).ID
		p.refused(gm, takeBackXP(elsewhere), "awardNotFound")
		if other.awardRows() != 1 {
			t.Fatal("another room's award was touched")
		}

		// Never below 0, where the field declares no minimum.
		last := p.awards(gm, wren)[0].ID
		p.setXP(wren, 1)
		p.send(gm, takeBackXP(last))
		if p.xp(wren) != 0 || p.awardRows() != 0 {
			t.Fatalf("floored: xp %d, %d rows", p.xp(wren), p.awardRows())
		}
	})
}

// secondShape is SAMPLE_D20_HAND as the vectors carry it, with an award of 1 to 30 and a notice crossed on the XP field.
func secondShape(t *testing.T) string {
	t.Helper()
	raw, err := os.ReadFile("../engine/testdata/vectors.json")
	if err != nil {
		t.Fatalf("no vectors, run `bun run test:go` from the repo root: %v", err)
	}
	var v struct {
		Manifests []map[string]any `json:"manifests"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	for _, m := range v.Manifests {
		if m["id"] != "sample-d20-hand" {
			continue
		}
		m["build"].(map[string]any)["award"] = map[string]any{"max": 30, "suggested": []any{5, 10}, "cite": "Fixture p.31"}
		notices, _ := m["notices"].([]any)
		m["notices"] = append(notices, map[string]any{"id": "seasoned", "when": "crossed", "entities": []any{"character"},
			"if": "xp >= 10", "text": "{name} is seasoned", "cite": "Fixture p.31"})
		out, err := json.Marshal(m)
		if err != nil {
			t.Fatal(err)
		}
		return string(out)
	}
	t.Fatal("no sample-d20-hand in the vectors")
	return ""
}

func TestAnAwardOnASecondShapeCrossesANoticeAndKeepsItsLimits(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		room := dbtest.NewRoom(t, tx)
		room.Pin(t, tx, secondShape(t))
		p := &play{t, tx, room}
		gm := room.GM()
		kael := p.character("Kael", 2)
		for _, f := range []string{"attr.str", "attr.dex", "attr.con", "guard"} {
			dbtest.Exec(t, tx, `INSERT INTO actor_field (actor_id, field_id, ordinal, int_value) VALUES ($1, $2, 0, 10)`, kael, f)
		}
		p.setXP(kael, 6)

		p.refused(gm, awardXP(kael, 31, ""), "awardTooHigh")
		wantNotices(t, p.send(gm, awardXP(kael, 3, "")))
		r := p.send(gm, awardXP(kael, 4, "Saved the town"))
		wantNotices(t, r, cs.RuleNotice("seasoned", "Kael", "Kael is seasoned"))
		if p.xp(kael) != 13 {
			t.Fatalf("xp %d", p.xp(kael))
		}
		// Taken back past the field's minimum, it stops there.
		p.setXP(kael, 2)
		p.send(gm, takeBackXP(r.ID))
		if p.xp(kael) != 0 {
			t.Fatalf("xp %d", p.xp(kael))
		}
	})
}

func TestUndoPassesOverTheAwardOfADeletedCharacter(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		p := ledgerPlay(t, tx, lib)
		gm := p.room.GM()
		wren := p.made("Wren", 0)
		p.send(gm, map[string]any{"type": "session.start"})
		p.send(gm, awardXP(wren, 5, ""))
		award := p.newest()
		p.send(gm, map[string]any{"type": "actor.delete", "id": wren})
		p.send(gm, undoXP(award))
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM session_event WHERE campaign_id = $1 AND action_id = $2
			AND undone_by IS NOT NULL`, p.room.ID, award); n != 2 {
			t.Fatalf("%d of the award's writes marked undone", n)
		}
	})
}
