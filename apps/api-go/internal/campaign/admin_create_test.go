package campaign

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/auth"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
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

// A room made with the key names its owner: with sign-in on, one with an account (house decision #33).
func TestAdminKeyRoomOwnerNeedsAnAccountWithSignIn(t *testing.T) {
	db := dbtest.Open(t)
	ctx := context.Background()
	t.Setenv("ADMIN_KEY", testAdminKey)
	account, anonymous := "account-"+core.NewUUID(), "anonymous-"+core.NewUUID()
	t.Cleanup(func() { _, _ = db.Exec(ctx, `DELETE FROM app_user WHERE id = ANY($1)`, []string{account, anonymous}) })
	for _, id := range []string{account, anonymous} {
		if _, err := db.Exec(ctx, `INSERT INTO app_user (id, name) VALUES ($1, 'Ana')`, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec(ctx, `INSERT INTO identity_link (iss, sub, user_id) VALUES ('https://id.test', $1, $1)`, account); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, owner string
		signIn      bool
		want        string
	}{
		{"sign-in on, an account", account, true, ""},
		{"sign-in on, no account", anonymous, true, "ownerNeedsAccount"},
		{"sign-in on, a user never seen", "never-" + core.NewUUID(), true, "ownerNeedsAccount"},
		{"sign-in off, no account", anonymous, false, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			name := roomName(t, db)
			r := httptest.NewRequest(http.MethodPost, "/api/campaigns", strings.NewReader(`{"name":"`+name+`","ownerUserId":"`+c.owner+`"}`))
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("X-Admin-Key", testAdminKey)
			_, err := (&Service{DB: db, Auth: &auth.Service{DB: db, SignIn: c.signIn}}).Create(httptest.NewRecorder(), r)
			var refusal *cs.Error
			if got := errors.As(err, &refusal); got != (c.want != "") || (got && refusal.Code != c.want) || (!got && err != nil) {
				t.Fatalf("want refusal %q, got %v", c.want, err)
			}
			var rooms int
			if err := db.QueryRow(ctx, `SELECT count(*) FROM campaign WHERE name = $1`, name).Scan(&rooms); err != nil {
				t.Fatal(err)
			}
			if (rooms == 1) != (c.want == "") {
				t.Fatalf("%d rooms made", rooms)
			}
		})
	}
}
