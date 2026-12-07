package actor

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// BuildValue is an actor's saved ledger documents as the log holds them (house decision #63): `{ build, sheet,
// xpSpent }`, the documents as their stored text (a JSON string keeps the key order the builder reads, which a jsonb
// object would not), nil when the room has no such actor or it has no saved build. The draft is not part of it: it is
// kept on every change and is never a step.
func BuildValue(ctx context.Context, conn core.Conn, campaignID, actorID string) (any, error) {
	var build, sheet string
	var xpSpent int
	err := conn.QueryRow(ctx, `SELECT b.build::text, b.sheet::text, b.xp_spent FROM actor_build b JOIN actor a ON a.id = b.actor_id
		WHERE `+mine+` AND b.build IS NOT NULL`, actorID, campaignID).Scan(&build, &sheet, &xpSpent)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return map[string]any{"build": build, "sheet": sheet, "xpSpent": float64(xpSpent)}, nil
}

// writeBuild sets an actor's saved ledger documents to the value a delta carries; nil leaves the row with no build (its
// draft and Ascension figures stay).
func writeBuild(ctx context.Context, tx core.Conn, w Write) (eventlog.Written, error) {
	id := w.Delta.Target.Build
	before, err := BuildValue(ctx, tx, w.CampaignID, id)
	if err != nil {
		return eventlog.Written{}, err
	}
	out := eventlog.Written{Target: w.Delta.Target, Kind: "set", Before: before, After: w.Delta.Value}
	if w.Delta.Value == nil {
		_, err := tx.Exec(ctx, `UPDATE actor_build b SET build = NULL, sheet = NULL, xp_spent = 0, updated_at = now()
			FROM actor a WHERE a.id = b.actor_id AND `+mine, id, w.CampaignID)
		return out, err
	}
	v, _ := w.Delta.Value.(map[string]any)
	build, isBuild := v["build"].(string)
	sheet, isSheet := v["sheet"].(string)
	xpSpent, isXP := v["xpSpent"].(float64)
	if !isBuild || !isSheet || !isXP {
		return eventlog.Written{}, cs.Fail("cannotWrite")
	}
	tag, err := tx.Exec(ctx, `INSERT INTO actor_build (actor_id, build, sheet, xp_spent)
		SELECT a.id, $3::json, $4::json, $5 FROM actor a WHERE `+mine+`
		ON CONFLICT (actor_id) DO UPDATE SET build = EXCLUDED.build, sheet = EXCLUDED.sheet, xp_spent = EXCLUDED.xp_spent,
			updated_at = now()`, id, w.CampaignID, build, sheet, int(xpSpent))
	if err == nil && tag.RowsAffected() == 0 {
		return eventlog.Written{}, cs.Fail("characterNotFound")
	}
	return out, err
}
