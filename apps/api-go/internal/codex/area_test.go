package codex

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// The party goes from place to place (house decision #248).

func enter(id string, show bool) cs.Action {
	return cs.Action{"type": "area.enter", "locationId": id, "show": show}
}

func leave(visit string) cs.Action { return cs.Action{"type": "area.undoEnter", "visitId": visit} }

func loaded(t *testing.T, tx pgx.Tx, room dbtest.Room) cs.Codex {
	t.Helper()
	got, err := Load(context.Background(), tx, room.ID)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestArrivingSendsThePlacesRevealsAndTakingItBackSealsThem(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		room := dbtest.NewRoom(t, tx)
		npc := run(t, tx, room, Save, save("npc", "Keeper", nil))
		known := run(t, tx, room, Save, save("lore", "Known", nil))
		gone := run(t, tx, room, Save, save("lore", "Gone", nil))
		run(t, tx, room, Reveal, cs.Action{"type": "codex.reveal", "id": known, "visibility": "party", "audienceMode": "all", "audience": []any{}})
		gate := run(t, tx, room, Save, save("location", "Gate", nil))
		mill := run(t, tx, room, Save, save("location", "Mill", reveals(npc, known, gone)))
		scene := run(t, tx, room, Save, save("scene", "S", nil))
		run(t, tx, room, Delete, cs.Action{"type": "codex.delete", "id": gone})
		begin(t, tx, room, scene)

		if got := loaded(t, tx, room); got.Arrival != nil || got.Trail == nil || len(got.Trail) != 0 {
			t.Fatalf("nowhere yet: %+v %v", got.Arrival, got.Trail)
		}
		first := run(t, tx, room, Enter, enter(gate, false))
		if v, _ := shown(t, tx, gate); v != "gm" {
			t.Fatal("a place is shown only when asked")
		}
		ctx, notices := cs.WithNotices(context.Background())
		r, err := Enter(ctx, tx, room.GM(), enter(mill, true))
		if err != nil {
			t.Fatal(err)
		}
		want := []cs.Notice{cs.RevealSkipped("Line C", "entryNotFound"), cs.AreaEntered("Mill", 2)}
		if !reflect.DeepEqual(*notices, want) {
			t.Fatalf("notices %+v, want %+v", *notices, want)
		}
		for _, e := range []string{mill, npc, known} {
			if v, at := shown(t, tx, e); v != "party" || !at {
				t.Fatalf("%s: %s %v", e, v, at)
			}
		}
		if statusOf(t, tx, scene) != "active" {
			t.Fatal("the scene being played is not touched")
		}
		got := loaded(t, tx, room)
		if !reflect.DeepEqual(got.Arrival, &cs.Arrival{ID: r.ID, LocationID: mill, Revealed: []string{mill, npc}}) ||
			!reflect.DeepEqual(got.Trail, []string{gate, mill}) {
			t.Fatalf("%+v %v", got.Arrival, got.Trail)
		}

		refuses(t, tx, room, Enter, enter(mill, false), "alreadyThere")
		refuses(t, tx, room, Enter, enter(npc, false), "notAPlace")
		refuses(t, tx, room, Enter, enter(gone, false), "entryNotFound")
		refuses(t, tx, room, Delete, cs.Action{"type": "codex.delete", "id": mill}, "partyIsHere")
		refuses(t, tx, room, UndoEnter, leave(first), "notLatestVisit")

		run(t, tx, room, UndoEnter, leave(r.ID))
		for _, e := range []string{mill, npc} {
			if v, at := shown(t, tx, e); v != "gm" || at {
				t.Fatalf("%s sealed again: %s %v", e, v, at)
			}
		}
		if v, _ := shown(t, tx, known); v != "party" {
			t.Fatal("an entry revealed before the arrival stays revealed")
		}
		if got := loaded(t, tx, room); got.Arrival.LocationID != gate || !reflect.DeepEqual(got.Trail, []string{gate}) {
			t.Fatalf("back at the gate: %+v %v", got.Arrival, got.Trail)
		}
		refuses(t, tx, room, UndoEnter, leave(r.ID), "notLatestVisit")
		run(t, tx, room, UndoEnter, leave(first))
		if got := loaded(t, tx, room); got.Arrival != nil {
			t.Fatal("nowhere again")
		}
	})
}

func TestAPlaceMadeOnTheSpotIsEnteredAndStaysWhenTakenBack(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		room := dbtest.NewRoom(t, tx)
		town := run(t, tx, room, Save, save("location", "Town", nil))
		inn := run(t, tx, room, Save, save("location", "Inn", nil))
		run(t, tx, room, Move, move(inn, town, 0))
		npc := run(t, tx, room, Save, save("npc", "Keeper", nil))
		make := func(title string, parent any) cs.Action {
			a := cs.Action{"type": "area.make", "title": title}
			if parent != nil {
				a["parentId"] = parent
			}
			return a
		}
		visit := run(t, tx, room, Make, make("Back alley", town))
		alley := loaded(t, tx, room).Arrival.LocationID
		if p := parentOf(t, tx, alley); p == nil || *p != town {
			t.Fatalf("inside the town: %v", p)
		}
		if got := positions(t, tx, inn, alley); !reflect.DeepEqual(got, []int{0, 1}) {
			t.Fatalf("last among its siblings: %v", got)
		}
		run(t, tx, room, UndoEnter, leave(visit))
		if n := dbtest.Scalar[int64](t, tx, `SELECT count(*) FROM codex_entry WHERE id = $1`, alley); n != 1 {
			t.Fatal("the place stays in the codex")
		}
		run(t, tx, room, Make, make("Nowhere yet", nil))
		if p := parentOf(t, tx, loaded(t, tx, room).Arrival.LocationID); p != nil {
			t.Fatalf("no parent: %v", *p)
		}
		refuses(t, tx, room, Make, make("In a person", npc), "parentOtherKind")
	})
}

// A place deleted between two arrivals leaves one stop, the later one, which TAKE BACK takes back whole; and the trail
// is loaded past what a seat is sent (its view cuts it).
func TestTheTrail(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		room := dbtest.NewRoom(t, tx)
		a := run(t, tx, room, Save, save("location", "A", nil))
		b := run(t, tx, room, Save, save("location", "B", nil))
		c := run(t, tx, room, Save, save("location", "C", nil))
		latest := ""
		for _, id := range []string{c, a, b, a, b, a} {
			latest = run(t, tx, room, Enter, enter(id, false))
		}
		run(t, tx, room, Delete, cs.Action{"type": "codex.delete", "id": b})
		if got := loaded(t, tx, room); !reflect.DeepEqual(got.Trail, []string{c, a}) || got.Arrival.ID != latest {
			t.Fatalf("one stop, the later: %v %+v", got.Trail, got.Arrival)
		}
		run(t, tx, room, UndoEnter, leave(latest))
		if got := loaded(t, tx, room).Trail; !reflect.DeepEqual(got, []string{c}) {
			t.Fatalf("taken back whole: %v", got)
		}
		run(t, tx, room, Enter, enter(a, false))
		for range cs.MaxTrail {
			run(t, tx, room, Enter, enter(c, false))
			run(t, tx, room, Enter, enter(a, false))
		}
		if got := loaded(t, tx, room).Trail; len(got) != 2*cs.MaxTrail+2 || got[len(got)-1] != a {
			t.Fatalf("%d stops: %v", len(got), got)
		}
	})
}

// A co-GM who may write the codex but not reveal moves the party; what the place would show is skipped and named.
func TestArrivingWithoutTheRevealPermission(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		room := dbtest.NewRoom(t, tx)
		mill := run(t, tx, room, Save, save("location", "Mill", nil))
		seat := room.GM()
		seat.Seat = cs.Seat{Kind: cs.SeatMember, Role: "player"}
		seat.CampaignOwnerID = nil
		ctx, notices := cs.WithNotices(context.Background())
		if _, err := Enter(ctx, tx, seat, enter(mill, true)); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(*notices, []cs.Notice{cs.RevealSkipped("Mill", "noPermission"), cs.AreaEntered("Mill", 0)}) {
			t.Fatalf("%+v", *notices)
		}
		if v, _ := shown(t, tx, mill); v != "gm" {
			t.Fatal("not shown")
		}
		var e *cs.Error
		if err := cs.RequirePerm(seat, cs.ActionPerms["area.enter"], ""); !errors.As(error(err), &e) || e.Code != "noPermission" {
			t.Fatalf("a player does not move the party: %v", err)
		}
	})
}

// What is made in a place starts sealed; without a GM nothing can be, so it is the party's at once (house decision #249).
func TestAnEntryMadeInAPlaceIsLinkedAndSealedWhereItCanBe(t *testing.T) {
	db := dbtest.Open(t)
	for mode, want := range map[string]string{cs.TableModeGM: "gm", cs.TableModeGMLess: "party"} {
		dbtest.Tx(t, db, func(tx pgx.Tx) {
			room := dbtest.NewRoom(t, tx)
			mill := run(t, tx, room, Save, save("location", "Mill", nil))
			dbtest.Exec(t, tx, `UPDATE campaign SET table_mode = $2 WHERE id = $1`, room.ID, mode)
			c := room.GM()
			c.TableMode = mode
			r, err := Save(context.Background(), tx, c, save("npc", "Hask", cs.Action{"linkFrom": mill}))
			if err != nil {
				t.Fatal(err)
			}
			if v, _ := shown(t, tx, r.ID); v != want {
				t.Fatalf("%s: the new entry is %q, want %q", mode, v, want)
			}
			if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM codex_link WHERE entry_id = $1 AND target_id = $2`, mill, r.ID); n != 1 {
				t.Fatalf("%s: %d links from the place", mode, n)
			}
		})
	}
}
