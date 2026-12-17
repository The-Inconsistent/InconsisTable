package table

import (
	"context"
	"encoding/json"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/pack"
)

// A follower fielded from the codex, a kind's category, and the follower's stat block on its holder's phone (house
// decision #231), on the play fixture with a person kind of our own invention: a stance (friend, guard, rival) that
// says who may be given (friend, rival) and who may fight as a foe (rival), and a patron whose entry is fielded. A
// ranked order, so the party side is `party`.

// followerFixture is the play fixture with that person kind, and a lore kind that follows with no stats.
func followerFixture(t *testing.T) string {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(playFixture(t)), &m); err != nil {
		t.Fatal(err)
	}
	m["codex"] = map[string]any{"kinds": map[string]any{
		"npc": map[string]any{
			"fields": map[string]any{
				"stance": map[string]any{"type": "enum", "label": "Stance", "values": []any{"friend", "guard", "rival"}},
				"patron": map[string]any{"type": "ref", "label": "Patron", "entity": "character"},
				"mood":   map[string]any{"type": "text", "label": "Mood", "maxLength": 20, "visibility": "party"},
			},
			"follow": map[string]any{"label": "Follows", "cite": "Fixture p.9", "stats": "patron", "category": map[string]any{
				"field": "stance", "give": []any{"friend", "rival"}, "foe": []any{"rival"}, "playerRuns": []any{"friend", "rival"},
			}},
		},
		"lore": map[string]any{"fields": map[string]any{}, "follow": map[string]any{}},
	}}
	out, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

type fieldRoom struct {
	*play
	gm, ana, bo cs.Ctx
	hero, other string
}

// newFieldRoom is a room on that fixture with a pack (a public wolf, a gm lich and a gm wraith) and two characters,
// each held by a player, and a session running.
func newFieldRoom(t *testing.T, tx pgx.Tx) *fieldRoom {
	room := dbtest.NewRoom(t, tx)
	room.Pin(t, tx, followerFixture(t))
	dbtest.Exec(t, tx, `INSERT INTO session (campaign_id, number) VALUES ($1, 1)`, room.ID)
	p := &play{t, tx, room}
	version := p.attachPack()
	dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, cite, content_hash, body)
		VALUES ($1, 'wraith', 'character', 'wraith', '{}', 'gm', 'Fixture p.1', 'h', '{"level": 2}')`, version)
	r := &fieldRoom{play: p, gm: room.GM(), hero: p.character("Ash", 1), other: p.character("Bree", 1)}
	r.ana = room.Seat(t, tx, dbtest.User(t, tx, "Ana"), r.hero)
	r.bo = room.Seat(t, tx, dbtest.User(t, tx, "Bo"), r.other)
	return r
}

// person is a person of the room with this stance and patron ("" for none).
func (r *fieldRoom) person(title, stance, patron string) string {
	fields := map[string]any{}
	if stance != "" {
		fields["stance"] = stance
	}
	if patron != "" {
		fields["patron"] = patron
	}
	return r.send(r.gm, map[string]any{"type": "codex.save", "kind": "npc", "title": title, "fields": fields}).ID
}

func field(entryID string, over map[string]any) map[string]any {
	a := map[string]any{"type": "actor.spawn", "fromEntry": entryID, "count": 1.0}
	for k, v := range over {
		a[k] = v
	}
	return a
}

// served is the keys of the pack entries the rules route answers this seat for the query.
func (r *fieldRoom) served(c cs.Ctx, q pack.RulesQuery) []string {
	r.t.Helper()
	q.Limit = 200
	rules, err := pack.ReadRules(context.Background(), r.tx, c, q)
	if err != nil {
		r.t.Fatal(err)
	}
	keys := []string{}
	for _, e := range rules.Entries {
		keys = append(keys, e.Key)
	}
	return keys
}

// actorAs is the actor as a seat receives it; nil when the seat does not receive it.
func (r *fieldRoom) actorAs(c cs.Ctx, id string) *cs.Actor {
	for _, a := range r.seatView(c).State.Actors {
		if a.ID == id {
			return &a
		}
	}
	return nil
}

func TestACategoryKeepsAnEntryFromBeingGiven(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		guard := r.person("Gate guard", "guard", "lich")
		r.refused(r.gm, follow(guard, r.hero), "followNotAllowed")
		r.send(r.gm, follow(r.person("Old Hask", "friend", "lich"), r.hero))
		r.send(r.gm, follow(r.person("Vell", "rival", ""), r.hero))
		// No stance: allowed everywhere; a kind without a category: anything may be given.
		r.send(r.gm, follow(r.person("Stranger", "", ""), r.other))
		r.send(r.gm, follow(r.send(r.gm, map[string]any{"type": "codex.save", "kind": "lore", "title": "Oath"}).ID, r.other))
	})
}

func TestAFollowerIsFieldedOnThePartySideInFull(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		hask := r.person("Old Hask", "friend", "lich")
		r.send(r.gm, follow(hask, r.hero))
		r.send(r.gm, map[string]any{"type": "encounter.start"})
		// A foe's side asked, a bar asked: the follower joins the party side, in full, named after the entry.
		r.send(r.gm, field(hask, map[string]any{"side": "foe", "visibility": "bar"}))
		made := r.spawned("Old Hask")
		if _, side, visibility := r.combatantOf(made); side != "party" || visibility != "full" {
			t.Fatalf("the follower joined %s at %s, want party at full", side, visibility)
		}
		if a := r.actorAs(r.gm, made); a == nil || a.CodexEntryID == nil || *a.CodexEntryID != hask || a.Entity != "character" {
			t.Fatalf("the GM reads %+v, want it fielded from the entry", a)
		}
		// Every phone sees it (an ally), none is told the entry it came from.
		for _, c := range []cs.Ctx{r.ana, r.bo} {
			if a := r.actorAs(c, made); a == nil || a.CodexEntryID != nil {
				t.Fatalf("a phone reads %+v", a)
			}
		}
		// A second fielding takes the next number; a name given stands in for the title.
		r.send(r.gm, field(hask, nil))
		r.spawned("Old Hask 1")
		r.send(r.gm, field(hask, map[string]any{"name": "Hask's shade", "temporary": true}))
		r.spawned("Hask's shade")
	})
}

func TestAnEntryOutsideFoeFightsOnlyBesideTheParty(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		guard := r.person("Gate guard", "guard", "lich")
		rival := r.person("Vell", "rival", "wraith")
		plain := r.person("Stranger", "", "wolf")
		// With no fight nothing joins a side, so nothing is checked.
		r.send(r.gm, field(guard, map[string]any{"name": "Guard before"}))
		r.send(r.gm, map[string]any{"type": "encounter.start"})
		r.refused(r.gm, field(guard, nil), "entryNotFoe")
		r.refused(r.gm, field(guard, map[string]any{"side": "other"}), "entryNotFoe")
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM actor WHERE campaign_id = $1 AND name LIKE 'Gate guard%'`, r.room.ID); n != 0 {
			t.Fatalf("a refused fielding wrote %d actors", n)
		}
		r.send(r.gm, field(guard, map[string]any{"side": "party"}))
		if _, side, v := r.combatantOf(r.spawned("Gate guard")); side != "party" || v != "full" {
			t.Fatalf("the guard joined %s at %s", side, v)
		}
		r.send(r.gm, field(rival, nil))
		if _, side, _ := r.combatantOf(r.spawned("Vell")); side != "foe" {
			t.Fatalf("the rival joined %s", side)
		}
		r.send(r.gm, field(plain, nil))
		if _, side, _ := r.combatantOf(r.spawned("Stranger")); side != "foe" {
			t.Fatalf("an entry with no stance joined %s", side)
		}
	})
}

func TestFieldingNeedsAStatBlockOfThisRoom(t *testing.T) {
	db := dbtest.Open(t)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		r.refused(r.gm, field(r.person("Nobody much", "friend", ""), nil), "fieldNoStats")
		oath := r.send(r.gm, map[string]any{"type": "codex.save", "kind": "lore", "title": "Oath"}).ID
		r.refused(r.gm, field(oath, nil), "fieldNotDeclared")
		r.refused(r.gm, field(r.hero, nil), "entryNotFound")
		if r.refusedAny(r.ana, field(r.person("Old Hask", "friend", "lich"), nil)) == nil {
			t.Fatal("a player fielded an entry")
		}
		// Another room's entry, and a stat block no pack of this room serves.
		there := newFieldRoom(t, tx)
		r.refused(r.gm, field(there.person("Their man", "friend", "lich"), nil), "entryNotFound")
		gone := r.person("Lost", "friend", "lich")
		dbtest.Exec(t, tx, `DELETE FROM campaign_pack WHERE campaign_id = $1`, r.room.ID)
		r.refused(r.gm, field(gone, nil), "entryNotInPack")
	})
	// The second shape: the ledger fixture's lore kind follows with no stats and no category.
	lib := importLedger(t, db)
	dbtest.Tx(t, db, func(tx pgx.Tx) {
		r := newItemRoom(t, tx, lib)
		oath := r.send(r.gm, map[string]any{"type": "codex.save", "kind": "lore", "title": "The sworn blade"}).ID
		r.refused(r.gm, field(oath, nil), "fieldNotDeclared")
		r.send(r.gm, follow(oath, r.hero))
	})
}

func TestTheHolderIsServedItsFollowersStatBlock(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		hask := r.person("Old Hask", "friend", "lich")
		mine := pack.RulesQuery{Follower: hask}
		if got := r.served(r.ana, mine); len(got) != 0 {
			t.Fatalf("before the follow the player is served %v", got)
		}
		r.send(r.gm, follow(hask, r.hero))
		if got := r.served(r.ana, mine); !slices.Equal(got, []string{"lich"}) {
			t.Fatalf("the holder is served %v, want the lich", got)
		}
		if got := r.served(r.bo, mine); len(got) != 0 {
			t.Fatalf("another player is served %v", got)
		}
		if got := r.served(r.gm, mine); !slices.Equal(got, []string{"lich"}) {
			t.Fatalf("the GM is served %v", got)
		}
		// Nothing else widens: the gm entries by name, and the room's whole list, stay the GM's.
		for _, q := range []pack.RulesQuery{{Type: "character", Keys: []string{"lich"}}, {Type: "character", Keys: []string{"lich", "wraith"}}, {}} {
			if got := r.served(r.ana, q); slices.Contains(got, "lich") || slices.Contains(got, "wraith") {
				t.Fatalf("the holder is served %v for %+v", got, q)
			}
		}
		// Another entry the holder's character is not followed by, and an id of no entry.
		vell := r.person("Vell", "rival", "wraith")
		if got := r.served(r.ana, pack.RulesQuery{Follower: vell}); len(got) != 0 {
			t.Fatalf("the holder is served %v of an entry that follows nobody", got)
		}
		if got := r.served(r.ana, pack.RulesQuery{Follower: "00000000-0000-4000-8000-000000000999"}); len(got) != 0 {
			t.Fatalf("an id of no entry serves %v", got)
		}
		// Seats holding no character, and the entry asked from another room, are served nothing.
		screen := cs.Ctx{CampaignID: r.room.ID, Seat: cs.Seat{Kind: cs.SeatToken, Role: "screen"}}
		guest := cs.Ctx{CampaignID: r.room.ID, Seat: cs.Seat{Kind: cs.SeatToken, Role: "player", CharacterIDs: []string{}}}
		elsewhere := r.ana
		elsewhere.CampaignID = dbtest.NewRoom(t, r.tx).ID
		for who, c := range map[string]cs.Ctx{"screen": screen, "guest": guest, "another room": elsewhere} {
			if got := r.served(c, mine); len(got) != 0 {
				t.Fatalf("the %s is served %v", who, got)
			}
		}
		// A followed entry with no stat block serves the holder nothing, not the room's list.
		blank := r.person("Nobody", "friend", "")
		r.send(r.gm, follow(blank, r.hero))
		if got := r.served(r.ana, pack.RulesQuery{Follower: blank}); len(got) != 0 {
			t.Fatalf("a follower with no stat block serves %v", got)
		}
		// Taken back, it is the GM's again.
		r.send(r.gm, unfollow(hask))
		if got := r.served(r.ana, mine); len(got) != 0 {
			t.Fatalf("after taking it back the player is served %v", got)
		}
	})
}

// A followed entry fielded is run by the character it follows: unless the call names another runner, or its category
// keeps it the GM's (here a guard made to follow by hand, since a guard cannot be given).
func TestAFieldedFollowerIsRunByTheCharacterItFollows(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		hask := r.person("Old Hask", "friend", "lich")
		guard := r.person("Gate guard", "guard", "wolf")
		vell := r.person("Vell", "rival", "wraith")
		r.send(r.gm, follow(hask, r.hero))
		dbtest.Exec(t, tx, `UPDATE codex_entry SET follows_actor_id = $1 WHERE id = $2`, r.hero, guard)
		r.send(r.gm, map[string]any{"type": "encounter.start"})

		r.send(r.gm, field(hask, nil))
		if got := r.controllerOf(r.combatant(r.spawned("Old Hask"))); got != r.hero {
			t.Fatalf("the fielded follower is run by %q, want its character", got)
		}
		r.send(r.gm, field(hask, map[string]any{"name": "Hask for Bree", "controllerId": r.other}))
		if got := r.controllerOf(r.combatant(r.spawned("Hask for Bree"))); got != r.other {
			t.Fatalf("the follower named for Bree is run by %q", got)
		}
		r.send(r.gm, field(guard, nil))
		made := r.spawned("Gate guard")
		if _, side, _ := r.combatantOf(made); side != "party" || r.controllerOf(r.combatant(made)) != "" {
			t.Fatalf("the followed guard joined %s run by someone, want party run by the GM", side)
		}
		r.refused(r.gm, field(guard, map[string]any{"name": "Guard for Ash", "controllerId": r.hero}), "entryGMRuns")
		// An entry following nobody joins run by the GM.
		r.send(r.gm, field(vell, map[string]any{"side": "party"}))
		if got := r.controllerOf(r.combatant(r.spawned("Vell"))); got != "" {
			t.Fatalf("an entry following nobody is run by %q", got)
		}
	})
}

// An actor fielded before the fight is checked against its entry's category when it joins.
func TestAnActorFieldedEarlierJoinsAsItsCategoryAllows(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		r.send(r.gm, field(r.person("Gate guard", "guard", "wolf"), nil))
		r.send(r.gm, field(r.person("Vell", "rival", "wraith"), nil))
		r.send(r.gm, field(r.person("Old Hask", "friend", "lich"), nil))
		guard, vell, hask := r.spawned("Gate guard"), r.spawned("Vell"), r.spawned("Old Hask")
		r.send(r.gm, map[string]any{"type": "encounter.start"})
		add := func(id, side string, over map[string]any) map[string]any {
			a := map[string]any{"type": "encounter.add", "actorIds": []any{id}, "side": side}
			for k, v := range over {
				a[k] = v
			}
			return a
		}
		r.refused(r.gm, add(guard, "foe", nil), "entryNotFoe")
		r.refused(r.gm, add(guard, "other", nil), "entryNotFoe")
		r.refused(r.gm, add(guard, "party", map[string]any{"controllerId": r.hero}), "entryGMRuns")
		r.send(r.gm, add(guard, "party", nil))
		r.send(r.gm, add(vell, "foe", nil))
		r.send(r.gm, add(hask, "party", map[string]any{"controllerId": r.hero}))
		if got := r.controllerOf(r.combatant(hask)); got != r.hero {
			t.Fatalf("the friend joined run by %q", got)
		}
	})
}

// Taking a follower back hands the ally its character ran to the GM in the same step, an ally still; one the GM handed
// to someone else stays with them. Undo and Redo put both writes back.
func TestTakingAFollowerBackHandsItsAllyToTheGM(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		r := newFieldRoom(t, tx)
		hask := r.person("Old Hask", "friend", "lich")
		r.send(r.gm, follow(hask, r.hero))
		r.send(r.gm, map[string]any{"type": "encounter.start"})
		r.send(r.gm, field(hask, nil))
		r.send(r.gm, field(hask, map[string]any{"name": "Hask for Bree", "controllerId": r.other}))
		mine, bree := r.combatant(r.spawned("Old Hask")), r.combatant(r.spawned("Hask for Bree"))
		follows := func() string {
			return dbtest.Scalar[string](t, tx, `SELECT coalesce(follows_actor_id::text, '') FROM codex_entry WHERE id = $1`, hask)
		}

		back := r.send(r.gm, unfollow(hask)).ID
		if follows() != "" || r.controllerOf(mine) != "" || r.controllerOf(bree) != r.other {
			t.Fatalf("taken back: follows %q, its ally run by %q, Bree's by %q", follows(), r.controllerOf(mine), r.controllerOf(bree))
		}
		if _, side, v := r.combatantOf(r.spawned("Old Hask")); side != "party" || v != "full" {
			t.Fatalf("taken back, the ally is on %s at %s", side, v)
		}
		// The step loads in the GM's HISTORY and in every phone's view.
		if h := dbtest.Must[[]cs.HistoryLine](t)(ReadHistory(t.Context(), tx, r.gm)); len(h) == 0 || h[0].ID != back {
			t.Fatalf("the GM's HISTORY does not start with the take-back: %+v", h)
		}
		r.seatView(r.ana)
		r.seatView(r.bo)
		r.send(r.gm, map[string]any{"type": "event.undo", "actionId": back})
		if follows() != r.hero || r.controllerOf(mine) != r.hero {
			t.Fatalf("after Undo: follows %q, its ally run by %q", follows(), r.controllerOf(mine))
		}
		r.send(r.gm, map[string]any{"type": "event.redo", "actionId": back})
		if follows() != "" || r.controllerOf(mine) != "" || r.controllerOf(bree) != r.other {
			t.Fatalf("after Redo: follows %q, its ally run by %q, Bree's by %q", follows(), r.controllerOf(mine), r.controllerOf(bree))
		}
	})
}
