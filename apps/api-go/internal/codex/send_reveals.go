package codex

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// What scene.begin and area.enter share: sending an entry's prepared reveals, and sealing them again when taken back.

// revealLine is a prepared reveal line (coreschema/prep.go).
type revealLine struct {
	ID      string `json:"id"`
	Label   string `json:"label"`
	EntryID string `json:"entryId"`
}

// revealLines is the reveal lines of a stored prep document, none when there is no document.
func revealLines(prep []byte) ([]revealLine, error) {
	if prep == nil {
		return nil, nil
	}
	var doc struct {
		Reveals []revealLine `json:"reveals"`
	}
	err := json.Unmarshal(prep, &doc)
	return doc.Reveals, err
}

// sendReveals sends each line as the codex.reveal a tap on it sends. A line that is refused (its entry gone, no
// codex:reveal) is skipped and named in the answer. It returns how many went out, and which of their entries were
// sealed before: the ones taking it back seals again.
func sendReveals(ctx context.Context, tx core.Conn, c cs.Ctx, lines []revealLine) (int, []string, error) {
	sent, revealed := 0, []string{}
	for _, line := range lines {
		var sealed bool
		err := tx.QueryRow(ctx, `SELECT visibility = 'gm' FROM codex_entry WHERE id = $1 AND campaign_id = $2`, line.EntryID,
			c.CampaignID).Scan(&sealed)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return 0, nil, err
		}
		reveal := cs.Action{"type": "codex.reveal", "id": line.EntryID, "visibility": "party", "audienceMode": "all",
			"audience": []any{}}
		refusal := cs.RequirePerm(c, cs.ActionPerms["codex.reveal"], "")
		if refusal == nil {
			_, err = Reveal(ctx, tx, c, reveal)
			if !errors.As(err, &refusal) && err != nil {
				return 0, nil, err
			}
		}
		if refusal != nil {
			name := line.Label
			if name == "" {
				name = line.ID
			}
			cs.Notify(ctx, cs.RevealSkipped(name, refusal.Code))
			continue
		}
		sent++
		if sealed {
			revealed = append(revealed, line.EntryID)
		}
	}
	return sent, revealed, nil
}

// sealAgain seals entries as a codex.reveal to the GM leaves them: no readers, no time. One deleted since is not there.
func sealAgain(ctx context.Context, tx core.Conn, c cs.Ctx, entries []string) error {
	rows, err := tx.Query(ctx, `UPDATE codex_entry SET visibility = 'gm', audience_mode = 'all', revealed_at = NULL
		WHERE campaign_id = $1 AND id = ANY($2::uuid[]) RETURNING id::text`, c.CampaignID, entries)
	if err != nil {
		return err
	}
	sealed, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM codex_reveal WHERE entry_id = ANY($1::uuid[])`, sealed); err != nil {
		return err
	}
	// A sealed entry's card comes down, as a codex.reveal to the GM takes it down.
	if _, err := tx.Exec(ctx, `DELETE FROM spotlight WHERE campaign_id = $1 AND entry_id = ANY($2::uuid[])`, c.CampaignID, sealed); err != nil {
		return err
	}
	for _, entry := range sealed {
		if err := eventlog.LogEvent(ctx, tx, c, "codex.reveal",
			map[string]any{"entryId": entry, "visibility": "gm", "audienceMode": "all"}); err != nil {
			return err
		}
	}
	return nil
}
