package core

import (
	"context"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/migrations"
)

// A scratch database on the server TEST_DATABASE_URL names, dropped after the test.
func scratchDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	server, err := Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(server.Close)
	name := "it_migrate_" + strings.ReplaceAll(NewUUID(), "-", "")
	if _, err := server.Exec(ctx, `CREATE DATABASE `+name); err != nil {
		t.Fatal(err)
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.Database = name
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		db.Close()
		_, _ = server.Exec(context.Background(), `DROP DATABASE `+name+` WITH (FORCE)`)
	})
	return db
}

// A database Drizzle migrated (all, some or none of its files) boots without running a recorded file again: running one
// again would fail on a table that already exists.
func TestADatabaseDrizzleMigratedRunsOnlyWhatItsRecordLacks(t *testing.T) {
	ctx := context.Background()
	drizzled := slices.Sorted(maps.Keys(migrations.Drizzle))
	files, err := fs.Glob(migrations.FS, "*.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, applied := range []int{len(drizzled), len(drizzled) - 1, 0} {
		t.Run(fmt.Sprintf("%d by Drizzle", applied), func(t *testing.T) {
			db := scratchDB(t)
			// What Drizzle's migrator leaves: the files run, and its record of them by journal time.
			exec := func(sql string, args ...any) {
				t.Helper()
				if _, err := db.Exec(ctx, sql, args...); err != nil {
					t.Fatalf("%.60s: %v", sql, err)
				}
			}
			// None by Drizzle is a fresh database: no record at all.
			if applied > 0 {
				exec(`CREATE EXTENSION IF NOT EXISTS pg_trgm`)
				exec(`CREATE SCHEMA drizzle`)
				exec(`CREATE TABLE drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`)
			}
			for _, name := range drizzled[:applied] {
				file, err := migrations.FS.ReadFile(name)
				if err != nil {
					t.Fatal(err)
				}
				for _, statement := range strings.Split(string(file), "--> statement-breakpoint") {
					exec(statement)
				}
				exec(`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('x', $1)`, migrations.Drizzle[name])
			}

			for range 2 { // and a second boot finds nothing to run
				if err := RunMigrations(ctx, db); err != nil {
					t.Fatal(err)
				}
			}
			var recorded int
			if err := db.QueryRow(ctx, `SELECT count(*) FROM schema_migration`).Scan(&recorded); err != nil || recorded != len(files) {
				t.Fatalf("want %d files recorded, got %d %v", len(files), recorded, err)
			}
		})
	}
}

// 0063 deletes only the device users with no trace anywhere (#163). Every user here is the unused one plus one thing, so
// each check in the file is the only one keeping its user.
func TestTheUnusedDeviceUsersAreDeletedAndNoOther(t *testing.T) {
	ctx := context.Background()
	db := scratchDB(t)
	if err := RunMigrations(ctx, db); err != nil {
		t.Fatal(err)
	}
	insert := func(sql string, args ...any) (id string) {
		t.Helper()
		if err := db.QueryRow(ctx, sql, args...).Scan(&id); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
		return id
	}
	user := func(name string, device bool) string {
		t.Helper()
		id := insert(`INSERT INTO app_user (id, name) VALUES (uuidv7()::text, $1) RETURNING id`, name)
		if device {
			insert(`INSERT INTO device (token_hash, user_id) VALUES ($1, $1) RETURNING user_id`, id)
		}
		return id
	}

	// Parents nobody here owns: their empty owners must not hide anyone from the delete.
	room := insert(`INSERT INTO campaign (name) VALUES ('Room') RETURNING id::text`)
	actor := insert(`INSERT INTO actor (campaign_id, kind, name) VALUES ($1, 'pc', 'Mara') RETURNING id::text`, room)
	call := insert(`INSERT INTO test_call (campaign_id, test_id, inputs, hide_target, show_outcome)
		VALUES ($1, 'x', '{}', false, false) RETURNING id::text`, room)
	insert(`INSERT INTO test_call_target (call_id, actor_id, modifier, target) VALUES ($1, $2, 0, 0) RETURNING call_id::text`, call, actor)
	ruleset := insert(`INSERT INTO ruleset (owner_user_id, slug, title) VALUES ('other', 'parent', 'Parent') RETURNING id::text`)
	version := insert(`INSERT INTO ruleset_version (ruleset_id, version, hash, manifest) VALUES ($1, '1', 'x', '{}') RETURNING id::text`, ruleset)

	kept := map[string]string{user("Ada", true): "renamed", user("Player", false): "no device"}
	for signal, row := range map[string]struct {
		sql  string
		args []any
	}{
		"identity_link":      {`INSERT INTO identity_link (iss, sub, user_id) VALUES ('iss', 'sub', $1)`, nil},
		"api_session":        {`INSERT INTO api_session (token_hash, user_id, op_sid, roles, expires_at) VALUES ('x', $1, 'x', '{}', now())`, nil},
		"oidc_tx":            {`INSERT INTO oidc_tx (handle_hash, transaction, return_to, device_user_id) VALUES ('x', '{}', '/', $1)`, nil},
		"membership":         {`INSERT INTO membership (user_id, campaign_id, role) VALUES ($1, $2, 'player')`, []any{room}},
		"spend_request":      {`INSERT INTO spend_request (user_id, campaign_id, actor_id, resource_id, amount) VALUES ($1, $2, $3, 'x', 1)`, []any{room, actor}},
		"ownership_transfer": {`INSERT INTO ownership_transfer (to_user_id, campaign_id, expires_at) VALUES ($1, $2, now())`, []any{room}},
		"campaign":           {`INSERT INTO campaign (owner_user_id, name) VALUES ($1, 'Mine')`, nil},
		"actor":              {`INSERT INTO actor (owner_user_id, campaign_id, kind, name) VALUES ($1, $2, 'pc', 'Mine')`, []any{room}},
		"ruleset":            {`INSERT INTO ruleset (owner_user_id, slug, title) VALUES ($1, 'x', 'x')`, nil},
		"pack":               {`INSERT INTO pack (owner_user_id, ruleset_id, slug, license) VALUES ($1, $2, 'x', 'private')`, []any{ruleset}},
		"world":              {`INSERT INTO world (owner_user_id, slug) VALUES ($1, 'x')`, nil},
		"game_module":        {`INSERT INTO game_module (owner_user_id, slug) VALUES ($1, 'x')`, nil},
		"library_character":  {`INSERT INTO library_character (owner_user_id, ruleset_version_id) VALUES ($1, $2)`, []any{version}},
		"builder_draft":      {`INSERT INTO builder_draft (user_id, campaign_id, ruleset_version_id, body) VALUES ($1, $2, $3, '{}')`, []any{room, version}},
		"image":              {`INSERT INTO image (created_by, campaign_id, mime, bytes, size) VALUES ($1, $2, 'image/png', 'x', 1)`, []any{room}},
		"session_event":      {`INSERT INTO session_event (seat_user_id, campaign_id, type, payload) VALUES ($1, $2, 'x', '{}')`, []any{room}},
		"test_call": {`INSERT INTO test_call (created_by_user_id, campaign_id, test_id, inputs, hide_target, show_outcome)
			VALUES ($1, $2, 'x', '{}', false, false)`, []any{room}},
		"test_report": {`INSERT INTO test_report (reported_by_user_id, call_id, actor_id, advantage, total, outcome, reported_by_role)
			VALUES ($1, $2, $3, 'none', 1, 'x', 'player')`, []any{call, actor}},
		"admin_event": {`INSERT INTO admin_event (target_user_id, actor_user_id, action) VALUES ($1, 'admin-key', 'user.unseat')`, nil},
	} {
		id := user("Player", true)
		kept[id] = signal
		if _, err := db.Exec(ctx, row.sql, append([]any{id}, row.args...)...); err != nil {
			t.Fatalf("%s: %v", signal, err)
		}
	}
	unused := user("Player", true)

	file, err := migrations.FS.ReadFile("0063_unused_device_users.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, string(file)); err != nil {
		t.Fatal(err)
	}

	left := func(id string) bool {
		t.Helper()
		return insert(`SELECT (EXISTS (SELECT 1 FROM app_user WHERE id = $1) OR EXISTS (SELECT 1 FROM device WHERE user_id = $1))::text`, id) == "true"
	}
	if left(unused) {
		t.Error("the unused user or its device is still there")
	}
	for id, signal := range kept {
		if !left(id) {
			t.Errorf("deleted a used user: %s", signal)
		}
	}
}
