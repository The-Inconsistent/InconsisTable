package codex

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// Beginning a scene (house decision #86; Auspex codex.actions.ts beat.begin, apps/web/lib/scene-reveal/scene-reveal.ts):
// the one tap the GM's prepared reveals ride on, recorded in scene_begin so it can be taken back. A scene that happens
// somewhere else takes the party there in the same step (house decision #250).

// Begin is scene.begin: the party goes to the scene's place when it is at none of them (area.enter, with `show`), the scene being played waits (house decision #250), this one becomes active, then each of its prepared reveal
// lines is sent as the codex.reveal a tap on it sends. A line that is refused (its entry gone, no codex:reveal) is
// skipped and named in the answer; it does not fail the begin. The answer's id is the begin's.
func Begin(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	cid, sceneID := c.CampaignID, a.Str("sceneId")
	var kind, title, status string
	var prep []byte
	err := tx.QueryRow(ctx, `SELECT kind, title, coalesce(status, ''), prep FROM codex_entry WHERE id = $1 AND campaign_id = $2`,
		sceneID, cid).Scan(&kind, &title, &status, &prep)
	if errors.Is(err, pgx.ErrNoRows) {
		return cs.Result{}, cs.Fail("entryNotFound")
	}
	if err != nil {
		return cs.Result{}, err
	}
	if kind != "scene" {
		return cs.Result{}, cs.Fail("notAScene")
	}
	to, err := beginPlace(ctx, tx, cid, sceneID, a)
	if err != nil {
		return cs.Result{}, err
	}
	var visit, before *string
	if to != "" {
		r, err := Enter(ctx, tx, c, cs.Action{"type": "area.enter", "locationId": to, "show": a["show"]})
		if err != nil {
			return cs.Result{}, err
		}
		visit = &r.ID
	}
	err = tx.QueryRow(ctx, `UPDATE codex_entry SET status = 'waiting'
		WHERE campaign_id = $1 AND kind = 'scene' AND status = 'active' AND id <> $2 RETURNING id::text`, cid, sceneID).Scan(&before)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return cs.Result{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE codex_entry SET status = 'active' WHERE id = $1`, sceneID); err != nil {
		return cs.Result{}, err
	}

	lines, err := revealLines(prep)
	if err != nil {
		return cs.Result{}, err
	}
	sent, revealed, err := sendReveals(ctx, tx, c, lines)
	if err != nil {
		return cs.Result{}, err
	}
	var id string
	if err := tx.QueryRow(ctx, `INSERT INTO scene_begin (campaign_id, scene_id, before_id, scene_status, revealed, visit_id)
		VALUES ($1, $2, $3, $4, $5::uuid[], $6) RETURNING id::text`, cid, sceneID, before, status, revealed, visit).Scan(&id); err != nil {
		return cs.Result{}, err
	}
	cs.Notify(ctx, cs.SceneBegun(title, sent))
	return cs.Done(id), nil
}

// beginPlace is where beginning a scene takes the party, "" when it stays: the place asked for, which the scene has to
// link; else, with the party at none of the scene's places, the one it was at last, or the first by position. A scene
// that links no place is played wherever the party is.
func beginPlace(ctx context.Context, tx core.Conn, campaignID, sceneID string, a cs.Action) (string, error) {
	now, err := loadArrival(ctx, tx, campaignID)
	if err != nil {
		return "", err
	}
	here := ""
	if now != nil {
		here = now.LocationID
	}
	rows, err := tx.Query(ctx, `SELECT p.id::text FROM codex_link l JOIN codex_entry p ON p.id = l.target_id
		LEFT JOIN LATERAL (SELECT v.created_at, v.id FROM area_visit v WHERE v.location_id = p.id
			ORDER BY v.created_at DESC, v.id DESC LIMIT 1) last ON true
		WHERE l.entry_id = $1 AND p.kind = 'location'
		ORDER BY last.created_at DESC NULLS LAST, last.id DESC NULLS LAST, p.position, p.id`, sceneID)
	if err != nil {
		return "", err
	}
	places, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return "", err
	}
	to, asked := a["locationId"].(string)
	switch {
	case asked && !slices.Contains(places, to):
		return "", cs.Fail("notItsPlace")
	case asked && to != here:
		return to, nil
	case asked || len(places) == 0 || slices.Contains(places, here):
		return "", nil
	}
	return places[0], nil
}

// UndoBegin is scene.undoBegin: only the room's latest begin, only while its scene is still the one being played, and not
// once the party has gone on, when that arrival is what is taken back.
// The begun scene goes back to the status it had, the scene it replaced is active again (none, if there was none or it
// is gone), and the entries the begin itself revealed are sealed again; one revealed before it stays revealed. An arrival
// the begin made is taken back with it.
func UndoBegin(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	cid := c.CampaignID
	var id, sceneID, status, sceneNow string
	var before, visit *string
	var revealed []string
	var standing bool
	err := tx.QueryRow(ctx, `SELECT b.id::text, b.scene_id::text, b.before_id::text, b.scene_status, b.revealed::text[],
			coalesce(e.status, ''), b.visit_id::text, `+noLaterVisit+`
		FROM scene_begin b JOIN codex_entry e ON e.id = b.scene_id
		WHERE b.campaign_id = $1 ORDER BY b.created_at DESC, b.id DESC LIMIT 1`, cid).
		Scan(&id, &sceneID, &before, &status, &revealed, &sceneNow, &visit, &standing)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return cs.Result{}, err
	}
	if id == "" || id != a.Str("beginId") {
		return cs.Result{}, cs.Fail("notLatestBegin")
	}
	if sceneNow != "active" {
		return cs.Result{}, cs.Fail("sceneNotActive")
	}
	if !standing {
		return cs.Result{}, cs.Fail("notLatestStep")
	}
	if _, err := tx.Exec(ctx, `UPDATE codex_entry SET status = $2 WHERE id = $1`, sceneID, status); err != nil {
		return cs.Result{}, err
	}
	if before != nil {
		if _, err := tx.Exec(ctx, `UPDATE codex_entry SET status = 'active' WHERE id = $1`, *before); err != nil {
			return cs.Result{}, err
		}
	}
	if err := sealAgain(ctx, tx, c, revealed); err != nil {
		return cs.Result{}, err
	}
	if visit != nil {
		if err := takeBackVisit(ctx, tx, c, *visit); err != nil {
			return cs.Result{}, err
		}
	}
	_, err = tx.Exec(ctx, `DELETE FROM scene_begin WHERE id = $1`, id)
	return cs.Done(""), err
}
