package table

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/auth"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// With sign-in on, a room is handed only to a member with an account (house decision #33). These go through the
// gateway, which is what knows whether the deployment signs in, so the rows are committed and removed again.

// handOver is a room with an account member and an anonymous one, and the gateway of a deployment.
type handOver struct {
	t                  *testing.T
	db                 *pgxpool.Pool
	g                  *Gateway
	room               dbtest.Room
	account, anonymous cs.Ctx
}

func newHandOver(t *testing.T, signIn bool) *handOver {
	t.Helper()
	db := dbtest.Open(t)
	h := &handOver{t: t, db: db, g: NewGateway(db, &auth.Service{DB: db, SignIn: signIn}, nil, nil)}
	if err := core.InTx(context.Background(), db, func(tx pgx.Tx) error {
		h.room = dbtest.NewRoom(t, tx)
		h.account = h.room.Seat(t, tx, dbtest.User(t, tx, "Ana"))
		h.anonymous = h.room.Seat(t, tx, dbtest.User(t, tx, "Ben"))
		dbtest.Exec(t, tx, `INSERT INTO identity_link (iss, sub, user_id) VALUES ('https://id.test', $1, $1)`, *h.account.UserID)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = db.Exec(context.Background(), `DELETE FROM campaign WHERE id = $1`, h.room.ID)
		_, _ = db.Exec(context.Background(), `DELETE FROM app_user WHERE id = ANY($1)`,
			[]string{h.room.Owner, *h.account.UserID, *h.anonymous.UserID})
	})
	return h
}

// code is what the action is refused with, empty when it went through.
func (h *handOver) code(c cs.Ctx, a cs.Action) string {
	h.t.Helper()
	_, err := h.g.apply(context.Background(), c, a)
	var refusal *cs.Error
	if errors.As(err, &refusal) {
		return refusal.Code
	}
	if err != nil {
		h.t.Fatal(err)
	}
	return ""
}

func (h *handOver) want(got, want string) {
	h.t.Helper()
	if got != want {
		h.t.Fatalf("want refusal %q, got %q", want, got)
	}
}

func (h *handOver) owner() (owner string) {
	h.t.Helper()
	if err := h.db.QueryRow(context.Background(), `SELECT owner_user_id FROM campaign WHERE id = $1`, h.room.ID).Scan(&owner); err != nil {
		h.t.Fatal(err)
	}
	return owner
}

func (h *handOver) offeredTo() (to string) {
	h.t.Helper()
	if err := h.db.QueryRow(context.Background(), `SELECT coalesce(max(to_user_id), '') FROM ownership_transfer WHERE campaign_id = $1`,
		h.room.ID).Scan(&to); err != nil {
		h.t.Fatal(err)
	}
	return to
}

// An offer made before this rule, or before the deployment signed in.
func (h *handOver) oldOffer(to cs.Ctx) {
	h.t.Helper()
	if _, err := h.db.Exec(context.Background(), `INSERT INTO ownership_transfer (campaign_id, to_user_id, expires_at)
		VALUES ($1, $2, now() + interval '1 day')`, h.room.ID, *to.UserID); err != nil {
		h.t.Fatal(err)
	}
}

func offerTo(c cs.Ctx) cs.Action {
	return cs.Action{"type": "campaign.transfer", "toUserId": *c.UserID}
}

var accept = cs.Action{"type": "campaign.transferAccept"}

func TestWithSignInARoomIsOfferedOnlyToAnAccount(t *testing.T) {
	h := newHandOver(t, true)
	h.want(h.code(h.room.GM(), offerTo(h.account)), "")
	// The refusal leaves the offer already out as it is.
	h.want(h.code(h.room.GM(), offerTo(h.anonymous)), "ownerNeedsAccount")
	if to := h.offeredTo(); to != *h.account.UserID {
		t.Fatalf("the offer out is still Ana's, got %q", to)
	}
	h.want(h.code(h.account, accept), "")
	if h.owner() != *h.account.UserID {
		t.Fatal("the account owns the room")
	}
}

func TestWithSignInTheAdminOffersOnlyToAnAccount(t *testing.T) {
	h := newHandOver(t, true)
	admin := adminAt(h.room)
	h.want(h.code(admin, offerTo(h.anonymous)), "ownerNeedsAccount")
	h.want(h.code(admin, offerTo(h.account)), "")
}

func TestWithSignInAnOldOfferToAnAnonymousMemberIsNotAccepted(t *testing.T) {
	h := newHandOver(t, true)
	h.oldOffer(h.anonymous)
	h.want(h.code(h.anonymous, accept), "signInToTakeOver")
	if h.owner() != h.room.Owner {
		t.Fatal("the owner did not change")
	}
}

func TestWithSignInAnAnonymousOwnerKeepsTheRoomAndHandsItToAnAccount(t *testing.T) {
	h := newHandOver(t, true) // the room's owner has no account
	h.want(h.code(h.room.GM(), cs.Action{"type": "campaign.update", "name": "Still mine"}), "")
	h.want(h.code(h.room.GM(), offerTo(h.account)), "")
	h.want(h.code(h.account, accept), "")
}

func TestWithoutSignInAnyMemberTakesTheRoom(t *testing.T) {
	h := newHandOver(t, false)
	h.want(h.code(h.room.GM(), offerTo(h.anonymous)), "")
	h.want(h.code(h.anonymous, accept), "")
	if h.owner() != *h.anonymous.UserID {
		t.Fatal("the anonymous member owns the room")
	}
}

func TestOffersNobodyCanAcceptAreDropped(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		offer := func(account bool) string {
			room, user := dbtest.NewRoom(t, tx), dbtest.User(t, tx, "Ana")
			room.Seat(t, tx, user)
			if account {
				dbtest.Exec(t, tx, `INSERT INTO identity_link (iss, sub, user_id) VALUES ('https://id.test', $1, $1)`, user)
			}
			dbtest.Exec(t, tx, `INSERT INTO ownership_transfer (campaign_id, to_user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')`,
				room.ID, user)
			return room.ID
		}
		anonymous, account := offer(false), offer(true)
		if err := auth.DropAnonymousOffers(context.Background(), tx); err != nil {
			t.Fatal(err)
		}
		left := func(room string) int64 {
			return dbtest.Scalar[int64](t, tx, `SELECT count(*) FROM ownership_transfer WHERE campaign_id = $1`, room)
		}
		if left(anonymous) != 0 || left(account) != 1 {
			t.Fatalf("offers left: anonymous %d, account %d", left(anonymous), left(account))
		}
	})
}
