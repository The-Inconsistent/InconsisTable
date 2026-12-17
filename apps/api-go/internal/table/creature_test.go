package table

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/pack"
)

// The GM's own creatures (house decision #241), through ApplyAction as the gateway runs them, on the strike fixture with
// a brute's arms declared as its parts and a codex entry that names a brute.

func newCreaturePlay(t *testing.T, tx pgx.Tx, edits ...func(map[string]any)) *play {
	return newStrikePlay(t, tx, append([]func(map[string]any){func(m map[string]any) {
		for _, e := range m["entities"].([]any) {
			if e := e.(map[string]any); e["id"] == "brute" {
				e["fields"].(map[string]any)["arms"].(map[string]any)["parts"] = "arm"
			}
		}
		m["codex"] = map[string]any{"kinds": map[string]any{"npc": map[string]any{"fields": map[string]any{
			"block": map[string]any{"type": "ref", "label": "Stat block", "entity": "brute"}}}}}
	}}, edits...)...)
}

func claw(pierce int) map[string]any {
	return map[string]any{"name": "Claw", "body": map[string]any{"damage": 3.0, "pierce": float64(pierce), "close": true}}
}

func keyed(part map[string]any, key string) map[string]any {
	part["key"] = key
	return part
}

// brute is a creature.save of a brute with these arms; over replaces its other values.
func bruteSave(name string, hide int, over map[string]any, arms ...any) map[string]any {
	a := map[string]any{"type": "creature.save", "entity": "brute", "name": name, "body": map[string]any{"hide": float64(hide)},
		"parts": map[string]any{"arms": append([]any{}, arms...)}}
	for k, v := range over {
		a[k] = v
	}
	return a
}

type ownEntry struct {
	Name, Type, Visibility string
	Cite                   *string
	Tags                   []string
	Arms                   []string
	Version                string
}

// own is the entries of the room's own pack as attached, by key.
func (p *play) own() map[string]ownEntry {
	p.t.Helper()
	rows := dbtest.Must[pgx.Rows](p.t)(p.tx.Query(context.Background(), `SELECT e.key, e.name, e.type, e.visibility, e.cite, e.tags, e.body, v.version
		FROM campaign_pack cp JOIN pack_version v ON v.id = cp.pack_version_id JOIN pack_entry e ON e.pack_version_id = v.id
		WHERE cp.campaign_id = $1 AND v.own`, p.room.ID))
	defer rows.Close()
	out := map[string]ownEntry{}
	for rows.Next() {
		var key string
		var e ownEntry
		var body []byte
		if err := rows.Scan(&key, &e.Name, &e.Type, &e.Visibility, &e.Cite, &e.Tags, &body, &e.Version); err != nil {
			p.t.Fatal(err)
		}
		var b struct{ Arms []string }
		if err := json.Unmarshal(body, &b); err != nil {
			p.t.Fatal(err)
		}
		e.Arms = b.Arms
		out[key] = e
	}
	if rows.Err() != nil {
		p.t.Fatal(rows.Err())
	}
	return out
}

// spawnOwn places one creature of the room's own pack and returns the actor.
func (p *play) spawnOwn(key, as string) string {
	p.t.Helper()
	version := dbtest.Scalar[string](p.t, p.tx, `SELECT v.id::text FROM campaign_pack cp JOIN pack_version v ON v.id = cp.pack_version_id
		WHERE cp.campaign_id = $1 AND v.own`, p.room.ID)
	p.send(p.room.GM(), map[string]any{"type": "actor.spawn", "packVersionId": version, "key": key, "count": 1.0, "name": as})
	return dbtest.Scalar[string](p.t, p.tx, `SELECT id::text FROM actor WHERE campaign_id = $1 AND name = $2`, p.room.ID, as)
}

func (p *play) refusal(action map[string]any) *cs.Error {
	p.t.Helper()
	_, err := p.try(p.room.GM(), action)
	var refusal *cs.Error
	if !errors.As(err, &refusal) {
		p.t.Fatalf("%v: want a refusal, got %v", action["type"], err)
	}
	return refusal
}

func TestACreatureWrittenAtTheTable(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		gm := p.room.GM()
		before := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM session_event WHERE campaign_id = $1`, p.room.ID)
		made := p.send(gm, bruteSave("Grík the Óld!", 5, map[string]any{"tags": []any{"big"}, "level": 3.0}, claw(-1), claw(0)))
		slug := "own-" + p.room.ID
		if made.Entry == nil || made.Entry.Pack != slug || made.Entry.Key != "own-grik-the-old" {
			t.Fatalf("the answer names the entry, got %+v", made.Entry)
		}
		own := p.own()
		grik := own["own-grik-the-old"]
		if len(own) != 3 || grik.Cite != nil || grik.Visibility != "gm" || grik.Version != "0.1.0" ||
			!slices.Equal(grik.Arms, []string{"own-grik-the-old.claw", "own-grik-the-old.claw-2"}) || own["own-grik-the-old.claw"].Type != "arm" {
			t.Fatalf("the pack holds the creature and its arms, uncited and for the GM: %+v", own)
		}
		var name, license, rng string
		if err := tx.QueryRow(context.Background(), `SELECT v.name, pack.license, v.ruleset_range FROM pack JOIN pack_version v ON v.pack_id = pack.id
			WHERE pack.slug = $1`, slug).Scan(&name, &license, &rng); err != nil || name != "Room: own creatures" || license != "private" || rng != "^0.1.0" {
			t.Fatalf("the room's pack: %q %q %q %v", name, license, rng, err)
		}
		// A second of the same name; a name with no letters of ours.
		if r := p.send(gm, bruteSave("Grik the old", 5, nil)); r.Entry.Key != "own-grik-the-old-2" || p.own()[r.Entry.Key].Version != "0.1.1" {
			t.Fatalf("got %+v", r.Entry)
		}
		if r := p.send(gm, bruteSave("獣", 5, nil)); r.Entry.Key != "own-creature" {
			t.Fatalf("got %+v", r.Entry)
		}
		// Renaming keeps the key, and the parts it names keep theirs.
		edit := map[string]any{"pack": slug, "key": "own-grik-the-old"}
		p.send(gm, bruteSave("Grak", 6, edit, keyed(claw(-1), "own-grik-the-old.claw")))
		if own = p.own(); own["own-grik-the-old"].Name != "Grak" || !slices.Equal(own["own-grik-the-old"].Arms, []string{"own-grik-the-old.claw"}) || len(own) != 4 {
			t.Fatalf("renamed, the dropped arm pruned: %+v", own)
		}
		// Nothing of it is a step of the log, nor what Undo takes back.
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM session_event WHERE campaign_id = $1`, p.room.ID); n != before {
			t.Fatalf("creature.save logged %d events", n-before)
		}
		p.refused(gm, undo, "nothingToUndo")

		// The rules read: own to the GM, nothing to a player or the TV.
		read := func(c cs.Ctx) *pack.Rules {
			return dbtest.Must[*pack.Rules](t)(pack.ReadRules(context.Background(), tx, c, pack.RulesQuery{Limit: 200}))
		}
		if got := read(gm); len(got.Packs) != 2 || !got.Packs[0].Own || got.Packs[1].Own {
			t.Fatalf("the GM's packs: %+v", got.Packs)
		}
		player := p.room.Seat(t, tx, dbtest.User(t, tx, "Bea"))
		screen := cs.Ctx{CampaignID: p.room.ID, CampaignOwnerID: &p.room.Owner, Seat: cs.Seat{Kind: cs.SeatToken, Role: "screen"}}
		for _, c := range []cs.Ctx{player, screen} {
			served := string(dbtest.Must[[]byte](t)(json.Marshal([]any{read(c), p.seatView(c)})))
			if strings.Contains(served, "own-") || strings.Contains(served, "Grak") {
				t.Fatalf("a %s seat is told of the pack: %s", c.Seat.Role, served)
			}
		}
	})
}

// A creature on the table keeps its numbers: its arms are read from the pack by key, so a changed arm gets a new one.
func TestAStandingCreatureKeepsTheWeaponItWasSpawnedWith(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		gm := p.room.GM()
		key := p.send(gm, bruteSave("Ogre", 5, nil, claw(-1))).Entry.Key
		arm := key + ".claw"
		edit := map[string]any{"pack": "own-" + p.room.ID, "key": key}
		// No creature of it stands: the arm changes where it is.
		p.send(gm, bruteSave("Ogre", 5, edit, keyed(claw(0), arm)))
		p.send(gm, bruteSave("Ogre", 5, edit, keyed(claw(-1), arm)))
		if own := p.own(); len(own) != 2 {
			t.Fatalf("an arm nobody holds is changed in place: %+v", own)
		}

		hal := p.hero("Hal", 0, 0) // toughness 3
		old := p.spawnOwn(key, "Old ogre")
		// Saved as it was, the arm keeps its key.
		p.send(gm, bruteSave("Ogre", 6, edit, keyed(claw(-1), arm)))
		if own := p.own(); len(own) != 2 {
			t.Fatalf("an arm left as it was is the same entry: %+v", own)
		}
		p.send(gm, bruteSave("Ogre", 6, edit, keyed(claw(-3), arm)))
		own := p.own()
		if !slices.Equal(own[key].Arms, []string{arm + "-2"}) || len(own) != 3 {
			t.Fatalf("the changed arm has a key of its own and the old one stays: %+v", own)
		}
		young := p.spawnOwn(key, "Young ogre")
		p.fight([]string{hal}, []string{old, young})
		p.send(gm, strikeOf(old, hal, arm, 6, map[string]any{}))
		if w := p.res(hal, "wounds"); w != 4 {
			t.Fatalf("the standing ogre strikes with the numbers it came with: want 4 wounds, got %d", w)
		}
		p.send(gm, undo)
		p.send(gm, strikeOf(young, hal, arm+"-2", 6, map[string]any{}))
		if w := p.res(hal, "wounds"); w != 6 {
			t.Fatalf("a new one strikes with the new numbers: want 6 wounds, got %d", w)
		}

		// Deleted, the creature goes and the arms in hand stay, until those who hold them are gone.
		p.send(gm, map[string]any{"type": "creature.delete", "pack": edit["pack"], "key": key})
		if own = p.own(); len(own) != 2 || own[arm].Type != "arm" || own[arm+"-2"].Type != "arm" {
			t.Fatalf("after the delete: %+v", own)
		}
		p.send(gm, map[string]any{"type": "encounter.end"})
		p.send(gm, map[string]any{"type": "actor.delete", "id": old})
		next := p.send(gm, bruteSave("Ogre", 5, nil, claw(0))).Entry.Key
		if own = p.own(); len(own) != 3 || own[arm].Name != "" || !slices.Equal(own[next].Arms, []string{arm + "-3"}) && !slices.Equal(own[next].Arms, []string{arm + "-2"}) {
			t.Fatalf("what nobody holds is pruned at the next save: %+v", own)
		}
	})
}

func TestACopyKeepsThePageAndGetsItsOwnWeapons(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		gm := p.room.GM()
		dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, cite, content_hash, body)
			SELECT pack_version_id, 'ogre', 'brute', 'Ogre', '{}', 'gm', 'Fixture p.21', 'h', '{"hide": 5, "arms": ["claw"]}' FROM campaign_pack
			WHERE campaign_id = $1`, p.room.ID)
		from := map[string]any{"pack": "p-arms", "key": "ogre"}
		key := p.send(gm, bruteSave("Big ogre", 9, map[string]any{"copyOf": from}, keyed(claw(-1), "claw"))).Entry.Key
		own := p.own()
		arm := own[key+".claw"]
		if key != "own-big-ogre" || len(own) != 2 || *own[key].Cite != "Fixture p.21" || *arm.Cite != "Fixture p.21" || arm.Visibility != "gm" {
			t.Fatalf("the copy and its own claw carry the ogre's page: %+v", own)
		}
		// An edit keeps the page, and an arm added later takes it.
		edit := map[string]any{"pack": "own-" + p.room.ID, "key": key}
		p.send(gm, bruteSave("Bigger ogre", 9, edit, keyed(claw(-1), key+".claw"), map[string]any{"name": "Tusk", "body": map[string]any{}}))
		if own = p.own(); *own[key].Cite != "Fixture p.21" || *own[key+".tusk"].Cite != "Fixture p.21" {
			t.Fatalf("after an edit: %+v", own)
		}
		// Another pack's creature is copied, never edited; one this seat cannot find is not copied; a swarm is no brute.
		p.refused(gm, bruteSave("Ogre", 5, from), "notOwnCreature")
		p.refused(gm, map[string]any{"type": "creature.delete", "pack": "p-arms", "key": "ogre"}, "notOwnCreature")
		for _, missing := range []map[string]any{{"pack": "p-arms", "key": "nobody"}, {"pack": "p-arms", "key": "claw"}, {"pack": "p-other", "key": "ogre"}} {
			p.refused(gm, bruteSave("Ogre", 5, map[string]any{"copyOf": missing}), "entryNotInPack")
		}
		p.refused(gm, bruteSave("X", 5, map[string]any{"pack": edit["pack"], "key": "own-nobody"}), "entryNotInPack")
		p.refused(gm, bruteSave("X", 5, map[string]any{"pack": edit["pack"], "key": key + ".claw"}), "entryNotInPack")
		p.refused(gm, map[string]any{"type": "creature.delete", "pack": edit["pack"], "key": key + ".claw"}, "notPlaceable")
	})
}

func TestWhoMaySaveACreatureAndWhatIsRefused(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		gm := p.room.GM()
		key := p.send(gm, bruteSave("Ogre", 5, nil, claw(-1))).Entry.Key
		edit := map[string]any{"pack": "own-" + p.room.ID, "key": key}
		before := p.own()

		second := p.room.Seat(t, tx, dbtest.User(t, tx, "Second"))
		dbtest.Exec(t, tx, `UPDATE membership SET role = 'gm' WHERE campaign_id = $1 AND user_id = $2`, p.room.ID, *second.UserID)
		second.Seat.Role, second.Creator = "gm", true
		player := p.room.Seat(t, tx, dbtest.User(t, tx, "Bea"))
		asPlayer := gm
		asPlayer.Seat.Role = "player"
		plain := gm
		plain.Creator = false
		for code, seats := range map[string][]cs.Ctx{"noPermission": {second, player}, "privatePackGmOnly": {asPlayer}, "importCreatorsOnly": {plain}} {
			for _, c := range seats {
				for _, a := range []map[string]any{bruteSave("New", 5, nil), bruteSave("Ogre", 5, edit), {"type": "creature.delete", "pack": edit["pack"], "key": key}} {
					_, err := p.try(c, a)
					var refusal *cs.Error
					if !errors.As(err, &refusal) || refusal.Code != code {
						t.Fatalf("%s as %s: want %s, got %v", a["type"], c.Seat.Role, code, err)
					}
				}
			}
		}
		for _, entity := range []string{"arm", "nothing"} {
			if r := p.refusal(bruteSave("Ogre", 5, map[string]any{"entity": entity})); r.Code != "notPlaceable" {
				t.Fatalf("%s: %v", entity, r)
			}
		}

		// The validator's first problem, by the field's label, and the part's name when it is on a part.
		refused := func(a map[string]any, field, detail string) {
			t.Helper()
			r := p.refusal(a)
			if r.Code != "creatureRefused" || r.Params["field"] != field || r.Params["detail"] != detail {
				t.Fatalf("want %q %q, got %v %v", field, detail, r.Code, r.Params)
			}
		}
		refused(bruteSave("Ogre", 0, edit), "Hide", "below the minimum of 1")
		refused(bruteSave("Ogre", 5, edit, map[string]any{"name": "Tusk", "body": map[string]any{"damage": "lots"}}), "Tusk: Damage", "expected a whole number")
		refused(bruteSave("Ogre", 5, map[string]any{"body": map[string]any{"wings": 2.0}}), "wings", `brute has no field "wings"`)
		refused(bruteSave("Ogre", 5, map[string]any{"body": map[string]any{"arms": []any{"claw"}}}), "Arms", "body.arms: this list is written from parts")
		refused(bruteSave("Ogre", 5, map[string]any{"parts": map[string]any{"hide": []any{}}}), "Hide", "parts.hide: this field holds no parts")
		if after := p.own(); !reflect.DeepEqual(before, after) {
			t.Fatalf("a refused save changed the pack: %+v", after)
		}
		// A field sent as null is not set.
		p.send(gm, bruteSave("Ogre", 5, map[string]any{"pack": edit["pack"], "key": key, "body": map[string]any{"hide": 4.0, "gone": nil}}))

		for i := len(p.own()); i < 100; i++ {
			p.send(gm, bruteSave("Rat", 1, nil))
		}
		if r := p.refusal(bruteSave("Rat", 1, nil)); r.Code != "ownCreaturesFull" || r.Params["max"] != "100" {
			t.Fatalf("got %v", r)
		}
		p.send(gm, bruteSave("Ogre", 5, edit)) // an edit of one of the hundred is fine
	})
}

func TestACreatureInUseIsNotDeleted(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		gm := p.room.GM()
		key := p.send(gm, bruteSave("Ogre", 5, nil, claw(-1))).Entry.Key
		slug := "own-" + p.room.ID
		gone := map[string]any{"type": "creature.delete", "pack": slug, "key": key}
		scene := dbtest.Scalar[string](t, tx, `INSERT INTO codex_entry (campaign_id, kind, title, status, prep) VALUES ($1, 'scene', 'The gate', 'planned',
			jsonb_build_object('roster', jsonb_build_array(jsonb_build_object('id', 'l1', 'pack', $2::text, 'key', $3::text, 'count', 2)))) RETURNING id::text`,
			p.room.ID, slug, key)
		dbtest.Exec(t, tx, `INSERT INTO codex_entry (campaign_id, kind, title, fields, source) VALUES ($1, 'npc', 'Brak',
			jsonb_build_object('block', $2::text), jsonb_build_object('entity', 'brute', 'key', $2::text))`, p.room.ID, key)
		if r := p.refusal(gone); r.Code != "creatureInUse" || r.Params["name"] != "Ogre" || r.Params["where"] != "Brak, The gate" {
			t.Fatalf("got %v %v", r.Code, r.Params)
		}
		dbtest.Exec(t, tx, `UPDATE codex_entry SET prep = NULL WHERE id = $1`, scene)
		if r := p.refusal(gone); r.Params["where"] != "Brak" {
			t.Fatalf("got %v", r.Params)
		}
		// Another served pack with that type and key answers the ref field, so this one may go; `source` never blocks.
		dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, cite, content_hash, body)
			SELECT cp.pack_version_id, $2, 'brute', 'Ogre', '{}', 'gm', 'Fixture p.21', 'h', '{}' FROM campaign_pack cp
			JOIN pack_version v ON v.id = cp.pack_version_id WHERE cp.campaign_id = $1 AND NOT v.own`, p.room.ID, key)
		p.send(gm, gone)
		if own := p.own(); len(own) != 0 {
			t.Fatalf("the creature and its arm are gone: %+v", own)
		}
		p.refused(gm, gone, "entryNotInPack")
		// The emptied pack takes the next one.
		if r := p.send(gm, bruteSave("Troll", 5, nil)); r.Entry.Pack != slug {
			t.Fatalf("got %+v", r.Entry)
		}
	})
}

// Taken off the room, the pack is found again by its slug; a room whose ruleset is another user's takes no new creature.
func TestTheRoomsOwnPackComesBack(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		gm := p.room.GM()
		p.send(gm, bruteSave("Ogre", 5, nil, claw(-1)))
		version := dbtest.Scalar[string](t, tx, `SELECT v.id::text FROM campaign_pack cp JOIN pack_version v ON v.id = cp.pack_version_id
			WHERE cp.campaign_id = $1 AND v.own`, p.room.ID)
		p.send(gm, map[string]any{"type": "campaign.detachPack", "packVersionId": version})
		p.refused(gm, bruteSave("Ogre", 5, map[string]any{"pack": "own-" + p.room.ID, "key": "own-ogre"}), "notOwnCreature")
		if r := p.send(gm, bruteSave("Ogre", 5, nil)); r.Entry.Key != "own-ogre-2" || len(p.own()) != 3 || p.own()["own-ogre"].Version != "0.1.1" {
			t.Fatalf("got %+v, %+v", r.Entry, p.own())
		}
		dbtest.Exec(t, tx, `UPDATE ruleset SET owner_user_id = $1 WHERE id = (SELECT v.ruleset_id FROM campaign
			JOIN ruleset_version v ON v.id = campaign.ruleset_version_id WHERE campaign.id = $2)`, dbtest.User(t, tx, "Maker"), p.room.ID)
		p.refused(gm, bruteSave("Ogre", 5, nil), "rulesetNotFound")
	})
}

func TestACreatureNeedsARuleset(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := &play{t, tx, dbtest.NewRoom(t, tx)}
		p.refused(p.room.GM(), bruteSave("Ogre", 5, nil), "noRuleset")
	})
}

// Without a GM no seat reads a `gm` entry and everyone runs the creatures, so one written there is the party's.
func TestWithoutAGMAnOwnCreatureIsThePartys(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		dbtest.Exec(t, tx, `UPDATE campaign SET table_mode = 'gmless' WHERE id = $1`, p.room.ID)
		owner := p.room.GM()
		owner.TableMode, owner.Seat.Role = cs.TableModeGMLess, "player"
		made := p.send(owner, bruteSave("Ogre", 5, nil, claw(1))).Entry
		for key, e := range p.own() {
			if e.Visibility != "party" {
				t.Fatalf("%s is %s", key, e.Visibility)
			}
		}
		version := dbtest.Scalar[string](t, tx, `SELECT v.id::text FROM campaign_pack cp JOIN pack_version v ON v.id = cp.pack_version_id
			WHERE cp.campaign_id = $1 AND v.own`, p.room.ID)
		p.send(owner, map[string]any{"type": "actor.spawn", "packVersionId": version, "key": made.Key, "count": 1.0})
		got := dbtest.Must[*pack.Rules](t)(pack.ReadRules(context.Background(), tx, owner, pack.RulesQuery{Limit: 200}))
		if len(got.Entries) != 2 {
			t.Fatalf("the owner reads %+v", got)
		}
	})
}

// A weapon of the pack that no creature names goes when a creature left it behind, and stays when the GM imported it so.
// One weapon sent in two places is two weapons.
func TestALooseWeaponTheGMImportedStays(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		made := p.send(p.room.GM(), bruteSave("Ogre", 5, nil, claw(1))).Entry
		dbtest.Exec(t, tx, `INSERT INTO pack_entry (pack_version_id, key, type, name, tags, visibility, content_hash, body)
			SELECT pack_version_id, v.key, type, name, tags, visibility, content_hash, body FROM pack_entry, (VALUES ('spare-claw'), ('own-gone.claw')) AS v(key)
			WHERE pack_entry.key = $1`, made.Key+".claw")
		again := map[string]any{"pack": made.Pack, "key": made.Key}
		p.send(p.room.GM(), bruteSave("Ogre", 6, again, keyed(claw(1), made.Key+".claw"), keyed(claw(2), made.Key+".claw")))
		own := p.own()
		if _, ok := own["spare-claw"]; !ok || len(own) != 4 || len(own[made.Key].Arms) != 2 || own[made.Key].Arms[0] == own[made.Key].Arms[1] {
			t.Fatalf("the pack holds %+v", own)
		}
	})
}

// A creature the GM only named, whose every track starts at 0, writes no starting value: it is placed all the same.
func TestACreatureOfANameAloneIsPlaced(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newCreaturePlay(t, tx)
		made := p.send(p.room.GM(), bruteSave("Shade", 0, map[string]any{"body": map[string]any{}})).Entry
		id := p.spawnOwn(made.Key, "Shade")
		if n := dbtest.Scalar[int](t, tx, `SELECT count(*)::int FROM session_event WHERE payload::text LIKE '%' || $1 || '%' AND type = 'delta'`, id); n != 0 {
			t.Fatalf("it wrote %d starting values, so this tests nothing", n)
		}
	})
}
