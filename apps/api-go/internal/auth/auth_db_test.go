package auth

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// creature.save imports for its caller (house decision #241), so a seat carries who may import: with sign-in on, an
// anonymous device never (house decision #33).
func TestASeatSaysWhetherItsUserMayImport(t *testing.T) {
	db := dbtest.Open(t)
	ctx := context.Background()
	cookie := DeviceCookie + "=" + NewSecret()
	user, err := (&Service{DB: db}).EnsureDeviceUser(ctx, cookie)
	if err != nil {
		t.Fatal(err)
	}
	dropUsers(t, db, user.UserID)
	var room string
	if err := db.QueryRow(ctx, `INSERT INTO campaign (name, owner_user_id) VALUES ('Room', $1) RETURNING id::text`, user.UserID).Scan(&room); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = db.Exec(ctx, `DELETE FROM campaign WHERE id = $1`, room) })
	if _, err := db.Exec(ctx, `INSERT INTO membership (campaign_id, user_id, role) VALUES ($1, $2, 'gm')`, room, user.UserID); err != nil {
		t.Fatal(err)
	}
	for _, signIn := range []bool{false, true} {
		seat, err := (&Service{DB: db, SignIn: signIn}).ResolveCtx(ctx, room, cookie)
		if err != nil || seat == nil {
			t.Fatalf("no seat: %v", err)
		}
		if seat.Ctx.Creator == signIn {
			t.Errorf("sign-in %v: creator %v", signIn, seat.Ctx.Creator)
		}
	}
}

// The room's queue, its sockets and the rate limits go by the seat's campaign id, so it is the stored one.
func TestASeatCarriesTheStoredCampaignID(t *testing.T) {
	db := dbtest.Open(t)
	ctx := context.Background()
	key := strings.Repeat("k", 40)
	t.Setenv("ADMIN_KEY", key)
	s := &Service{DB: db}
	cookie := DeviceCookie + "=" + NewSecret()
	user, err := s.EnsureDeviceUser(ctx, cookie)
	if err != nil {
		t.Fatal(err)
	}
	dropUsers(t, db, user.UserID)
	var room string
	if err := db.QueryRow(ctx, `INSERT INTO campaign (name, owner_user_id) VALUES ('Room', $1) RETURNING id::text`, user.UserID).Scan(&room); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = db.Exec(ctx, `DELETE FROM campaign WHERE id = $1`, room) })
	if _, err := db.Exec(ctx, `INSERT INTO membership (campaign_id, user_id, role) VALUES ($1, $2, 'gm')`, room, user.UserID); err != nil {
		t.Fatal(err)
	}
	for name, auth := range map[string]map[string]any{
		"member":    {"campaignId": strings.ToUpper(room)},
		"admin key": {"campaignId": strings.ToUpper(room), "adminKey": key},
	} {
		seat, err := s.ResolveSocketCtx(ctx, auth, cookie)
		if err != nil || seat == nil {
			t.Fatalf("%s: no seat: %v", name, err)
		}
		if seat.Ctx.CampaignID != room || !strings.HasPrefix(seat.SeatKey, room+":") {
			t.Errorf("%s: want %s, got %s with key %s", name, room, seat.Ctx.CampaignID, seat.SeatKey)
		}
	}
}

func TestReseatReadsTheMembershipAsItIsNow(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		ctx := context.Background()
		room := dbtest.NewRoom(t, tx)
		user := dbtest.User(t, tx, "Co")
		seated := room.Seat(t, tx, user)
		seated.Seat.Role, seated.Seat.Scopes = "cogm", []string{"combat"} // as an older handshake had it

		now, err := Reseat(ctx, tx, seated)
		if err != nil || now.Seat.Role != "player" || len(now.Seat.Scopes) != 0 {
			t.Fatalf("want a player without scopes, got %+v %v", now.Seat, err)
		}
		dbtest.Exec(t, tx, `UPDATE membership SET role = 'cogm', scopes = '{session}' WHERE campaign_id = $1 AND user_id = $2`, room.ID, user)
		now, err = Reseat(ctx, tx, seated)
		if err != nil || now.Seat.Role != "cogm" || !slices.Equal(now.Seat.Scopes, []string{"session"}) {
			t.Fatalf("want the scopes of the row, got %+v %v", now.Seat, err)
		}
		dbtest.Exec(t, tx, `DELETE FROM membership WHERE campaign_id = $1 AND user_id = $2`, room.ID, user)
		var refusal *cs.Error
		if _, err = Reseat(ctx, tx, seated); !errors.As(err, &refusal) || refusal.Code != "noSeatHere" {
			t.Fatalf("want noSeatHere, got %v", err)
		}
		if _, err := Reseat(ctx, tx, cs.Ctx{CampaignID: room.ID, Seat: cs.Seat{Kind: cs.SeatAdmin}}); err != nil {
			t.Errorf("admin: %v", err)
		}
	})
}

func TestReseatRefusesARevokedLink(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		ctx := context.Background()
		room := dbtest.NewRoom(t, tx)
		ana, ben := room.Actor(t, tx, "pc", "Ana", ""), room.Actor(t, tx, "pc", "Ben", "")
		for _, id := range []string{ana, ben} {
			if _, err := IssueToken(ctx, tx, room.ID, id); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := issueScreenToken(ctx, tx, room.ID); err != nil {
			t.Fatal(err)
		}
		seats := map[string]cs.Seat{
			"ana":    {Kind: cs.SeatToken, Role: "player", CharacterIDs: []string{ana}},
			"ben":    {Kind: cs.SeatToken, Role: "player", CharacterIDs: []string{ben}},
			"screen": {Kind: cs.SeatToken, Role: "screen", CharacterIDs: []string{}},
		}
		gone := map[string]bool{}
		check := func() {
			t.Helper()
			for who, seat := range seats {
				_, err := Reseat(ctx, tx, cs.Ctx{CampaignID: room.ID, Seat: seat})
				var refusal *cs.Error
				if refused := errors.As(err, &refusal) && refusal.Code == "noSeatHere"; refused != gone[who] || (err != nil && !refused) {
					t.Errorf("%s: gone %v, got %v", who, gone[who], err)
				}
			}
		}
		check()
		if _, err := TokenRevoke(ctx, tx, room.GM(), cs.Action{"type": "token.revoke", "actorId": ana}); err != nil {
			t.Fatal(err)
		}
		gone["ana"] = true
		check()
		if _, err := ScreenRevoke(ctx, tx, room.GM(), cs.Action{"type": "screen.revoke"}); err != nil {
			t.Fatal(err)
		}
		gone["screen"] = true
		check()
	})
}

// The admin console sorts users by last_seen_at, so a request moves it, for a device and an account alike, but at most
// once an hour.
func TestARequestTouchesLastSeenAtMostOnceAnHour(t *testing.T) {
	db := dbtest.Open(t)
	ctx := context.Background()
	s := &Service{DB: db}
	device := DeviceCookie + "=" + NewSecret()
	deviceUser, err := s.EnsureDeviceUser(ctx, device)
	if err != nil {
		t.Fatal(err)
	}
	dropUsers(t, db, deviceUser.UserID)
	account := link(t, db, testIssuer(), "sub-"+NewSecret())
	dropUsers(t, db, account)
	token := issue(t, db, account, "op-1")

	for name, who := range map[string]struct{ id, cookie string }{
		"device":  {deviceUser.UserID, device},
		"account": {account, SessionCookie + "=" + token},
	} {
		for ago, touches := range map[string]bool{"59 minutes": false, "61 minutes": true} {
			if _, err := db.Exec(ctx, `UPDATE app_user SET last_seen_at = now() - $1::text::interval WHERE id = $2`, ago, who.id); err != nil {
				t.Fatal(err)
			}
			if user, err := s.DeviceUser(ctx, who.cookie); err != nil || user == nil || user.UserID != who.id {
				t.Fatalf("%s: %+v %v", name, user, err)
			}
			var touched bool
			if err := db.QueryRow(ctx, `SELECT last_seen_at > now() - interval '1 minute' FROM app_user WHERE id = $1`, who.id).Scan(&touched); err != nil || touched != touches {
				t.Errorf("%s seen %s ago: touched %v, want %v (%v)", name, ago, touched, touches, err)
			}
		}
	}
}
