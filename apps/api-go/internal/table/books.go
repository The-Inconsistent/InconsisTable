package table

import (
	"context"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
)

// mayServeBooks says whether the seat may announce a book source as served from its device. With a GM that is the GM
// side; without one the room's owner alone, so no other player's device is asked for pages that stand for the owner's
// book (docs/adr/0009-table-modes.md). The ctx carries the mode and owner of the campaign row, not the handshake.
func mayServeBooks(c cs.Ctx) bool {
	if c.HasGM() {
		return cs.CanInCampaign(c, "codex:write", "")
	}
	return c.Seat.Kind == cs.SeatMember && view.IsOwner(c)
}

// The mode and owner of the campaign row; a missing room is pgx.ErrNoRows.
func bookRoom(ctx context.Context, conn core.Conn, campaignID string) (mode string, owner *string, err error) {
	err = conn.QueryRow(ctx, `SELECT table_mode, owner_user_id FROM campaign WHERE id = $1`, campaignID).Scan(&mode, &owner)
	return mode, owner, err
}

func (g *Gateway) mayServeBooks(c cs.Ctx) bool {
	var err error
	if c.TableMode, c.CampaignOwnerID, err = g.bookRoom(context.Background(), c.CampaignID); err != nil {
		return false
	}
	return mayServeBooks(c)
}
