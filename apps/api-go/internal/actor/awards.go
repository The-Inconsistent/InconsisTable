package actor

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// XP given to one character (house decision #233): rows of xp_award, written whole as an Award delta so the log, Undo
// and Redo treat one as they treat an item row (#95).

// AwardValue is an award's logged value now: its character, amount, reason, session and time; nil when the room has no
// such row.
func AwardValue(ctx context.Context, conn core.Conn, campaignID, awardID string) (map[string]any, error) {
	var actorID string
	var amount int
	var reason, sessionID *string
	var at time.Time
	err := conn.QueryRow(ctx, `SELECT actor_id::text, amount, reason, session_id::text, created_at FROM xp_award
		WHERE campaign_id = $1 AND id::text = $2`, campaignID, awardID).Scan(&actorID, &amount, &reason, &sessionID, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out := map[string]any{"actorId": actorID, "amount": float64(amount), "reason": nil, "sessionId": nil, "at": core.ISOTime(at)}
	if reason != nil {
		out["reason"] = *reason
	}
	if sessionID != nil {
		out["sessionId"] = *sessionID
	}
	return out, nil
}

// writeAward sets an award row to the value a delta carries (nil deletes it) and says what it changed. The character
// and the session the value names must be this room's: a session gone since leaves it undated. A row written without
// `at` is stamped now; one put back keeps its time, so the list keeps its order.
func writeAward(ctx context.Context, tx core.Conn, w Write) (eventlog.Written, error) {
	id := w.Delta.Target.Award
	before, err := AwardValue(ctx, tx, w.CampaignID, id)
	if err != nil {
		return eventlog.Written{}, err
	}
	var was any
	if before != nil {
		was = before
	}
	if w.Delta.Value == nil {
		if _, err := tx.Exec(ctx, `DELETE FROM xp_award WHERE campaign_id = $1 AND id::text = $2`, w.CampaignID, id); err != nil {
			return eventlog.Written{}, err
		}
		return eventlog.Written{Target: w.Delta.Target, Kind: "set", Before: was, After: nil}, nil
	}
	row, _ := w.Delta.Value.(map[string]any)
	amount, _ := row["amount"].(float64)
	if row == nil || amount < 1 || before != nil {
		return eventlog.Written{}, cs.Fail("cannotWrite")
	}
	tag, err := tx.Exec(ctx, `INSERT INTO xp_award (id, campaign_id, actor_id, amount, reason, session_id, created_at)
		SELECT $2::uuid, actor.campaign_id, actor.id, $4, $5,
			(SELECT s.id FROM session s WHERE s.campaign_id = $1 AND s.id::text = $6), coalesce($7::timestamptz, clock_timestamp())
		FROM actor WHERE actor.campaign_id = $1 AND actor.id::text = $3`,
		w.CampaignID, id, row["actorId"], int64(amount), row["reason"], row["sessionId"], row["at"])
	if err != nil {
		return eventlog.Written{}, err
	}
	if tag.RowsAffected() == 0 {
		return eventlog.Written{}, cs.Fail("characterNotFound")
	}
	after, err := AwardValue(ctx, tx, w.CampaignID, id)
	return eventlog.Written{Target: w.Delta.Target, Kind: "set", Before: was, After: after}, err
}

// LoadXPAwards is every award of the room, by character, oldest first, with the number of the session it counts toward.
func LoadXPAwards(ctx context.Context, conn core.Conn, campaignID string) (map[string][]cs.XPAward, error) {
	rows, err := conn.Query(ctx, `SELECT a.actor_id::text, a.id::text, a.amount, a.reason, s.number, a.created_at
		FROM xp_award a LEFT JOIN session s ON s.id = a.session_id
		WHERE a.campaign_id = $1 ORDER BY a.created_at, a.id`, campaignID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]cs.XPAward{}
	for rows.Next() {
		var actorID string
		var a cs.XPAward
		var at time.Time
		if err := rows.Scan(&actorID, &a.ID, &a.Amount, &a.Reason, &a.Session, &at); err != nil {
			return nil, err
		}
		a.At = core.ISOTime(at)
		out[actorID] = append(out[actorID], a)
	}
	return out, rows.Err()
}
