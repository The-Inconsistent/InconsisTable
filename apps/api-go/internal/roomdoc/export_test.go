package roomdoc

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/auth"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/pack"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/schema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/table"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/world"
)

var uuidRE = regexp.MustCompile(`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`)

// names is every row id of a room by a name that stays the same from one room to its copy: actors by name, entries by
// title, a picture by its entry's title, sessions by number, clocks by name, items by holder and place.
func names(t *testing.T, db *pgxpool.Pool, id string) map[string]string {
	t.Helper()
	out := map[string]string{id: "room"}
	for _, sql := range []string{
		`SELECT id::text, 'actor:' || name FROM actor WHERE campaign_id = $1`,
		`SELECT id::text, 'entry:' || title FROM codex_entry WHERE campaign_id = $1`,
		`SELECT image_id::text, 'picture:' || title FROM codex_entry WHERE campaign_id = $1 AND image_id IS NOT NULL`,
		`SELECT image_id::text, 'portrait:' || name FROM actor WHERE campaign_id = $1 AND image_id IS NOT NULL`,
		`SELECT id::text, 'session:' || number FROM session WHERE campaign_id = $1`,
		`SELECT id::text, 'clock:' || name FROM clock WHERE campaign_id = $1`,
		`SELECT i.id::text, 'item:' || a.name || ':' || i.ordinal FROM actor_item i JOIN actor a ON a.id = i.actor_id WHERE a.campaign_id = $1`,
	} {
		rows, err := db.Query(context.Background(), sql, id)
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			var row, name string
			if err := rows.Scan(&row, &name); err != nil {
				t.Fatal(err)
			}
			out[row] = name
		}
		rows.Close()
	}
	return out
}

// renamed is v with every id in it named, and an id the room does not hold marked.
func renamed(t *testing.T, v any, names map[string]string) any {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	text := uuidRE.ReplaceAllStringFunc(string(raw), func(id string) string {
		if name, has := names[id]; has {
			return name
		}
		return "unknown"
	})
	var out any
	if err := json.Unmarshal([]byte(text), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func sameJSON(t *testing.T, what string, want, got any) {
	t.Helper()
	var diffs []string
	var walk func(path string, w, g any)
	walk = func(path string, w, g any) {
		wm, wIsMap := w.(map[string]any)
		gm, gIsMap := g.(map[string]any)
		wl, wIsList := w.([]any)
		gl, gIsList := g.([]any)
		switch {
		case wIsMap && gIsMap:
			for key := range wm {
				walk(path+"."+key, wm[key], gm[key])
			}
			for key := range gm {
				if _, has := wm[key]; !has {
					walk(path+"."+key, nil, gm[key])
				}
			}
		case wIsList && gIsList && len(wl) == len(gl):
			for i := range wl {
				walk(fmt.Sprintf("%s[%d]", path, i), wl[i], gl[i])
			}
		case !reflect.DeepEqual(w, g):
			wj, _ := json.Marshal(w)
			gj, _ := json.Marshal(g)
			diffs = append(diffs, fmt.Sprintf("%s: want %.300s, got %.300s", path, wj, gj))
		}
	}
	walk("", want, got)
	slices.Sort(diffs)
	if len(diffs) > 0 {
		t.Errorf("%s differs:\n%s", what, strings.Join(diffs[:min(len(diffs), 30)], "\n"))
	}
}

func exported(t *testing.T, db *pgxpool.Pool, id string, pictures bool) map[string]any {
	t.Helper()
	d, err := Export(context.Background(), db, id, pictures)
	if err != nil {
		t.Fatal(err)
	}
	if _, issues := schema.Parse(cs.RoomDocument, d); len(issues) > 0 {
		t.Fatalf("the export is no document: %s", schema.Prettify(issues))
	}
	return d
}

func imported(t *testing.T, db *pgxpool.Pool, owner campaign.Owner, d map[string]any, opts Options) string {
	t.Helper()
	answer, err := Import(context.Background(), db, owner, d, opts)
	if err != nil {
		t.Fatal(err)
	}
	return *answer.CampaignID
}

// Each document imported, exported and imported again is the document: the second room reads back as the first did,
// and its export is the first export, id for id by name, but for when it was made.
func TestAnExportImportsAsItsRoom(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	for _, name := range []string{"d20", "bare", "ledger"} {
		t.Run(name, func(t *testing.T) {
			d := v.document(t, name)
			first := imported(t, db, owner, d, Options{})
			e := exported(t, db, first, true)
			second := imported(t, db, owner, e, Options{})
			r := readRoom(t, db, second, d)
			r.entries()
			r.actors()
			r.rest()
			again := exported(t, db, second, true)
			delete(e, "exportedAt")
			delete(again, "exportedAt")
			sameJSON(t, "the second export", renamed(t, e, names(t, db, first)), renamed(t, again, names(t, db, second)))
		})
	}
}

// A character's single XP awards travel (house decision #233): kept through export and import with their amount, reason,
// session and time, the XP the same as before (the fields carry it, the import adds nothing), and dropped, the XP kept,
// by a fresh start.
func TestXpAwardsTravel(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	xp := func(room string) (n int) {
		_ = db.QueryRow(context.Background(), `SELECT f.int_value FROM actor_field f JOIN actor a ON a.id = f.actor_id
			WHERE a.campaign_id = $1 AND a.name = 'Wren' AND f.field_id = 'xp'`, room).Scan(&n)
		return n
	}
	awards := func(room string) (out []string) {
		rows, err := db.Query(context.Background(), `SELECT x.amount || '|' || coalesce(x.reason, '-') || '|' || coalesce(s.number::text, '-')
			|| '|' || x.created_at FROM xp_award x LEFT JOIN session s ON s.id = x.session_id WHERE x.campaign_id = $1
			ORDER BY x.created_at`, room)
		if err != nil {
			t.Fatal(err)
		}
		out, err = pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	first := imported(t, db, owner, v.document(t, "ledger"), Options{})
	second := imported(t, db, owner, exported(t, db, first, true), Options{})
	if got := awards(second); len(got) != 2 || !reflect.DeepEqual(got, awards(first)) || !strings.HasPrefix(got[0], "3|Held the ford|1|") ||
		!strings.HasPrefix(got[1], "2|-|-|") {
		t.Errorf("awards: %v, then %v", awards(first), got)
	}
	if xp(first) != 12 || xp(second) != 12 {
		t.Errorf("xp: %d, then %d", xp(first), xp(second))
	}
	fresh := imported(t, db, owner, exported(t, db, first, true), Options{Fresh: true})
	if got := awards(fresh); len(got) != 0 || xp(fresh) != 12 {
		t.Errorf("a fresh start: awards %v, xp %d", got, xp(fresh))
	}
}

// Without its pictures a document names none, and imports.
func TestAnExportWithoutPictures(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	room := imported(t, db, owner, v.document(t, "d20"), Options{})
	e := exported(t, db, room, false)
	if _, has := e["images"]; has {
		t.Error("pictures in a document without them")
	}
	for _, x := range append(doc(e).list("codex"), doc(e).list("actors")...) {
		if _, has := x["imageId"]; has {
			t.Errorf("%v%v names a picture", x["title"], x["name"])
		}
	}
	copied := imported(t, db, owner, e, Options{})
	var pictures int
	_ = db.QueryRow(context.Background(), `SELECT count(*) FROM image WHERE campaign_id = $1`, copied).Scan(&pictures)
	if pictures != 0 {
		t.Errorf("pictures: %d", pictures)
	}
}

func gmOf(owner campaign.Owner, id string) cs.Ctx {
	return cs.Ctx{CampaignID: id, UserID: &owner.UserID, CampaignOwnerID: &owner.UserID, TableMode: cs.TableModeGM,
		Seat: cs.Seat{Kind: cs.SeatMember, Role: "gm"}}
}

// act runs actions in the room as its GM, through the table's own path.
func act(t *testing.T, db *pgxpool.Pool, owner campaign.Owner, id string, actions ...map[string]any) []string {
	t.Helper()
	ids := []string{}
	for _, raw := range actions {
		a, issues := cs.ParseAction(viaJSON(t, raw))
		if len(issues) > 0 {
			t.Fatalf("%v: %s", raw["type"], schema.Prettify(issues))
		}
		err := core.InTx(context.Background(), db, func(tx pgx.Tx) error {
			result, err := table.ApplyAction(context.Background(), tx, gmOf(owner, id), a)
			ids = append(ids, result.ID)
			return err
		})
		if err != nil {
			t.Fatalf("%v: %v", raw["type"], err)
		}
	}
	return ids
}

// gmView is what the room's GM is sent, every id named.
func gmView(t *testing.T, db *pgxpool.Pool, owner campaign.Owner, id string) any {
	t.Helper()
	loaded, err := table.LoadSnapshot(context.Background(), db, id)
	if err != nil {
		t.Fatal(err)
	}
	v := view.Of(loaded.Snapshot, loaded.Compiled, gmOf(owner, id))
	out := renamed(t, map[string]any{"state": v.State, "codex": v.Codex}, names(t, db, id))
	var strip func(any)
	strip = func(x any) {
		switch x := x.(type) {
		case map[string]any:
			for _, key := range []string{"stateVersion", "rev"} {
				delete(x, key)
			}
			for _, child := range x {
				strip(child)
			}
		case []any:
			for _, child := range x {
				strip(child)
			}
			// Rows made in one transaction share their time, so the order they load in is the ids': compare by name.
			slices.SortStableFunc(x, func(a, b any) int {
				am, _ := a.(map[string]any)
				bm, _ := b.(map[string]any)
				an, _ := am["id"].(string)
				bn, _ := bm["id"].(string)
				return strings.Compare(an, bn)
			})
		}
	}
	strip(out)
	return out
}

// A room built through the table's actions, exported and imported, is the same room to its GM: three rooms, between
// them every part a document carries (a spawned foe's options, an abandoned session, an entry made from a pack entry, a
// build with items, a picture, session dates and an award, a retired character, a stacked condition, an advance part
// paid).
func TestTheGMSeesTheSameRoom(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	version := func(table, slug string) string {
		var id string
		if err := db.QueryRow(context.Background(), `SELECT v.id::text FROM `+table+`_version v JOIN `+table+` x ON x.id = v.`+table+`_id
			WHERE x.owner_user_id = $1 AND x.slug = $2`, owner.UserID, slug).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}

	d20 := imported(t, db, owner, v.document(t, "d20"), Options{})
	act(t, db, owner, d20,
		map[string]any{"type": "session.start", "title": "Cut short"},
		map[string]any{"type": "session.abandon", "recap": "The storm came in."},
		// An entry made from a pack entry keeps where it came from (house decision #97).
		map[string]any{"type": "codex.fromPack", "kind": "npc", "entity": "creature", "key": "ember-wisp"})
	ledger := imported(t, db, owner, v.document(t, "ledger"), Options{})

	var skirmish string
	if err := core.InTx(context.Background(), db, func(tx pgx.Tx) error {
		var err error
		skirmish, err = campaign.NewRoom(context.Background(), tx, "Raid", &owner, nil, nil)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	ids := act(t, db, owner, skirmish,
		map[string]any{"type": "campaign.setRuleset", "rulesetVersionId": version("ruleset", "sample-skirmish")},
		map[string]any{"type": "campaign.attachPack", "packVersionId": version("pack", "sample-raiders")},
		map[string]any{"type": "actor.create", "kind": "pc", "name": "Tamsin", "entityType": "character"},
		map[string]any{"type": "actor.spawn", "packVersionId": version("pack", "sample-raiders"), "key": "iron-warden", "count": 1,
			"options": []any{"quick", "scaled"}},
		map[string]any{"type": "codex.save", "kind": "location", "title": "The ford"},
		map[string]any{"type": "clock.create", "name": "Reinforcements", "segments": 6},
	)
	act(t, db, owner, skirmish,
		map[string]any{"type": "codex.reveal", "id": ids[4], "visibility": "party", "audienceMode": "all", "audience": []any{}},
		map[string]any{"type": "clock.tick", "id": ids[5], "delta": 2},
		map[string]any{"type": "session.start", "title": "The ford"},
		map[string]any{"type": "session.end", "recap": "We held @[The ford](" + ids[4] + ")."},
		// Reeling stacks (#232).
		map[string]any{"type": "condition.add", "actorId": ids[2], "condition": "reeling"},
		map[string]any{"type": "condition.add", "actorId": ids[2], "condition": "reeling"},
	)
	// Tamsin's seat went (#232).
	if _, err := db.Exec(context.Background(), `UPDATE actor SET status = 'retired' WHERE id = $1`, ids[2]); err != nil {
		t.Fatal(err)
	}

	for name, room := range map[string]string{"d20": d20, "ledger": ledger, "skirmish": skirmish} {
		t.Run(name, func(t *testing.T) {
			copied := imported(t, db, owner, exported(t, db, room, true), Options{})
			sameJSON(t, "the GM's view", gmView(t, db, owner, room), gmView(t, db, owner, copied))
		})
	}
}

// A reference to something the room no longer holds is left out, and the document still imports: a mention keeps its
// words, a prepared line naming a deleted entry goes, a deleted character leaves a Test line's takers.
func TestAnExportLeavesNothingDangling(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	room := imported(t, db, owner, v.document(t, "d20"), Options{})
	byTitle := func(title string) string {
		var id string
		if err := db.QueryRow(context.Background(), `SELECT id::text FROM codex_entry WHERE campaign_id = $1 AND title = $2`, room, title).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	var mara string
	_ = db.QueryRow(context.Background(), `SELECT id::text FROM actor WHERE campaign_id = $1 AND name = 'Mara'`, room).Scan(&mara)
	act(t, db, owner, room,
		map[string]any{"type": "codex.delete", "id": byTitle("Notice")},
		map[string]any{"type": "codex.delete", "id": byTitle("The hill road")},
		map[string]any{"type": "codex.delete", "id": byTitle("Harbour town")},
		map[string]any{"type": "actor.delete", "id": mara})
	e := exported(t, db, room, true)
	copied := imported(t, db, owner, e, Options{})
	var quay, gmNotes, recap string
	_ = db.QueryRow(context.Background(), `SELECT body FROM codex_entry WHERE campaign_id = $1 AND title = 'Quay'`, copied).Scan(&quay)
	_ = db.QueryRow(context.Background(), `SELECT gm_notes FROM codex_entry WHERE campaign_id = $1 AND title = 'Harbourmaster Oyle'`, copied).Scan(&gmNotes)
	_ = db.QueryRow(context.Background(), `SELECT recap FROM session WHERE campaign_id = $1 AND number = 1`, copied).Scan(&recap)
	if quay != "Wet stones below Harbour town." || recap != "The crew came ashore at Harbour town." || !strings.Contains(gmNotes, "@[The Salt Guild](") {
		t.Errorf("mentions: %q %q %q", quay, recap, gmNotes)
	}
	var prep map[string]any
	_ = db.QueryRow(context.Background(), `SELECT prep FROM codex_entry WHERE campaign_id = $1 AND title = 'Trouble on the quay'`, copied).Scan(&prep)
	if len(doc(prep).list("exits")) != 0 || len(doc(prep).list("reveals")) != 0 || len(doc(prep).list("picks")) != 1 {
		t.Errorf("prep: %v", prep)
	}
	if takers := strs(doc(prep).list("tests")[0]["actorIds"]); len(takers) != 0 {
		t.Errorf("takers: %v", takers)
	}
}

// A temporary creature is not exported (#232): it would come back as a permanent actor, and what named it (an audience,
// a Test line's takers) is dropped as a reference to an actor the room no longer holds, so the document still imports.
func TestAnExportLeavesTemporaryActorsOut(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	room := imported(t, db, owner, v.document(t, "d20"), Options{})
	if _, err := db.Exec(context.Background(), `UPDATE actor SET temporary = true WHERE campaign_id = $1 AND name = 'Mara'`, room); err != nil {
		t.Fatal(err)
	}
	e := exported(t, db, room, true)
	for _, a := range doc(e).list("actors") {
		if a["name"] == "Mara" {
			t.Errorf("a temporary actor was exported: %v", a)
		}
	}
	copied := imported(t, db, owner, e, Options{})
	var n int
	_ = db.QueryRow(context.Background(), `SELECT count(*) FROM actor WHERE campaign_id = $1 AND name = 'Mara'`, copied).Scan(&n)
	if n != 0 {
		t.Errorf("Mara came back: %d", n)
	}
	var visibility string
	_ = db.QueryRow(context.Background(), `SELECT visibility FROM codex_entry WHERE campaign_id = $1 AND title = 'Notice'`, copied).Scan(&visibility)
	if visibility != "gm" {
		t.Errorf("an entry listed only for Mara: %q", visibility)
	}
}

// A fresh start (house decision #103): no sessions, nothing revealed, scenes planned and picks off, every resource and
// pool at its start, no conditions, every character active, no next session or safety lines; builds and where their next
// advance counts from, fields, held records, items and where an entry came from stay.
func TestAFreshStart(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	room := imported(t, db, owner, v.document(t, "d20"), Options{Fresh: true})
	count := func(sql string) int {
		var n int
		if err := db.QueryRow(context.Background(), sql, room).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for what, sql := range map[string]string{
		"sessions":    `SELECT count(*) FROM session WHERE campaign_id = $1`,
		"been":        `SELECT count(*) FROM area_visit WHERE campaign_id = $1`,
		"revealed":    `SELECT count(*) FROM codex_entry WHERE campaign_id = $1 AND (visibility <> 'gm' OR revealed_at IS NOT NULL OR image_revealed)`,
		"readers":     `SELECT count(*) FROM codex_reveal r JOIN codex_entry e ON e.id = r.entry_id WHERE e.campaign_id = $1`,
		"not planned": `SELECT count(*) FROM codex_entry WHERE campaign_id = $1 AND kind = 'scene' AND status <> 'planned'`,
		"conditions":  `SELECT count(*) FROM actor_condition c JOIN actor a ON a.id = c.actor_id WHERE a.campaign_id = $1`,
		"pools":       `SELECT count(*) FROM resource_pool WHERE campaign_id = $1 AND value <> 0`,
		"next or safety": `SELECT count(*) FROM campaign WHERE id = $1 AND (next_session_at IS NOT NULL OR next_session_place IS NOT NULL
			AND next_session_place <> '' OR safety <> '{"lines":[],"veils":[],"xCard":true}'::jsonb)`,
		"picks on": `SELECT count(*) FROM codex_entry, jsonb_array_elements(prep->'picks') p, jsonb_array_elements(p->'rows') r
			WHERE campaign_id = $1 AND (r->>'on')::boolean`,
	} {
		if n := count(sql); n != 0 {
			t.Errorf("%s: %d", what, n)
		}
	}
	plain := imported(t, db, owner, v.document(t, "d20"), Options{})
	hp := func(id string) (hp int) {
		_ = db.QueryRow(context.Background(), `SELECT r.value FROM actor_resource r JOIN actor a ON a.id = r.actor_id
			WHERE a.campaign_id = $1 AND a.name = 'Mara' AND r.resource_id = 'hp'`, id).Scan(&hp)
		return hp
	}
	if hp(room) == 8 || hp(plain) != 8 {
		t.Errorf("hp: fresh %d, as it was %d", hp(room), hp(plain))
	}
	if n := count(`SELECT count(*) FROM actor_field f JOIN actor a ON a.id = f.actor_id WHERE a.campaign_id = $1 AND f.field_id = 'charms'`); n != 1 {
		t.Errorf("held charms: %d", n)
	}
	// Where an entry came from is prep, not play (house decision #97).
	if n := count(`SELECT count(*) FROM codex_entry WHERE campaign_id = $1 AND source->>'key' = 'ember-wisp'`); n != 1 {
		t.Errorf("an entry's source: %d", n)
	}
	// A given person stays given, sealed again (house decision #229).
	if n := count(`SELECT count(*) FROM codex_entry e JOIN actor a ON a.id = e.follows_actor_id
		WHERE e.campaign_id = $1 AND a.name = 'Mara' AND e.visibility = 'gm'`); n != 1 {
		t.Errorf("a follow: %d", n)
	}
	ledger := imported(t, db, owner, v.document(t, "ledger"), Options{Fresh: true})
	var items, builds int
	_ = db.QueryRow(context.Background(), `SELECT count(*) FROM actor_item i JOIN actor a ON a.id = i.actor_id WHERE a.campaign_id = $1`, ledger).Scan(&items)
	_ = db.QueryRow(context.Background(), `SELECT count(*) FROM actor_build b JOIN actor a ON a.id = b.actor_id WHERE a.campaign_id = $1`, ledger).Scan(&builds)
	if items != 5 || builds != 1 {
		t.Errorf("a fresh start keeps builds and items: %d %d", builds, items)
	}
	// Every character active again; where an advance counts from stays with the build (#181).
	if n := count(`SELECT count(*) FROM actor WHERE campaign_id = $1 AND status <> 'active'`); n != 0 {
		t.Errorf("not active: %d", n)
	}
	var xpAt int
	var waived bool
	_ = db.QueryRow(context.Background(), `SELECT b.xp_at_ascension, b.package_waived FROM actor_build b JOIN actor a ON a.id = b.actor_id
		WHERE a.campaign_id = $1`, ledger).Scan(&xpAt, &waived)
	if xpAt != 10 || !waived {
		t.Errorf("the advance: %d %v", xpAt, waived)
	}
	// A fitting on a line of the build stays on it (house decision #102).
	var onLine int
	_ = db.QueryRow(context.Background(), `SELECT count(*) FROM actor_item i JOIN actor a ON a.id = i.actor_id
		WHERE a.campaign_id = $1 AND i.fitted_line = 'weapons/Lantern Staff'`, ledger).Scan(&onLine)
	if onLine != 1 {
		t.Errorf("a fitting on the build's line: %d", onLine)
	}
	// The dry run honours it.
	answer, err := Import(context.Background(), db, owner, v.document(t, "d20"), Options{DryRun: true, Fresh: true})
	if err != nil || answer.Counts.Sessions != 0 {
		t.Errorf("dry run: %+v %v", answer.Counts, err)
	}
}

// The route: its owner running the room gets the file, named after the room; no seat or no room is 404, a seat that is
// not the owner's 403, no user 404; `?pictures=0` leaves the pictures out; the admin key reads any room.
func TestTheExportRoute(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	s := &Service{DB: db, Auth: &auth.Service{DB: db}}
	ctx := context.Background()
	device := func() (string, string) {
		cookie := auth.DeviceCookie + "=" + auth.NewSecret()
		user, err := s.Auth.EnsureDeviceUser(ctx, cookie)
		if err != nil || user == nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			_, _ = db.Exec(ctx, `DELETE FROM campaign WHERE owner_user_id = $1`, user.UserID)
			_, _ = db.Exec(ctx, `DELETE FROM app_user WHERE id = $1`, user.UserID)
		})
		return cookie, user.UserID
	}
	ownerCookie, ownerID := device()
	for _, f := range []string{"d20Ruleset", "d20Pack", "world"} {
		var err error
		switch f {
		case "d20Ruleset":
			_, err = ruleset.Import(ctx, db, ownerID, v.fixture(t, f))
		case "d20Pack":
			_, err = pack.Import(ctx, db, ownerID, v.fixture(t, f))
		default:
			_, err = world.Import(ctx, db, ownerID, v.fixture(t, f))
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	room := imported(t, db, campaign.Owner{UserID: ownerID, Name: "Owner"}, v.document(t, "d20"), Options{})
	get := func(path, cookie, key string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodGet, path, nil)
		if cookie != "" {
			r.Header.Set("Cookie", cookie)
		}
		if key != "" {
			r.Header.Set("X-Admin-Key", key)
		}
		r.SetPathValue("id", uuidRE.FindString(path))
		w := httptest.NewRecorder()
		if key != "" || strings.HasPrefix(path, "/api/admin") {
			core.Serve(s.AdminExport)(w, r)
		} else {
			core.Serve(s.Export)(w, r)
		}
		return w
	}
	w := get("/api/campaigns/"+room+"/export", ownerCookie, "")
	if w.Code != http.StatusOK || w.Header().Get("Content-Disposition") != `attachment; filename="harbour-watch.room.json"` ||
		!strings.Contains(w.Body.String(), `"base64":"`) {
		t.Errorf("owner: %d %v", w.Code, w.Header())
	}
	var d map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil {
		t.Fatalf("not JSON: %v", err)
	}
	if _, issues := schema.Parse(cs.RoomDocument, d); len(issues) > 0 {
		t.Errorf("not a document: %s", schema.Prettify(issues))
	}
	if w := get("/api/campaigns/"+room+"/export?pictures=0", ownerCookie, ""); w.Code != http.StatusOK || strings.Contains(w.Body.String(), "base64") {
		t.Errorf("without pictures: %d", w.Code)
	}
	if w := get("/api/campaigns/"+room+"/export", "", ""); w.Code != http.StatusNotFound {
		t.Errorf("no user: %d", w.Code)
	}
	playerCookie, playerID := device()
	if w := get("/api/campaigns/"+room+"/export", playerCookie, ""); w.Code != http.StatusNotFound {
		t.Errorf("no seat: %d", w.Code)
	}
	if _, err := db.Exec(ctx, `INSERT INTO membership (campaign_id, user_id, role) VALUES ($1, $2, 'player')`, room, playerID); err != nil {
		t.Fatal(err)
	}
	if w := get("/api/campaigns/"+room+"/export", playerCookie, ""); w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "roomExportOwnerOnly") {
		t.Errorf("a player: %d %s", w.Code, w.Body)
	}
	if w := get("/api/campaigns/00000000-0000-4000-8000-000000000999/export", ownerCookie, ""); w.Code != http.StatusNotFound {
		t.Errorf("no room: %d", w.Code)
	}
	t.Setenv("ADMIN_KEY", "an-admin-key-for-the-test")
	logged := func() int {
		t.Helper()
		var n int
		if err := db.QueryRow(ctx, `SELECT count(*) FROM admin_event
			WHERE action = 'room.export' AND actor_user_id = 'admin-key' AND campaign_id = $1`, room).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if w := get("/api/admin/campaigns/"+room+"/export", "", ""); w.Code != http.StatusUnauthorized {
		t.Errorf("admin without key: %d", w.Code)
	}
	if w := get("/api/admin/campaigns/"+room+"/export", "", "wrong"); w.Code != http.StatusForbidden {
		t.Errorf("admin wrong key: %d", w.Code)
	}
	// Neither the owner's export nor a refused key is the admin key doing something.
	if n := logged(); n != 0 {
		t.Errorf("logged before the admin's export: %d", n)
	}
	if w := get("/api/admin/campaigns/"+room+"/export?pictures=0", "", "an-admin-key-for-the-test"); w.Code != http.StatusOK {
		t.Errorf("admin: %d %s", w.Code, w.Body)
	}
	if n := logged(); n != 1 {
		t.Errorf("logged after the admin's export: %d", n)
	}
	none := "00000000-0000-4000-8000-000000000999"
	if w := get("/api/admin/campaigns/"+none+"/export", "", "an-admin-key-for-the-test"); w.Code != http.StatusNotFound {
		t.Errorf("admin, no room: %d", w.Code)
	}
	var strays int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM admin_event WHERE campaign_id = $1`, none).Scan(&strays); err != nil || strays != 0 {
		t.Errorf("logged for no room: %d %v", strays, err)
	}
	// A log that cannot be written refuses the export: the trigger fails this room's rows only.
	drop := func() { _, _ = db.Exec(ctx, `DROP FUNCTION IF EXISTS refuse_export_log() CASCADE`) }
	drop()
	t.Cleanup(drop)
	if _, err := db.Exec(ctx, `CREATE FUNCTION refuse_export_log() RETURNS trigger LANGUAGE plpgsql AS
		'BEGIN RAISE EXCEPTION ''no log''; END'`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `CREATE TRIGGER refuse_export_log BEFORE INSERT ON admin_event FOR EACH ROW
		WHEN (NEW.campaign_id = '`+room+`') EXECUTE FUNCTION refuse_export_log()`); err != nil {
		t.Fatal(err)
	}
	if w := get("/api/admin/campaigns/"+room+"/export?pictures=0", "", "an-admin-key-for-the-test"); w.Code != http.StatusInternalServerError || strings.Contains(w.Body.String(), "inconsistable-room") {
		t.Errorf("admin without a log: %d %s", w.Code, w.Body)
	}
}

// A session still running when the room is exported comes back ended at the export's time, with no award (#232): nothing
// is live in a new room.
func TestAnExportEndsARunningSession(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	room := imported(t, db, owner, v.document(t, "ledger"), Options{})
	act(t, db, owner, room, map[string]any{"type": "session.start", "title": "Still going"})
	e := exported(t, db, room, true)
	sessions := doc(e).list("sessions")
	last := sessions[len(sessions)-1]
	exportedAt, _ := time.Parse(time.RFC3339Nano, e["exportedAt"].(string))
	if last["title"] != "Still going" || last["endedAt"] != core.ISOTime(exportedAt) || last["award"] != nil || last["abandoned"] != nil {
		t.Errorf("the running session: %v, exported at %v", last, e["exportedAt"])
	}
	copied := imported(t, db, owner, e, Options{})
	var running int
	_ = db.QueryRow(context.Background(), `SELECT count(*) FROM session WHERE campaign_id = $1 AND ended_at IS NULL`, copied).Scan(&running)
	if running != 0 {
		t.Errorf("a session still running: %d", running)
	}
}

// What names a pack the room is no longer served is left out and counted (#232): a pack taken down leaves `expects`, an
// item of a detached pack is written by hand under its key, an entry made from one loses its source and a field naming
// one is cleared; the document still imports.
func TestAnExportLeavesUnservedPacksOut(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	ctx := context.Background()
	report := func(room string) Report {
		t.Helper()
		p, err := prepare(ctx, db, room, true)
		if err != nil {
			t.Fatal(err)
		}
		return p.Report
	}

	ledger := imported(t, db, owner, v.document(t, "ledger"), Options{})
	if r := report(ledger); r != (Report{}) {
		t.Errorf("a room served all it names: %+v", r)
	}
	var pack string
	_ = db.QueryRow(ctx, `SELECT pack_version_id::text FROM campaign_pack WHERE campaign_id = $1`, ledger).Scan(&pack)
	act(t, db, owner, ledger, map[string]any{"type": "campaign.detachPack", "packVersionId": pack})
	if r := report(ledger); r != (Report{Items: 5, Sources: 1, Builds: 1}) {
		t.Errorf("detached: %+v", r)
	}
	detached := exported(t, db, ledger, true)
	for _, x := range doc(detached).list("actors")[0]["items"].([]any) {
		item := x.(map[string]any)
		if _, has := item["entry"]; has || !strings.Contains(item["name"].(string), ".") {
			t.Errorf("an item of a detached pack: %v", item)
		}
	}
	// Her build is written as the sheet it made, a hero by hand, without the fitting on her build's line (#183).
	wren := doc(detached).list("actors")[0]
	if _, has := wren["build"]; has || wren["entityType"] == nil || wren["fields"] == nil {
		t.Errorf("a build of a detached pack: %v", wren)
	}
	for _, x := range wren["items"].([]any) {
		if _, has := x.(map[string]any)["fittedLine"]; has {
			t.Errorf("a fitting on a build's line: %v", x)
		}
	}
	if _, err := Import(ctx, db, owner, detached, Options{DryRun: true}); err != nil {
		t.Errorf("the detached room's document: %v", err)
	}

	// A detached bestiary: the quay's danger row filled from a creature keeps its words and loses its `from`, the person
	// made from one loses its source, Mara's charm goes, and the document imports.
	detachedD20 := imported(t, db, owner, v.document(t, "d20"), Options{})
	_ = db.QueryRow(ctx, `SELECT pack_version_id::text FROM campaign_pack WHERE campaign_id = $1`, detachedD20).Scan(&pack)
	act(t, db, owner, detachedD20, map[string]any{"type": "campaign.detachPack", "packVersionId": pack})
	if r := report(detachedD20); r != (Report{Pictures: 3, Sources: 3}) {
		t.Errorf("detached d20: %+v", r)
	}
	e20 := exported(t, db, detachedD20, true)
	if charms := doc(e20).list("actors")[0]["fields"].(map[string]any)["charms"]; len(charms.([]any)) != 0 {
		t.Errorf("a charm of a detached pack: %v", charms)
	}
	for _, x := range doc(e20).list("codex") {
		fields, _ := x["fields"].(map[string]any)
		for _, row := range doc(fields).list("dangers") {
			if _, has := row["from"]; has {
				t.Errorf("a row keeps a detached pack's entry: %v", row)
			}
		}
	}
	if _, err := Import(ctx, db, owner, e20, Options{DryRun: true}); err != nil {
		t.Errorf("the detached d20 room's document: %v", err)
	}

	d20 := imported(t, db, owner, v.document(t, "d20"), Options{})
	if _, err := db.Exec(ctx, `UPDATE pack SET disabled_at = now() WHERE owner_user_id = $1 AND slug = 'sample-bestiary'`, owner.UserID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = db.Exec(ctx, `UPDATE pack SET disabled_at = NULL WHERE owner_user_id = $1`, owner.UserID)
	})
	if r := report(d20); r != (Report{Pictures: 3, Packs: 1, Sources: 3}) {
		t.Errorf("taken down: %+v", r)
	}
	e := exported(t, db, d20, true)
	if expects, _ := e["expects"].(map[string]any); expects["packs"] != nil && len(expects["packs"].([]any)) != 0 {
		t.Errorf("expects: %v", expects)
	}
	for _, x := range doc(e).list("codex") {
		if _, has := x["source"]; has {
			t.Errorf("%v keeps a source", x["title"])
		}
	}
}

// A document whose character has a ledger build, for a room served no pack of its catalogue, imports (#183): the build
// is dropped and counted by name, the character comes in typed with her sheet and can be rebuilt by no one yet.
func TestADocumentWhoseBuildHasNoCatalogueImports(t *testing.T) {
	db := dbtest.Open(t)
	v := load(t)
	owner := library(t, db, v)
	ctx := context.Background()
	d := v.document(t, "ledger")
	delete(d["expects"].(map[string]any), "packs")
	doc(d).list("actors")[0]["items"] = []any{} // the staff and the rest are the pack's entries
	for _, e := range doc(d).list("codex") {
		delete(e, "fields") // a field naming a pack entry
	}
	answer, err := Import(ctx, db, owner, d, Options{})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(answer.Builds, []string{"Wren"}) {
		t.Errorf("builds dropped: %v", answer.Builds)
	}
	var entity string
	var builds int
	_ = db.QueryRow(ctx, `SELECT a.entity_type, (SELECT count(*) FROM actor_build WHERE actor_id = a.id AND build IS NOT NULL)
		FROM actor a WHERE a.campaign_id = $1 AND a.name = 'Wren'`, *answer.CampaignID).Scan(&entity, &builds)
	if entity == "" || builds != 0 {
		t.Errorf("her sheet stays without the build: %q %d", entity, builds)
	}
	// With the pack the document names, the build is kept as before.
	if full, err := Import(ctx, db, owner, v.document(t, "ledger"), Options{DryRun: true}); err != nil || len(full.Builds) != 0 {
		t.Errorf("with its catalogue: %v %v", full.Builds, err)
	}
}
