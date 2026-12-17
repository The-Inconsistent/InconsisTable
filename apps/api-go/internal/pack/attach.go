package pack

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
)

// runsRoom says whether the seat may use a `private` pack here: it (copied from a book) never leaves the rooms its owner
// runs, as GM, or, in a room without a GM, as the owner, who counts as the one running it (CLAUDE.md, principle 4;
// docs/adr/0009-table-modes.md).
func runsRoom(c cs.Ctx) bool { return view.RunsAsGm(c) || (!c.HasGM() && view.IsOwner(c)) }

// Attach puts one of the caller's own pack versions in this room (campaign.attachPack, creature.save), for the room's
// ruleset. A pack that is someone else's reads as missing.
func Attach(ctx context.Context, tx core.Conn, c cs.Ctx, versionID string) error {
	cid, owner := c.CampaignID, ""
	if c.UserID != nil {
		owner = *c.UserID
	}
	var packID, rulesetID, license string
	var disabled, hidden bool
	err := tx.QueryRow(ctx, `SELECT p.id::text, p.ruleset_id::text, p.license, p.disabled_at IS NOT NULL, p.hidden_at IS NOT NULL
		FROM pack_version v JOIN pack p ON p.id = v.pack_id WHERE v.id = $1 AND p.owner_user_id = $2`, versionID, owner).
		Scan(&packID, &rulesetID, &license, &disabled, &hidden)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return cs.Fail("packNotFound")
	case err != nil:
		return err
	case disabled:
		return cs.Fail("packTakenDown")
	case hidden:
		return cs.Fail("packDeleted")
	case license == "private" && !runsRoom(c):
		return cs.Fail("privatePackGmOnly")
	}
	var roomRuleset string
	err = tx.QueryRow(ctx, `SELECT v.ruleset_id::text FROM campaign JOIN ruleset_version v ON v.id = campaign.ruleset_version_id
		WHERE campaign.id = $1`, cid).Scan(&roomRuleset)
	if errors.Is(err, pgx.ErrNoRows) {
		return cs.Fail("pickRulesetFirst")
	}
	if err != nil {
		return err
	}
	if roomRuleset != rulesetID {
		return cs.Fail("packWrongRuleset")
	}
	// One version of a pack at a time: attaching a newer one replaces the older.
	if _, err := tx.Exec(ctx, `DELETE FROM campaign_pack WHERE campaign_id = $1 AND pack_version_id IN (
		SELECT id FROM pack_version WHERE pack_id = $2 AND id <> $3)`, cid, packID, versionID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO campaign_pack (campaign_id, pack_version_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
		cid, versionID)
	return err
}
