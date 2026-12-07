package table

import (
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
)

// Undo and Redo of a build save put back the build and sheet documents with the field rows (house decision #63): the
// documents are a set delta of the save's step, refused once they changed outside it.
func TestUndoOfABuildSaveRestoresItsDocumentsAndRedoReappliesThem(t *testing.T) {
	db := dbtest.Open(t)
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		p := ledgerPlay(t, tx, lib)
		dbtest.Exec(t, tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 1)`, p.room.ID)
		gm := p.room.GM()
		hero := p.room.Actor(t, tx, "pc", "Wren", "")
		p.send(gm, save(hero, dreamBuild))
		first := p.newest()
		build1, sheet1 := p.stored(hero)
		fields1 := fmt.Sprint(p.fields(hero))

		second := fmt.Sprintf(rootsBuild, `,"gm":{"approved":["`+oldRite+`"]}`)
		p.send(gm, save(hero, second))
		saved := p.newest()
		build2, sheet2 := p.stored(hero)
		if build2 != second || sheet2 == sheet1 {
			t.Fatalf("the second save stored %s", build2)
		}

		p.send(gm, undo)
		if build, sheet := p.stored(hero); build != build1 || sheet != sheet1 {
			t.Fatalf("undo left\n%s\n%s", build, sheet)
		}
		if got := fmt.Sprint(p.fields(hero)); got != fields1 {
			t.Fatalf("undo left the fields %s, want %s", got, fields1)
		}
		p.send(gm, redoLine(saved))
		if build, sheet := p.stored(hero); build != build2 || sheet != sheet2 {
			t.Fatalf("redo left\n%s\n%s", build, sheet)
		}

		// The first save is under the second: that one is undone first.
		p.refusedWith(gm, undoLine(first), "undoLaterFirst")
		// The documents changed outside the step: refused, nothing written.
		dbtest.Exec(t, tx, `UPDATE actor_build SET build = '{"tier":1}' WHERE actor_id = $1`, hero)
		p.refusedWith(gm, undo, "undoBuildChanged")
		dbtest.Exec(t, tx, `UPDATE actor_build SET build = $2::json WHERE actor_id = $1`, hero, build2)

		p.send(gm, undo)
		p.send(gm, undo)
		if none := dbtest.Scalar[bool](t, tx, `SELECT build IS NULL AND sheet IS NULL FROM actor_build WHERE actor_id = $1`, hero); !none {
			t.Fatal("undoing the first save left a build")
		}
	})
}
