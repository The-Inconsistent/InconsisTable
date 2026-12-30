// Package codex holds codex entries and their listed readers. This phase ports the read the table snapshot needs.
package codex

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// Load is the campaign's codex, whole: every entry with its audience. The Seat view decides what each seat gets.
func Load(ctx context.Context, conn core.Conn, campaignID string) (cs.Codex, error) {
	rows, err := conn.Query(ctx, `SELECT id::text, kind, title, body, gm_notes, visibility, audience_mode, status,
		parent_id::text, position, planned_tests, image_id::text, image_revealed, fields, layout, header, prep, revealed_at,
		source, follows_actor_id::text FROM codex_entry WHERE campaign_id = $1 ORDER BY created_at`, campaignID)
	if err != nil {
		return cs.Codex{}, err
	}
	entries, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (cs.CodexEntry, error) {
		e := cs.CodexEntry{Audience: []string{}, Links: []string{}}
		var revealedAt *time.Time
		err := r.Scan(&e.ID, &e.Kind, &e.Title, &e.Body, &e.GMNotes, &e.Visibility, &e.AudienceMode, &e.Status,
			&e.ParentID, &e.Position, &e.PlannedTests, &e.ImageID, &e.ImageRevealed, &e.Fields, &e.Layout, &e.Header, &e.Prep,
			&revealedAt, &e.Source, &e.FollowsID)
		if revealedAt != nil {
			at := core.ISOTime(*revealedAt)
			e.RevealedAt = &at
		}
		if e.PlannedTests == nil {
			e.PlannedTests = []string{}
		}
		return e, err
	})
	if err != nil {
		return cs.Codex{}, err
	}
	links, err := loadLinks(ctx, conn, campaignID)
	if err != nil {
		return cs.Codex{}, err
	}
	rows, err = conn.Query(ctx, `SELECT r.entry_id::text, r.actor_id::text FROM codex_reveal r
		JOIN codex_entry e ON e.id = r.entry_id WHERE e.campaign_id = $1`, campaignID)
	if err != nil {
		return cs.Codex{}, err
	}
	defer rows.Close()
	audience := map[string][]string{}
	for rows.Next() {
		var entryID, actorID string
		if err := rows.Scan(&entryID, &actorID); err != nil {
			return cs.Codex{}, err
		}
		audience[entryID] = append(audience[entryID], actorID)
	}
	if err := rows.Err(); err != nil {
		return cs.Codex{}, err
	}
	for i := range entries {
		entries[i].Audience = append(entries[i].Audience, audience[entries[i].ID]...)
		entries[i].Links = append(entries[i].Links, links[entries[i].ID]...)
	}
	if entries == nil {
		entries = []cs.CodexEntry{}
	}
	recaps, err := loadRecaps(ctx, conn, campaignID)
	if err != nil {
		return cs.Codex{}, err
	}
	begin, err := loadLatestBegin(ctx, conn, campaignID)
	if err != nil {
		return cs.Codex{}, err
	}
	arrival, err := loadArrival(ctx, conn, campaignID)
	if err != nil {
		return cs.Codex{}, err
	}
	trail, err := loadTrail(ctx, conn, campaignID)
	if err != nil {
		return cs.Codex{}, err
	}
	// One TAKE BACK at a time, of the latest step: a begin that stands came with the latest arrival or after it.
	if begin != nil {
		arrival = nil
	}
	return cs.Codex{Entries: entries, Recaps: recaps, LatestBegin: begin, Arrival: arrival, Trail: trail}, nil
}

// noLaterVisit says of a scene_begin b that the party has gone nowhere since (house decision #250).
const noLaterVisit = `NOT EXISTS (SELECT 1 FROM area_visit v
	WHERE v.campaign_id = b.campaign_id AND (v.created_at, v.id) > (b.created_at, b.id))`

// latestBeginFirst picks the begin of the scene being played (the latest, if it was begun twice), else the room's latest:
// one begun after it and finished since does not hide it. For a scene_begin b and its scene e.
const latestBeginFirst = `WHERE b.campaign_id = $1
	ORDER BY coalesce(e.status, '') = 'active' DESC, b.created_at DESC, b.id DESC`

// loadLatestBegin is the latest begin of the scene being played, nil when the party has gone somewhere since: the one
// scene.undoBegin takes back (house decisions #105, #250). It revealed what its own arrival did too.
func loadLatestBegin(ctx context.Context, conn core.Conn, campaignID string) (*cs.LatestBegin, error) {
	var b cs.LatestBegin
	var active bool
	err := conn.QueryRow(ctx, `SELECT b.id::text, b.scene_id::text, (coalesce(a.revealed, '{}') || b.revealed)::text[], a.location_id::text,
			coalesce(e.status, '') = 'active' AND `+noLaterVisit+`
		FROM scene_begin b JOIN codex_entry e ON e.id = b.scene_id LEFT JOIN area_visit a ON a.id = b.visit_id
		`+latestBeginFirst+` LIMIT 1`, campaignID).
		Scan(&b.ID, &b.SceneID, &b.Revealed, &b.LocationID, &active)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !active) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if b.Revealed == nil {
		b.Revealed = []string{}
	}
	return &b, nil
}

// loadLinks is each scene's linked entry ids, in the order they were made.
func loadLinks(ctx context.Context, conn core.Conn, campaignID string) (map[string][]string, error) {
	rows, err := conn.Query(ctx, `SELECT l.entry_id::text, l.target_id::text FROM codex_link l
		JOIN codex_entry e ON e.id = l.entry_id WHERE e.campaign_id = $1 ORDER BY l.target_id`, campaignID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	links := map[string][]string{}
	for rows.Next() {
		var entryID, targetID string
		if err := rows.Scan(&entryID, &targetID); err != nil {
			return nil, err
		}
		links[entryID] = append(links[entryID], targetID)
	}
	return links, rows.Err()
}

// maxRecaps is core-schema's MAX_RECAPS.
const maxRecaps = 50

// loadRecaps is the ended sessions that have a recap, newest first. The session's notes are never read.
func loadRecaps(ctx context.Context, conn core.Conn, campaignID string) ([]cs.SessionRecap, error) {
	rows, err := conn.Query(ctx, `SELECT id::text, number, title, ended_at, recap FROM session
		WHERE campaign_id = $1 AND ended_at IS NOT NULL AND btrim(recap) <> '' ORDER BY number DESC LIMIT $2`, campaignID, maxRecaps)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (cs.SessionRecap, error) {
		var s cs.SessionRecap
		var endedAt time.Time
		err := r.Scan(&s.SessionID, &s.Number, &s.Title, &endedAt, &s.Recap)
		s.EndedAt = core.ISOTime(endedAt)
		return s, err
	})
	if out == nil {
		out = []cs.SessionRecap{}
	}
	return out, err
}
