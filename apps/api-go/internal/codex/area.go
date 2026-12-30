package codex

import (
	"context"
	"errors"
	"math"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// The party goes to a place (house decision #248): each arrival is a row of area_visit, the latest being where the party
// is. A place is entered whether it was prepared or not. The scene being played waits when it is not played at the new
// place too (house decision #250).

// Enter is area.enter: the party is at this place now, and the place's prepared reveal lines are sent as scene.begin
// sends a scene's. With `show` the place itself is shown to the party too. The answer's id is the arrival's.
func Enter(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	cid, id := c.CampaignID, a.Str("locationId")
	var kind, title string
	var prep []byte
	err := tx.QueryRow(ctx, `SELECT kind, title, prep FROM codex_entry WHERE id = $1 AND campaign_id = $2`, id, cid).
		Scan(&kind, &title, &prep)
	if errors.Is(err, pgx.ErrNoRows) {
		return cs.Result{}, cs.Fail("entryNotFound")
	}
	if err != nil {
		return cs.Result{}, err
	}
	if kind != "location" {
		return cs.Result{}, cs.Fail("notAPlace")
	}
	now, err := loadArrival(ctx, tx, cid)
	if err != nil {
		return cs.Result{}, err
	}
	if now != nil && now.LocationID == id {
		return cs.Result{}, cs.Fail("alreadyThere")
	}
	// A scene that links this place, or none, goes on here; any other is left half played.
	var left *string
	err = tx.QueryRow(ctx, `UPDATE codex_entry s SET status = 'waiting'
		WHERE campaign_id = $1 AND kind = 'scene' AND status = 'active'
			AND EXISTS (SELECT 1 FROM codex_link l JOIN codex_entry p ON p.id = l.target_id
				WHERE l.entry_id = s.id AND p.kind = 'location')
			AND NOT EXISTS (SELECT 1 FROM codex_link l WHERE l.entry_id = s.id AND l.target_id = $2)
		RETURNING id::text`, cid, id).Scan(&left)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return cs.Result{}, err
	}
	revealed := []string{}
	if show, _ := a["show"].(bool); show {
		if _, revealed, err = sendReveals(ctx, tx, c, []revealLine{{Label: title, EntryID: id}}); err != nil {
			return cs.Result{}, err
		}
	}
	lines, err := revealLines(prep)
	if err != nil {
		return cs.Result{}, err
	}
	sent, unsealed, err := sendReveals(ctx, tx, c, lines)
	if err != nil {
		return cs.Result{}, err
	}
	var visit string
	if err := tx.QueryRow(ctx, `INSERT INTO area_visit (campaign_id, location_id, revealed, left_id) VALUES ($1, $2, $3::uuid[], $4)
		RETURNING id::text`, cid, id, append(revealed, unsealed...), left).Scan(&visit); err != nil {
		return cs.Result{}, err
	}
	cs.Notify(ctx, cs.AreaEntered(title, sent))
	return cs.Done(visit), nil
}

// Make is area.make: a place nobody prepared, made and entered in one step. It goes last among its siblings.
func Make(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	made, err := Save(ctx, tx, c, cs.Action{"type": "codex.save", "kind": "location", "title": a.Str("title")})
	if err != nil {
		return cs.Result{}, err
	}
	if parent, has := a["parentId"].(string); has {
		if _, err := Move(ctx, tx, c, cs.Action{"type": "codex.move", "id": made.ID, "parentId": parent,
			"position": float64(math.MaxInt32)}); err != nil {
			return cs.Result{}, err
		}
	}
	return Enter(ctx, tx, c, cs.Action{"type": "area.enter", "locationId": made.ID, "show": a["show"]})
}

// UndoEnter is area.undoEnter: only the room's latest arrival, and not while a scene begun with it or after it is being
// played, whose begin is then what is taken back. The party is back where it was (nowhere, if that was the first), the
// scene the arrival left waiting is played again, and what the arrival itself showed is sealed again. A place area.make
// made stays in the codex.
func UndoEnter(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	now, err := loadArrival(ctx, tx, c.CampaignID)
	if err != nil {
		return cs.Result{}, err
	}
	if now == nil || now.ID != a.Str("visitId") {
		return cs.Result{}, cs.Fail("notLatestVisit")
	}
	begin, err := loadLatestBegin(ctx, tx, c.CampaignID)
	if err != nil {
		return cs.Result{}, err
	}
	if begin != nil {
		return cs.Result{}, cs.Fail("notLatestStep")
	}
	return cs.Done(""), takeBackVisit(ctx, tx, c, now.ID)
}

// takeBackVisit undoes one arrival. The scene it left waiting is played again unless it is finished
// by now, or another is played.
func takeBackVisit(ctx context.Context, tx core.Conn, c cs.Ctx, id string) error {
	var left *string
	var revealed []string
	err := tx.QueryRow(ctx, `DELETE FROM area_visit WHERE id = $1 RETURNING left_id::text, revealed::text[]`, id).
		Scan(&left, &revealed)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE codex_entry SET status = 'active' WHERE id = $1 AND status = 'waiting' AND NOT EXISTS (
		SELECT 1 FROM codex_entry WHERE campaign_id = $2 AND kind = 'scene' AND status = 'active')`, left, c.CampaignID); err != nil {
		return err
	}
	return sealAgain(ctx, tx, c, revealed)
}

// loadArrival is the room's latest arrival, nil when the party has been nowhere yet.
func loadArrival(ctx context.Context, conn core.Conn, campaignID string) (*cs.Arrival, error) {
	var v cs.Arrival
	err := conn.QueryRow(ctx, `SELECT id::text, location_id::text, revealed::text[] FROM area_visit
		WHERE campaign_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, campaignID).Scan(&v.ID, &v.LocationID, &v.Revealed)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &v, nil
}

// joinArrivals makes one of the arrivals at one place that a place just deleted stood between, so the party never goes
// back to where it is. The latest stays: taking it back seals what it showed, not what an earlier one did.
func joinArrivals(ctx context.Context, tx core.Conn, campaignID string) error {
	_, err := tx.Exec(ctx, `DELETE FROM area_visit WHERE id IN (SELECT id FROM (
			SELECT id, location_id, lead(location_id) OVER (ORDER BY created_at, id) AS next
			FROM area_visit WHERE campaign_id = $1) v
		WHERE next = location_id)`, campaignID)
	return err
}

// trailRead is how many of a room's arrivals are read.
// ponytail: past it a phone forgets its last places after that many sealed moves, filter by seat in SQL if one ever does.
const trailRead = 1000

// loadTrail is the places of the room's latest arrivals, oldest first, so the last is where the party is. Far more than
// a trail holds: a seat's view keeps the last cs.MaxTrail it can read, so moves among sealed places push nothing off a
// phone.
func loadTrail(ctx context.Context, conn core.Conn, campaignID string) ([]string, error) {
	rows, err := conn.Query(ctx, `SELECT location_id::text FROM (SELECT id, location_id, created_at FROM area_visit
		WHERE campaign_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2) v ORDER BY created_at, id`, campaignID, trailRead)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}
