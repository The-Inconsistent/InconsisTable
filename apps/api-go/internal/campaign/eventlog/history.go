package eventlog

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// MaxHistory is how many of the running session's actions HISTORY lists, newest first.
//
// ponytail: the newest 100 in every snapshot, fine for a session's play; page it over its own event once a GM needs
// further back.
const MaxHistory = 100

// maxHistoryRows bounds the logged writes HISTORY reads before it groups them by action.
//
// ponytail: 20 writes an action on average; a session of very wide actions lists fewer than MaxHistory, raise it then.
const maxHistoryRows = 20 * MaxHistory

// LogWrite is a logged write as the log and HISTORY carry it.
func LogWrite(w Written) (cs.FightLogWrite, error) {
	var out cs.FightLogWrite
	b, err := json.Marshal(w)
	if err == nil {
		err = json.Unmarshal(b, &out)
	}
	return out, err
}

// History is the running session's logged actions for HISTORY (house decision #133), newest first, at most MaxHistory:
// each action that wrote anything, when it was taken, whether it stands undone (Undo, TURN BACK, or an undo by line,
// until a redo), the strike it was and its writes as logged. Nil with no session running. It is read on request
// (`session:history`, table.ReadHistory), never pushed; what each seat receives of it is internal/view's call.
func History(ctx context.Context, conn core.Conn, campaignID string, sessionID *string) ([]cs.HistoryLine, error) {
	if sessionID == nil {
		return nil, nil
	}
	// The newest rows first, bounded before they are grouped (the campaign's created_at index reads them newest first).
	rows, err := conn.Query(ctx, `WITH recent AS (SELECT action_id, created_at, id FROM session_event
			WHERE campaign_id = $1 AND session_id = $2 AND type = 'delta' AND action_id IS NOT NULL
			ORDER BY created_at DESC, id DESC LIMIT $4),
		a AS (SELECT action_id, min(created_at) AS at, min(id::text) AS first FROM recent
			GROUP BY action_id ORDER BY at DESC, first DESC LIMIT $3)
		SELECT e.type, e.action_id::text, a.at, e.undone_by IS NOT NULL, e.payload FROM session_event e JOIN a USING (action_id)
		WHERE e.campaign_id = $1 AND e.type IN ('delta', 'strike', 'spawn') ORDER BY a.at DESC, a.first DESC, e.created_at, e.id`,
		campaignID, *sessionID, MaxHistory, maxHistoryRows)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	lines := []cs.HistoryLine{}
	at := map[string]int{}
	spawned := map[string][]string{}
	for rows.Next() {
		var kind, actionID string
		var when time.Time
		var undone bool
		var payload []byte
		if err := rows.Scan(&kind, &actionID, &when, &undone, &payload); err != nil {
			return nil, err
		}
		i, seen := at[actionID]
		if !seen {
			i = len(lines)
			at[actionID] = i
			lines = append(lines, cs.HistoryLine{ID: actionID, At: core.ISOTime(when), Writes: []cs.FightLogWrite{}})
		}
		line := &lines[i]
		if kind == "strike" {
			var s cs.FightLogStrike
			if err := json.Unmarshal(payload, &s); err != nil {
				return nil, err
			}
			line.Strike = &s
			continue
		}
		if kind == "spawn" {
			if line.Spawn, spawned[actionID], err = ReadSpawn(payload); err != nil {
				return nil, err
			}
			continue
		}
		var w cs.FightLogWrite
		if err := json.Unmarshal(payload, &w); err != nil {
			return nil, err
		}
		if _, rebuild := w.Target["build"]; rebuild {
			w.Before, w.After = nil, nil // a rebuild's two documents (up to 64 KiB each) word nothing in HISTORY; Undo reads the log
		}
		line.Undone = line.Undone || undone
		line.Writes = append(line.Writes, w)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range lines {
		lines[i].Writes = WithoutActors(lines[i].Writes, spawned[lines[i].ID])
	}
	return lines, nil
}

// ReadSpawn reads a spawn event: what HISTORY and the fight's log word, and the actors it made.
func ReadSpawn(payload []byte) (*cs.FightLogSpawn, []string, error) {
	var p struct {
		cs.FightLogSpawn
		ActorIDs []string `json:"actorIds"`
	}
	if err := json.Unmarshal(payload, &p); err != nil {
		return nil, nil, err
	}
	return &p.FightLogSpawn, p.ActorIDs, nil
}

// WithoutActors leaves out the writes aimed at these actors: a spawn's creatures' starting values (house decision #238).
func WithoutActors(writes []cs.FightLogWrite, actorIDs []string) []cs.FightLogWrite {
	if len(actorIDs) == 0 {
		return writes
	}
	kept := writes[:0]
	for _, w := range writes {
		if !slices.Contains(actorIDs, w.Target["actorId"]) {
			kept = append(kept, w)
		}
	}
	return kept
}
