package auth

import (
	"context"
	"testing"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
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
