package table

import (
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// A codex entry given to a character as a follower (house decision #229), on the ledger fixture, whose lore kind
// declares `follow` with no words of its own and whose item kind does not: a kind other than a person, so nothing
// assumes one.

func follow(entryID, actorID string) map[string]any {
	return map[string]any{"type": "codex.follow", "id": entryID, "actorId": actorID}
}

func unfollow(entryID string) map[string]any {
	return map[string]any{"type": "codex.unfollow", "id": entryID}
}

// followsOf is whom an entry follows as the seat receives it: "" when the seat does not receive it, "nobody" when it
// follows nobody.
func (p *play) followsOf(c cs.Ctx, entryID string) string {
	p.t.Helper()
	for _, e := range p.seatView(c).Codex.Entries {
		if e.ID == entryID {
			if e.FollowsID == nil {
				return "nobody"
			}
			return *e.FollowsID
		}
	}
	return ""
}

func TestAnEntryFollowsACharacterUntilItIsTakenBack(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		r := newItemRoom(t, tx, lib)
		oath := r.send(r.gm, map[string]any{"type": "codex.save", "kind": "lore", "title": "The sworn blade",
			"gmNotes": "Sold to the guild"}).ID
		staff := r.send(r.gm, map[string]any{"type": "codex.save", "kind": "item", "title": "The old staff"}).ID
		guard := r.room.Actor(t, tx, "npc", "Gate guard", "")

		r.refused(r.gm, follow(staff, r.hero), "followNotDeclared")
		r.refused(r.gm, follow(r.hero, r.hero), "entryNotFound")
		r.refused(r.gm, follow(oath, guard), "characterNotFound")
		r.refused(r.gm, follow(oath, staff), "characterNotFound")
		if r.refusedAny(r.ana, follow(oath, r.hero)) == nil {
			t.Fatal("a player gave an entry")
		}
		if got := r.followsOf(r.ana, oath); got != "" {
			t.Fatalf("a sealed entry reached a player: %q", got)
		}

		// Given: every seat receives it, sealed as it is, without the GM's notes.
		r.send(r.gm, follow(oath, r.hero))
		for _, c := range []cs.Ctx{r.gm, r.ana, r.bo} {
			if got := r.followsOf(c, oath); got != r.hero {
				t.Fatalf("after the follow a seat reads %q", got)
			}
		}
		for _, e := range r.seatView(r.bo).Codex.Entries {
			if e.ID == oath && e.GMNotes != "" {
				t.Fatal("the GM's notes reached a player")
			}
		}
		r.refused(r.gm, follow(oath, r.other), "entryFollows")

		// Taken back: sealed again, for the GM side only.
		r.send(r.gm, unfollow(oath))
		if got, gm := r.followsOf(r.ana, oath), r.followsOf(r.gm, oath); got != "" || gm != "nobody" {
			t.Fatalf("after taking it back: player %q, GM %q", got, gm)
		}
		r.refused(r.gm, unfollow(oath), "entryNotFollowing")
		r.refused(r.gm, unfollow(r.hero), "entryNotFound")

		// Undo and Redo, each one step.
		r.send(r.gm, follow(oath, r.other))
		given := r.newest()
		undoAs(r.play, r.gm)
		if got := r.followsOf(r.gm, oath); got != "nobody" {
			t.Fatalf("after Undo it follows %q", got)
		}
		r.send(r.gm, redoLine(given))
		if got := r.followsOf(r.gm, oath); got != r.other {
			t.Fatalf("after Redo it follows %q", got)
		}
		r.send(r.gm, unfollow(oath))
		undoAs(r.play, r.gm)
		if got := r.followsOf(r.gm, oath); got != r.other {
			t.Fatalf("after undoing the take back it follows %q", got)
		}

		// Changed since: Undo of the follow is refused, naming it.
		r.send(r.gm, unfollow(oath))
		r.send(r.gm, follow(oath, r.hero))
		r.refused(r.gm, undoLine(given), "undoLaterFirst")

		// No session: a follow is refused, a take back is not.
		dbtest.Exec(t, tx, `UPDATE session SET ended_at = now() WHERE campaign_id = $1`, r.room.ID)
		r.send(r.gm, unfollow(oath))
		r.refused(r.gm, follow(oath, r.hero), "noSessionRunning")
	})
}

func TestDeletingTheCharacterLeavesItsFollowerFollowingNobody(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		r := newItemRoom(t, tx, lib)
		oath := r.send(r.gm, map[string]any{"type": "codex.save", "kind": "lore", "title": "The sworn blade"}).ID
		tale := r.send(r.gm, map[string]any{"type": "codex.save", "kind": "lore", "title": "The old tale"}).ID
		r.send(r.gm, follow(oath, r.other))
		r.send(r.gm, follow(tale, r.other))
		told := r.newest()
		undoAs(r.play, r.gm) // the tale follows nobody again; its Redo would name the deleted character
		r.send(r.gm, map[string]any{"type": "actor.delete", "id": r.other})
		if got := r.followsOf(r.gm, oath); got != "nobody" {
			t.Fatalf("after the delete it follows %q", got)
		}
		// Redo passes over the character that is gone, and writes nobody.
		r.send(r.gm, redoLine(told))
		if got := r.followsOf(r.gm, tale); got != "nobody" {
			t.Fatalf("after the Redo it follows %q", got)
		}
		// Undo of the oath's follow, whose character is gone, passes over it: the GM is not stuck on it.
		undoAs(r.play, r.gm)
		r.send(r.gm, undoLine(dbtest.Scalar[string](t, tx, `SELECT action_id::text FROM session_event WHERE campaign_id = $1
			AND type = 'delta' AND payload->'target'->>'follow' = $2 ORDER BY created_at LIMIT 1`, r.room.ID, oath)))
		if got := r.followsOf(r.gm, oath); got != "nobody" {
			t.Fatalf("after the Undo it follows %q", got)
		}
		// So does the Redo of a take back whose character went after its Undo.
		r.send(r.gm, follow(oath, r.hero))
		r.send(r.gm, unfollow(oath))
		dropped := r.newest()
		undoAs(r.play, r.gm)
		r.send(r.gm, map[string]any{"type": "actor.delete", "id": r.hero})
		r.send(r.gm, redoLine(dropped))
		if got := r.followsOf(r.gm, oath); got != "nobody" {
			t.Fatalf("after the Redo of the take back it follows %q", got)
		}
	})
}

func TestAFollowNamesOnlyThisRoomsEntriesAndCharacters(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		r := newItemRoom(t, tx, lib)
		there := ledgerPlay(t, tx, lib)
		theirs := there.send(there.room.GM(), map[string]any{"type": "codex.save", "kind": "lore", "title": "Their tale"}).ID
		theirHero := there.room.Actor(t, tx, "pc", "Stranger", "")
		oath := r.send(r.gm, map[string]any{"type": "codex.save", "kind": "lore", "title": "The sworn blade"}).ID
		r.refused(r.gm, follow(theirs, r.hero), "entryNotFound")
		r.refused(r.gm, follow(oath, theirHero), "characterNotFound")
		r.refused(r.gm, unfollow(theirs), "entryNotFound")
	})
}
