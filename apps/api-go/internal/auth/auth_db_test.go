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
