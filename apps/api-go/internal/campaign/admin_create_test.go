package campaign

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
)

// These need a Postgres 18 (TEST_DATABASE_URL) and skip without one. The route commits in its own transaction, so each
// test removes what it made.

const testAdminKey = "a-test-admin-key-of-32-characters"

// adminCreate asks for a room with the admin key, through db.
func adminCreate(t *testing.T, db *pgxpool.Pool, name string) (any, error) {
	t.Helper()
	t.Setenv("ADMIN_KEY", testAdminKey)
	r := httptest.NewRequest(http.MethodPost, "/api/campaigns", strings.NewReader(`{"name":"`+name+`"}`))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-Admin-Key", testAdminKey)
	return (&Service{DB: db}).Create(httptest.NewRecorder(), r)
}

// roomName is a name no other row has, and removes the rooms and log lines that carry it.
func roomName(t *testing.T, db *pgxpool.Pool) string {
	t.Helper()
	name := "admin-room-" + core.NewUUID()
	t.Cleanup(func() {
		for _, sql := range []string{`DELETE FROM admin_event WHERE detail = $1`, `DELETE FROM campaign WHERE name = $1`} {
			if _, err := db.Exec(context.Background(), sql, name); err != nil {
				t.Error(err)
			}
		}
	})
	return name
}

func TestAdminKeyRoomIsLogged(t *testing.T) {
	db := dbtest.Open(t)
	name := roomName(t, db)
	out, err := adminCreate(t, db, name)
	if err != nil {
		t.Fatal(err)
	}
	id := out.(core.Created).Body.(map[string]string)["campaignId"]
	var lines int
	err = db.QueryRow(context.Background(), `SELECT count(*) FROM admin_event
		WHERE actor_user_id = 'admin-key' AND action = 'campaign.create' AND campaign_id = $1 AND detail = $2`, id, name).Scan(&lines)
	if err != nil {
		t.Fatal(err)
	}
	if lines != 1 {
		t.Fatalf("want one log line for room %s, got %d", id, lines)
	}
}

func TestAdminKeyRoomNeedsItsLogLine(t *testing.T) {
	db := dbtest.Open(t)
	name := roomName(t, db)
	// A pool of its own, whose admin_event is a table that refuses every row: the shared one stays as it is.
	ctx := context.Background()
	schema := pgx.Identifier{"broken_log_" + strings.ReplaceAll(core.NewUUID(), "-", "")}.Sanitize()
	for _, sql := range []string{`CREATE SCHEMA ` + schema,
		`CREATE TABLE ` + schema + `.admin_event (LIKE public.admin_event INCLUDING ALL, CONSTRAINT refuses CHECK (false))`} {
		if _, err := db.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() {
		if _, err := db.Exec(ctx, `DROP SCHEMA `+schema+` CASCADE`); err != nil {
			t.Error(err)
		}
	})
	config := db.Config()
	config.ConnConfig.RuntimeParams["search_path"] = schema + ", public"
	broken, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(broken.Close)

	if _, err := adminCreate(t, broken, name); err == nil || !strings.Contains(err.Error(), "refuses") {
		t.Fatalf("want the log's refusal, got %v", err)
	}
	var rooms int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM campaign WHERE name = $1`, name).Scan(&rooms); err != nil {
		t.Fatal(err)
	}
	if rooms != 0 {
		t.Fatalf("want no room without its log line, got %d", rooms)
	}
}
