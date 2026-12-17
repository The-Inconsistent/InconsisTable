package pack

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset"
)

// These tests need a Postgres 18 (TEST_DATABASE_URL), migrated by dbtest.Open; without one they are skipped, so
// `bun run test:go` stays free of a database. They use their own random users and remove what they wrote.
func testDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	return dbtest.Open(t)
}

func fixture(t *testing.T, name string) map[string]any {
	t.Helper()
	raw, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	return doc
}

var counter int

// newOwner is a user id nobody else has, and removes what the test made for it.
func newOwner(t *testing.T, db *pgxpool.Pool) string {
	t.Helper()
	counter++
	id := fmt.Sprintf("test-pack-%d-%d", os.Getpid(), counter)
	ctx := context.Background()
	if _, err := db.Exec(ctx, `INSERT INTO app_user (id, name) VALUES ($1, $1)`, id); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for _, sql := range []string{
			`DELETE FROM campaign WHERE owner_user_id = $1`,
			`DELETE FROM pack WHERE owner_user_id = $1`,
			`DELETE FROM ruleset WHERE owner_user_id = $1`, // its versions go with it
			`DELETE FROM app_user WHERE id = $1`,
		} {
			_, _ = db.Exec(ctx, sql, id)
		}
	})
	return id
}

func TestImportRefusesThePackOverTheQuota(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	owner := newOwner(t, db)
	if _, err := ruleset.Import(ctx, db, owner, fixture(t, "sample-d20.json")); err != nil {
		t.Fatal(err)
	}
	for i := range MaxPacksPerUser {
		p := fixture(t, "sample-pack.json")
		p["id"] = fmt.Sprintf("pack-%d", i)
		if _, err := Import(ctx, db, owner, p); err != nil {
			t.Fatalf("pack %d: %v", i, err)
		}
	}
	p := fixture(t, "sample-pack.json")
	p["id"] = "one-too-many"
	_, err := Import(ctx, db, owner, p)
	var refused *ruleset.Refused
	if !errors.As(err, &refused) || refused.Problems[0].Path != "(quota)" || refused.Problems[0].Message != "at most 50 packs" {
		t.Fatalf("the 51st pack must be refused by the quota, got %v", err)
	}
	// A new version of a pack already there is not a new pack.
	again := fixture(t, "sample-pack.json")
	again["id"] = "pack-0"
	again["version"] = "0.2.0"
	if out, err := Import(ctx, db, owner, again); err != nil || out.Unchanged {
		t.Fatalf("a new version of an owned pack must import, got %v, %v", out, err)
	}
}

func TestAPrivatePackIsNotServedToAnotherOwnersRoom(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	owner, rival := newOwner(t, db), newOwner(t, db)
	rs, err := ruleset.Import(ctx, db, owner, fixture(t, "sample-d20.json"))
	if err != nil {
		t.Fatal(err)
	}
	imported, err := Import(ctx, db, owner, fixture(t, "sample-pack.json"))
	if err != nil {
		t.Fatal(err)
	}
	room := func(by string) string {
		var id string
		if err := db.QueryRow(ctx, `INSERT INTO campaign (name, owner_user_id, ruleset_version_id) VALUES ('room', $1, $2) RETURNING id::text`,
			by, rs.VersionID).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, `INSERT INTO membership (campaign_id, user_id, role) VALUES ($1, $2, 'gm')`, id, by); err != nil {
			t.Fatal(err)
		}
		// Attached straight into the table: the attach action's own checks are not what is under test.
		if _, err := db.Exec(ctx, `INSERT INTO campaign_pack (campaign_id, pack_version_id) VALUES ($1, $2)`, id, imported.VersionID); err != nil {
			t.Fatal(err)
		}
		return id
	}
	read := func(campaignID, userID, role string) *Rules {
		c := coreschema.Ctx{CampaignID: campaignID, UserID: &userID, Seat: coreschema.Seat{Kind: coreschema.SeatMember, Role: role}}
		out, err := ReadRules(ctx, db, c, RulesQuery{Limit: defaultRulesPage})
		if err != nil {
			t.Fatal(err)
		}
		return out
	}

	mine := room(owner)
	if got := read(mine, owner, "gm"); len(got.Packs) != 1 || got.Total != 4 {
		t.Fatalf("the owner's GM reads the whole pack, got %d packs and %d entries", len(got.Packs), got.Total)
	}
	if got := read(mine, "someone", "player"); got.Total != 3 {
		t.Fatalf("a player never reads a gm entry, got %d entries", got.Total)
	}

	// The rival is the GM of a room that holds the owner's private pack, but the owner is no GM there.
	theirs := room(rival)
	if got := read(theirs, rival, "gm"); len(got.Packs) != 0 || len(got.Entries) != 0 || got.Total != 0 {
		t.Fatalf("a private pack must stay out of another owner's room, got %d packs and %d entries", len(got.Packs), got.Total)
	}
	loaded, err := LoadServedEntries(ctx, db, theirs, ServedOptions{})
	if err != nil || len(loaded) != 0 {
		t.Fatalf("the lookup must not serve it either, got %d entries, %v", len(loaded), err)
	}
	if loaded, err = LoadServedEntries(ctx, db, mine, ServedOptions{Types: []string{"creature"}}); err != nil || len(loaded) != 1 {
		t.Fatalf("the owner's room serves its creature, got %d entries, %v", len(loaded), err)
	}
}

// Entries come in the pack file's order, the book's (house decision #201): recorded at import, not part of the hash.
func TestServedEntriesComeInTheFilesOrder(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	owner := newOwner(t, db)
	rs, err := ruleset.Import(ctx, db, owner, fixture(t, "sample-d20.json"))
	if err != nil {
		t.Fatal(err)
	}
	doc := fixture(t, "sample-pack.json")
	entries := doc["entries"].([]any)
	late := map[string]any{}
	for k, v := range entries[0].(map[string]any) {
		late[k] = v
	}
	late["key"], late["name"] = "zz-reed", "Zed Reed"
	doc["entries"] = append([]any{late}, entries...)
	imported, err := Import(ctx, db, owner, doc)
	if err != nil {
		t.Fatal(err)
	}
	var room string
	if err := db.QueryRow(ctx, `INSERT INTO campaign (name, owner_user_id, ruleset_version_id) VALUES ('room', $1, $2) RETURNING id::text`,
		owner, rs.VersionID).Scan(&room); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `INSERT INTO membership (campaign_id, user_id, role) VALUES ($1, $2, 'gm')`, room, owner); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `INSERT INTO campaign_pack (campaign_id, pack_version_id) VALUES ($1, $2)`, room, imported.VersionID); err != nil {
		t.Fatal(err)
	}
	served, err := LoadServedEntries(ctx, db, room, ServedOptions{Types: []string{"lineage"}})
	if err != nil || len(served) != 2 || served[0].Key != "zz-reed" || served[1].Key != "reedfolk" {
		t.Fatalf("want zz-reed then reedfolk, got %+v, %v", served, err)
	}
	c := coreschema.Ctx{CampaignID: room, UserID: &owner, Seat: coreschema.Seat{Kind: coreschema.SeatMember, Role: "gm"}}
	read, err := ReadRules(ctx, db, c, RulesQuery{Type: "lineage", Limit: defaultRulesPage})
	if err != nil || len(read.Entries) != 2 || read.Entries[0].Key != "zz-reed" {
		t.Fatalf("the rules read lists them in the file's order too, got %+v, %v", read, err)
	}

	// The same entries in another order: the same version, which takes the new file's order, and exports in it.
	doc["entries"] = append(entries[:1:1], append(entries[1:], late)...)
	again, err := Import(ctx, db, owner, doc)
	if err != nil || !again.Unchanged || again.VersionID != imported.VersionID {
		t.Fatalf("want the same version, unchanged, got %+v, %v", again, err)
	}
	served, err = LoadServedEntries(ctx, db, room, ServedOptions{Types: []string{"lineage"}})
	if err != nil || len(served) != 2 || served[0].Key != "reedfolk" || served[1].Key != "zz-reed" {
		t.Fatalf("want reedfolk then zz-reed after the re-import, got %+v, %v", served, err)
	}
	exported, err := Export(ctx, db, owner, imported.PackID)
	if err != nil || exported == nil || len(exported.Entries) != len(entries)+1 || exported.Entries[len(entries)].Key != "zz-reed" {
		t.Fatalf("the export follows the file's order, got %+v, %v", exported, err)
	}
}

func TestAPacksNameRoundTripsAndAPackWithoutOneListsNull(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	owner := newOwner(t, db)
	if _, err := ruleset.Import(ctx, db, owner, fixture(t, "sample-d20.json")); err != nil {
		t.Fatal(err)
	}
	listed := func() Listed {
		lib, err := ListMine(ctx, db, owner)
		if err != nil || len(lib.Packs) != 1 {
			t.Fatalf("want one pack, got %+v, %v", lib, err)
		}
		return lib.Packs[0]
	}

	bare := fixture(t, "sample-pack.json")
	first, err := Import(ctx, db, owner, bare)
	if err != nil {
		t.Fatal(err)
	}
	if l := listed(); l.Name != nil || l.Versions[0].Name != nil {
		t.Fatalf("a pack without a name lists null, got %v and %v", l.Name, l.Versions[0].Name)
	}
	out, err := Export(ctx, db, owner, first.PackID)
	if err != nil || out.Name != nil {
		t.Fatalf("a pack without a name exports without one, got %+v, %v", out, err)
	}

	// The same file with a name is a new version: the name is in the hash.
	named := fixture(t, "sample-pack.json")
	named["name"] = "  Tidewater Bestiary "
	second, err := Import(ctx, db, owner, named)
	if err != nil || second.Unchanged || second.VersionID == first.VersionID {
		t.Fatalf("want a new version, got %+v, %v", second, err)
	}
	l := listed()
	if l.Name == nil || *l.Name != "Tidewater Bestiary" || l.Versions[0].Name == nil {
		t.Fatalf("want the newest version's trimmed name, got %+v", l)
	}
	exported, err := Export(ctx, db, owner, second.PackID)
	if err != nil || exported.Name == nil || *exported.Name != "Tidewater Bestiary" {
		t.Fatalf("want the name exported, got %+v, %v", exported, err)
	}

	// Export, then import: the same version, so the same document.
	raw, err := json.Marshal(exported)
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	again, err := Import(ctx, db, owner, doc)
	if err != nil || !again.Unchanged || again.VersionID != second.VersionID {
		t.Fatalf("want the same version back, got %+v, %v", again, err)
	}
}

// `own` belongs to the version as the name does (house decision #241): in the hash only when present, exported, kept by
// export then import, and told by the rules read only to a seat that may read something of the pack.
func TestAnOwnPackRoundTripsAndNeedsNoCite(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	owner := newOwner(t, db)
	rs, err := ruleset.Import(ctx, db, owner, fixture(t, "sample-d20.json"))
	if err != nil {
		t.Fatal(err)
	}
	doc := func(own bool) map[string]any {
		p := fixture(t, "sample-pack.json")
		p["entries"] = p["entries"].([]any)[:1]
		e := p["entries"].([]any)[0].(map[string]any)
		e["visibility"] = "gm"
		if own {
			p["own"] = true
			delete(e, "cite")
		}
		return p
	}
	plain, err := Import(ctx, db, owner, doc(false))
	if err != nil {
		t.Fatal(err)
	}
	out, err := Export(ctx, db, owner, plain.PackID)
	if err != nil || out.Own {
		t.Fatalf("a pack that is not own exports without it, got %+v, %v", out, err)
	}
	bare := doc(false)
	delete(bare["entries"].([]any)[0].(map[string]any), "cite")
	if _, err := Import(ctx, db, owner, bare); err == nil {
		t.Fatal("an entry without a cite came in with a pack that is not own")
	}
	own, err := Import(ctx, db, owner, doc(true))
	if err != nil || own.Unchanged {
		t.Fatalf("want a new version, got %+v, %v", own, err)
	}
	if out, err = Export(ctx, db, owner, own.PackID); err != nil || !out.Own {
		t.Fatalf("want own exported, got %+v, %v", out, err)
	}
	raw, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	var back map[string]any
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatal(err)
	}
	if again, err := Import(ctx, db, owner, back); err != nil || !again.Unchanged || again.VersionID != own.VersionID {
		t.Fatalf("want the same version back, got %+v, %v", again, err)
	}

	var room string
	if err := db.QueryRow(ctx, `INSERT INTO campaign (name, owner_user_id, ruleset_version_id) VALUES ('room', $1, $2) RETURNING id::text`,
		owner, rs.VersionID).Scan(&room); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `INSERT INTO membership (campaign_id, user_id, role) VALUES ($1, $2, 'gm')`, room, owner); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `INSERT INTO campaign_pack (campaign_id, pack_version_id) VALUES ($1, $2)`, room, own.VersionID); err != nil {
		t.Fatal(err)
	}
	read := func(role string) *Rules {
		c := coreschema.Ctx{CampaignID: room, UserID: &owner, Seat: coreschema.Seat{Kind: coreschema.SeatMember, Role: role}}
		out, err := ReadRules(ctx, db, c, RulesQuery{Limit: defaultRulesPage})
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	if got := read("gm"); len(got.Packs) != 1 || !got.Packs[0].Own || got.Total != 1 {
		t.Fatalf("the GM reads the pack as own, got %+v", got.Packs)
	}
	if got := read("player"); len(got.Packs) != 0 || got.Total != 0 {
		t.Fatalf("a player reads nothing of it, got %+v", got.Packs)
	}
}
