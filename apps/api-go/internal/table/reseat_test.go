package table

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/auth"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// What a socket asks for is checked against its membership as it is now, not as the handshake read it.
func TestASocketsRequestsReadItsMembershipAgain(t *testing.T) {
	db := dbtest.Open(t)
	ctx := context.Background()
	var room dbtest.Room
	var seated cs.Ctx
	if err := core.InTx(ctx, db, func(tx pgx.Tx) error {
		room = dbtest.NewRoom(t, tx)
		seated = room.Seat(t, tx, dbtest.User(t, tx, "Co"))
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = db.Exec(ctx, `DELETE FROM campaign WHERE id = $1`, room.ID)
		_, _ = db.Exec(ctx, `DELETE FROM app_user WHERE id = ANY($1)`, []string{room.Owner, *seated.UserID})
	})
	seated.Seat.Role = "gm" // the handshake's; the row says player
	g := NewGateway(db, &auth.Service{DB: db}, nil, nil)
	requests := map[string]func() error{
		"action": func() error {
			_, err := g.apply(ctx, seated, cs.Action{"type": "campaign.update", "name": "Mine"})
			return err
		},
		"recap":   func() error { _, err := g.draftRecap(ctx, seated); return err },
		"history": func() error { _, err := g.history(ctx, seated); return err },
	}
	refused := func(want string) {
		t.Helper()
		for name, request := range requests {
			var refusal *cs.Error
			if err := request(); !errors.As(err, &refusal) || refusal.Code != want {
				t.Errorf("%s: want %s, got %v", name, want, err)
			}
		}
	}
	refused("noPermission")
	if _, err := db.Exec(ctx, `DELETE FROM membership WHERE campaign_id = $1 AND user_id = $2`, room.ID, *seated.UserID); err != nil {
		t.Fatal(err)
	}
	refused("noSeatHere")
}
