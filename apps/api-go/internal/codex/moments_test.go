package codex

import (
	"context"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// Scenes and places move together (house decision #250): leaving keeps a scene waiting, beginning one goes to its place,
// and one TAKE BACK is offered at a time, for the latest step.

// step is what the table holds after a step: where the party is and each scene's status.
type step struct {
	at       string
	statuses []string
}

type moments struct {
	t      *testing.T
	tx     pgx.Tx
	room   dbtest.Room
	scenes []string
}

func (m moments) now() step {
	m.t.Helper()
	s := step{}
	if trail := loaded(m.t, m.tx, m.room).Trail; len(trail) > 0 {
		s.at = trail[len(trail)-1]
	}
	for _, id := range m.scenes {
		s.statuses = append(s.statuses, statusOf(m.t, m.tx, id))
	}
	return s
}

func (m moments) want(what, at string, statuses ...string) {
	m.t.Helper()
	if got := m.now(); !reflect.DeepEqual(got, step{at, statuses}) {
		m.t.Fatalf("%s: %+v, want %s %v", what, got, at, statuses)
	}
}

// takeBack takes back the one step the codex offers.
func (m moments) takeBack() {
	m.t.Helper()
	c := loaded(m.t, m.tx, m.room)
	switch {
	case c.LatestBegin != nil && c.Arrival != nil:
		m.t.Fatal("two steps are offered at once")
	case c.LatestBegin != nil:
		run(m.t, m.tx, m.room, UndoBegin, undo(c.LatestBegin.ID))
	case c.Arrival != nil:
		run(m.t, m.tx, m.room, UndoEnter, leave(c.Arrival.ID))
	default:
		m.t.Fatal("nothing to take back")
	}
}

func newMoments(t *testing.T, tx pgx.Tx) (m moments, gate, mill, atGate, atMill, follows string) {
	room := dbtest.NewRoom(t, tx)
	gate = run(t, tx, room, Save, save("location", "Gate", nil))
	mill = run(t, tx, room, Save, save("location", "Mill", nil))
	at := func(title string, places ...string) string {
		id := run(t, tx, room, Save, save("scene", title, nil))
		for _, p := range places {
			run(t, tx, room, Link, cs.Action{"type": "codex.link", "id": id, "targetId": p})
		}
		return id
	}
	atGate, atMill, follows = at("Guards", gate), at("Miller", mill), at("A call")
	return moments{t, tx, room, []string{atGate, atMill, follows}}, gate, mill, atGate, atMill, follows
}

func TestEachStepIsTakenBackToWhatTheTableHeldBeforeIt(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		m, gate, mill, atGate, atMill, follows := newMoments(t, tx)
		type move struct {
			what string
			do   func()
		}
		moves := []move{
			{"begun from nowhere", func() { begin(t, tx, m.room, atGate) }},
			{"gone on, half played", func() { run(t, tx, m.room, Enter, enter(mill, false)) }},
			{"begun where the party is", func() { begin(t, tx, m.room, atMill) }},
			{"picked up again, somewhere else", func() { begin(t, tx, m.room, atGate) }},
			{"one that follows the party", func() { begin(t, tx, m.room, follows) }},
			{"which goes on somewhere else", func() { run(t, tx, m.room, Enter, enter(mill, false)) }},
			{"and there gives way", func() { begin(t, tx, m.room, atMill) }},
		}
		held := []step{m.now()}
		for _, v := range moves {
			v.do()
			held = append(held, m.now())
		}
		for i, w := range []step{
			{"", []string{"planned", "planned", "planned"}},
			{gate, []string{"active", "planned", "planned"}},
			{mill, []string{"waiting", "planned", "planned"}},
			{mill, []string{"waiting", "active", "planned"}},
			{gate, []string{"active", "waiting", "planned"}},
			{gate, []string{"waiting", "waiting", "active"}},
			{mill, []string{"waiting", "waiting", "active"}},
			{mill, []string{"waiting", "active", "waiting"}},
		} {
			if !reflect.DeepEqual(held[i], w) {
				t.Fatalf("step %d: %+v, want %+v", i, held[i], w)
			}
		}
		for i := len(moves) - 1; i >= 0; i-- {
			m.takeBack()
			if got := m.now(); !reflect.DeepEqual(got, held[i]) {
				t.Fatalf("%q taken back: %+v, want %+v", moves[i].what, got, held[i])
			}
		}
	})
}

func TestABeginAndItsArrivalAreOneStep(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		m, gate, mill, atGate, atMill, _ := newMoments(t, tx)
		npc := run(t, tx, m.room, Save, save("npc", "Keeper", nil))
		letter := run(t, tx, m.room, Save, save("handout", "Letter", nil))
		set := func(id, kind, entry string) {
			a := reveals(entry)
			a["type"], a["id"], a["kind"] = "codex.save", id, kind
			run(t, tx, m.room, Save, a)
		}
		set(mill, "location", npc)
		set(atMill, "scene", letter)
		visit := run(t, tx, m.room, Enter, enter(gate, false))
		begin(t, tx, m.room, atGate)

		ctx, notices := cs.WithNotices(context.Background())
		r, err := Begin(ctx, tx, m.room.GM(), cs.Action{"type": "scene.begin", "sceneId": atMill, "show": true})
		if err != nil {
			t.Fatal(err)
		}
		if want := []cs.Notice{cs.AreaEntered("Mill", 1), cs.SceneBegun("Miller", 1)}; !reflect.DeepEqual(*notices, want) {
			t.Fatalf("notices %+v, want %+v", *notices, want)
		}
		c := loaded(t, tx, m.room)
		want := &cs.LatestBegin{ID: r.ID, SceneID: atMill, LocationID: &mill, Revealed: []string{mill, npc, letter}}
		if !reflect.DeepEqual(c.LatestBegin, want) || c.Arrival != nil {
			t.Fatalf("one step is offered: %+v %+v", c.LatestBegin, c.Arrival)
		}
		arrival := dbtest.Scalar[string](t, tx, `SELECT visit_id::text FROM scene_begin WHERE id = $1`, r.ID)
		refuses(t, tx, m.room, UndoEnter, leave(arrival), "notLatestStep")
		refuses(t, tx, m.room, UndoEnter, leave(visit), "notLatestVisit")
		run(t, tx, m.room, UndoBegin, undo(r.ID))
		m.want("back with the guards", gate, "active", "planned", "planned")
		for _, e := range []string{mill, npc, letter} {
			if v, _ := shown(t, tx, e); v != "gm" {
				t.Fatalf("%s is sealed again: %s", e, v)
			}
		}

		// Once the party has gone on, that arrival is the step to take back.
		again, _ := begin(t, tx, m.room, m.scenes[2])
		run(t, tx, m.room, Enter, enter(mill, false))
		refuses(t, tx, m.room, UndoBegin, undo(again), "notLatestStep")
	})
}

func TestAFinishedSceneLeavesTheArrivalToTakeBack(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		m, gate, mill, atGate, atMill, follows := newMoments(t, tx)
		finish := func(id string) {
			run(t, tx, m.room, Save, cs.Action{"type": "codex.save", "kind": "scene", "id": id, "status": "done"})
		}
		begin(t, tx, m.room, atGate)
		begin(t, tx, m.room, atMill)
		finish(atMill)
		m.takeBack()
		m.want("the scene left is played again", gate, "active", "done", "planned")

		// The scene left is not played again over one made active since.
		begin(t, tx, m.room, atMill)
		finish(atMill)
		run(t, tx, m.room, Save, cs.Action{"type": "codex.save", "kind": "scene", "id": follows, "status": "active"})
		m.takeBack()
		m.want("one scene is played at a time", gate, "waiting", "done", "active")

		// Nor when it was finished meanwhile, whichever step left it waiting.
		begin(t, tx, m.room, atGate)
		run(t, tx, m.room, Enter, enter(mill, false))
		finish(atGate)
		m.takeBack()
		m.want("finished stays finished", gate, "done", "done", "waiting")
		begin(t, tx, m.room, follows)
		begin(t, tx, m.room, atGate)
		finish(follows)
		m.takeBack()
		m.want("finished stays finished", gate, "done", "done", "done")
	})
}

func TestWhereASceneOfSeveralPlacesBegins(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		m, gate, mill, atGate, _, follows := newMoments(t, tx)
		run(t, tx, m.room, Link, cs.Action{"type": "codex.link", "id": atGate, "targetId": mill})
		barn := run(t, tx, m.room, Save, save("location", "Barn", nil))
		at := func(scene string, asked any) cs.Action {
			a := cs.Action{"type": "scene.begin", "sceneId": scene}
			if asked != nil {
				a["locationId"] = asked
			}
			return a
		}
		run(t, tx, m.room, Begin, at(atGate, nil))
		m.want("never at either: the first", gate, "active", "planned", "planned")
		run(t, tx, m.room, Enter, enter(mill, false))
		m.want("played there too, it goes on", mill, "active", "planned", "planned")
		run(t, tx, m.room, Enter, enter(barn, false))
		run(t, tx, m.room, Begin, at(atGate, nil))
		m.want("back where it was last", mill, "active", "planned", "planned")
		run(t, tx, m.room, Begin, at(atGate, gate))
		m.want("the place asked for", gate, "active", "planned", "planned")
		run(t, tx, m.room, Begin, at(atGate, gate))
		m.want("already there", gate, "active", "planned", "planned")
		refuses(t, tx, m.room, Begin, at(atGate, barn), "notItsPlace")
		refuses(t, tx, m.room, Begin, at(follows, gate), "notItsPlace")
	})
}

func TestABeginHiddenByAFinishedOneIsStillTakenBackWithItsArrival(t *testing.T) {
	// How the first scene comes to be played again once the one begun after it is finished.
	for name, again := range map[string]func(m moments, atGate string){
		"the arrival is taken back": func(m moments, _ string) { m.takeBack() },
		"the GM sets its status": func(m moments, atGate string) {
			run(m.t, m.tx, m.room, Save, cs.Action{"type": "codex.save", "kind": "scene", "id": atGate, "status": "active"})
		},
	} {
		t.Run(name, func(t *testing.T) {
			dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
				m, gate, _, atGate, atMill, follows := newMoments(t, tx)
				letter := run(t, tx, m.room, Save, save("handout", "Letter", nil))
				a := reveals(letter)
				a["type"], a["id"], a["kind"] = "codex.save", atGate, "scene"
				run(t, tx, m.room, Save, a)
				begin(t, tx, m.room, atGate)
				arrival := dbtest.Scalar[string](t, tx, `SELECT id::text FROM area_visit WHERE campaign_id = $1`, m.room.ID)
				second := atMill
				if name != "the arrival is taken back" {
					second = follows
				}
				begin(t, tx, m.room, second)
				run(t, tx, m.room, Save, cs.Action{"type": "codex.save", "kind": "scene", "id": second, "status": "done"})
				again(m, atGate)
				if s := m.now(); s.at != gate || s.statuses[0] != "active" {
					t.Fatalf("the first scene is played again: %+v", s)
				}

				refuses(t, tx, m.room, UndoEnter, leave(arrival), "notLatestStep")
				if c := loaded(t, tx, m.room); c.LatestBegin == nil || c.LatestBegin.SceneID != atGate || c.Arrival != nil {
					t.Fatalf("its begin is what is offered: %+v %+v", c.LatestBegin, c.Arrival)
				}
				m.takeBack()
				if s := m.now(); s.at != "" || s.statuses[0] != "planned" {
					t.Fatalf("the scene and the place are both given back: %+v", s)
				}
				if v, _ := shown(t, tx, letter); v != "gm" {
					t.Fatalf("what it revealed is sealed again: %s", v)
				}
			})
		})
	}
}
