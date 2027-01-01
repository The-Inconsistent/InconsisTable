package campaign

import (
	"context"
	"encoding/json"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/actor"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/clock"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/codex"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/encounter"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/encounter/turn"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/request"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset/compiled"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
)

// A step undo passed over: a deleted actor, or a turn of an encounter that has ended or a holder who left the fight.
type skipped struct {
	ActorID string `json:"actorId,omitempty"`
	Turn    string `json:"turn,omitempty"`
	Pool    string `json:"pool,omitempty"`
	EntryID string `json:"entryId,omitempty"`
	Reason  string `json:"reason"`
}

// undoEvent is the payload of an `undo` event: the action it took back, what it wrote (the store a redo reads back,
// house decision #132), what it passed over, and the requests it reopened (house decision #119).
type undoEvent struct {
	Undone   string             `json:"undone"`
	Deltas   []eventlog.Written `json:"deltas"`
	Skipped  []skipped          `json:"skipped"`
	Reopened []string           `json:"reopened,omitempty"`
	// Removed are the creatures a spawn's undo deleted (house decision #238); a redo of it is refused, they are gone.
	Removed []string `json:"removed,omitempty"`
}

const sessionDeltas = `campaign_id = $1 AND session_id = $2 AND type = 'delta'`

// Undo is event.undo (docs/p1-plan.md, decisions 2-3; apps/api/src/campaign/event.actions.ts). One logged action of
// the running session is taken back in reverse order inside this transaction, and an `undo` event records it: the one
// named by `actionId` (undo by line, house decision #131), else the newest one that is not undone. A step that can no
// longer be taken back refuses the whole undo, and nothing is written. Redo takes the undo back in turn (Redo).
func Undo(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	cid := c.CampaignID
	sessionID, err := eventlog.RunningSessionID(ctx, tx, cid)
	if err != nil {
		return cs.Result{}, err
	}
	if sessionID == nil {
		return cs.Result{}, cs.Fail("noSessionRunning")
	}
	actionID := a.Str("actionId")
	if actionID != "" {
		// A line of this session's log, still standing. The id is the client's, so it is looked up in the session only.
		var live *bool
		if err := tx.QueryRow(ctx, `SELECT bool_and(undone_by IS NULL) FROM session_event WHERE `+sessionDeltas+`
			AND action_id = $3`, cid, *sessionID, actionID).Scan(&live); err != nil {
			return cs.Result{}, err
		}
		if live == nil {
			return cs.Result{}, cs.Fail("nothingToUndo")
		}
		if !*live {
			return cs.Result{}, cs.Fail("alreadyUndone")
		}
		return cs.Done(actionID), undoAction(ctx, tx, c, *sessionID, actionID)
	}
	err = tx.QueryRow(ctx, `SELECT action_id::text FROM session_event WHERE `+sessionDeltas+`
		AND undone_by IS NULL AND action_id IS NOT NULL ORDER BY created_at DESC, id DESC LIMIT 1`, cid, *sessionID).Scan(&actionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return cs.Result{}, cs.Fail("nothingToUndo")
	}
	if err != nil {
		return cs.Result{}, err
	}
	return cs.Done(actionID), undoAction(ctx, tx, c, *sessionID, actionID)
}

// TurnBack is event.turnBack (house decision #82): every live logged action of the running fight back to and including
// its newest turn step (an action that changed who acts or the round), newest first, each taken back as Undo takes back
// one. A refusal of any of them refuses the whole step, naming which, and nothing is written.
func TurnBack(ctx context.Context, tx core.Conn, c cs.Ctx, _ cs.Action) (cs.Result, error) {
	cid := c.CampaignID
	sessionID, err := eventlog.RunningSessionID(ctx, tx, cid)
	if err != nil {
		return cs.Result{}, err
	}
	if sessionID == nil {
		return cs.Result{}, cs.Fail("noSessionRunning")
	}
	step, err := eventlog.LastTurnStep(ctx, tx, cid, *sessionID)
	if err != nil {
		return cs.Result{}, err
	}
	if step == nil {
		return cs.Result{}, cs.Fail("nothingToTurnBack")
	}
	for i, actionID := range step.Actions {
		err := undoAction(ctx, tx, c, *sessionID, actionID)
		var refusal *cs.Error
		if errors.As(err, &refusal) {
			// The web words the reason itself from reasonCode and the inner params (house decision #240).
			params := cs.Params{"n": i + 1, "count": len(step.Actions), "reason": refusal.Error(), "reasonCode": refusal.Code}
			for k, v := range refusal.Params {
				if _, taken := params[k]; !taken {
					params[k] = v
				}
			}
			out := cs.Fail("turnBackRefused", params)
			out.Write = refusal.Write // the table cuts the reason to what the seat sees
			return cs.Result{}, out
		}
		if err != nil {
			return cs.Result{}, err
		}
	}
	return cs.Done(step.Actions[len(step.Actions)-1]), nil
}

// Redo is event.redo (house decision #132): the undo that took back this logged action of the running session is
// taken back in turn, its writes in reverse order, as Auspex's undo of an undo is a redo. The action stands again (its
// own log lines, so Undo reaches it as before) and the undo is marked taken back by a `redo` event. Refused when a
// later live action wrote one of the same values, when the undo deleted codex entries (they are gone), and when a
// request the undo reopened was answered since (it would spend twice).
func Redo(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	cid := c.CampaignID
	sessionID, err := eventlog.RunningSessionID(ctx, tx, cid)
	if err != nil {
		return cs.Result{}, err
	}
	if sessionID == nil {
		return cs.Result{}, cs.Fail("noSessionRunning")
	}
	actionID := a.Str("actionId")
	var undoID *string
	err = tx.QueryRow(ctx, `SELECT undone_by::text FROM session_event WHERE `+sessionDeltas+` AND action_id = $3 LIMIT 1`,
		cid, *sessionID, actionID).Scan(&undoID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && undoID == nil) {
		return cs.Result{}, cs.Fail("nothingToRedo")
	}
	if err != nil {
		return cs.Result{}, err
	}
	if err := mayTakeBack(ctx, tx, c, *sessionID, actionID); err != nil {
		return cs.Result{}, err
	}
	var payload []byte
	if err := tx.QueryRow(ctx, `SELECT payload FROM session_event WHERE id = $1 AND campaign_id = $2 AND type = 'undo'`,
		*undoID, cid).Scan(&payload); err != nil {
		return cs.Result{}, err
	}
	var undone undoEvent
	if err := json.Unmarshal(payload, &undone); err != nil {
		return cs.Result{}, err
	}
	// The undo wrote newest first; its writes are taken back oldest first, which is the order the action wrote them.
	logged := slices.Clone(undone.Deltas)
	slices.Reverse(logged)
	if len(undone.Removed) > 0 {
		return cs.Result{}, cs.Fail("cantRedoSpawn")
	}
	for _, w := range logged {
		if w.Target.Entry != "" {
			return cs.Result{}, cs.Fail("cantRedoKind")
		}
	}
	if err := undoneWhole(ctx, tx, cid, *sessionID, actionID, logged); err != nil {
		return cs.Result{}, err
	}
	if err := laterFirst(ctx, tx, laterAsk{cid: cid, sessionID: *sessionID, actionID: actionID, since: *undoID,
		logged: logged, code: "redoLaterFirst"}); err != nil {
		return cs.Result{}, err
	}
	rules, err := compiled.Load(ctx, tx, cid)
	if err != nil {
		return cs.Result{}, err
	}
	if rules == nil {
		return cs.Result{}, cs.Fail("noRuleset")
	}
	// The asks first: a refusal there leaves every value as it was.
	if err := request.Reapprove(ctx, tx, cid, undone.Reopened, actionID); err != nil {
		return cs.Result{}, err
	}
	written, passed, err := takeBack(ctx, tx, c, rules, logged)
	if err != nil {
		return cs.Result{}, err
	}
	body, err := json.Marshal(map[string]any{"redone": actionID, "undo": *undoID, "deltas": written, "skipped": passed})
	if err != nil {
		return cs.Result{}, err
	}
	var eventID string
	if err := tx.QueryRow(ctx, `INSERT INTO session_event (campaign_id, session_id, type, action_id, seat_user_id, payload)
		VALUES ($1, $2, 'redo', $3, $4, $5) RETURNING id::text`, cid, *sessionID, core.NewUUID(), c.UserID, body).Scan(&eventID); err != nil {
		return cs.Result{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE session_event SET undone_by = $2 WHERE id = $1`, *undoID, eventID); err != nil {
		return cs.Result{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE session_event SET undone_by = NULL WHERE `+sessionDeltas+` AND action_id = $3`,
		cid, *sessionID, actionID); err != nil {
		return cs.Result{}, err
	}
	return cs.Done(actionID), nil
}

// undoneWhole refuses a redo whose undo did not take back the whole of a counted value (house decision #132): the
// undo was held at a limit (Vigour at its max) or passed over (a deleted actor, a pool gone), so inverting what the
// undo wrote would not put back what the action did, and a later undo of the action would take back what it never
// gave. The counted writes of the action and of its undo, summed by value, must cancel.
func undoneWhole(ctx context.Context, tx core.Conn, cid, sessionID, actionID string, undid []eventlog.Written) error {
	rows, err := tx.Query(ctx, `SELECT payload FROM session_event WHERE `+sessionDeltas+` AND action_id = $3`, cid, sessionID, actionID)
	if err != nil {
		return err
	}
	payloads, err := pgx.CollectRows(rows, pgx.RowTo[[]byte])
	if err != nil {
		return err
	}
	net := map[engine.DeltaTarget]float64{}
	add := func(w eventlog.Written) {
		if t := w.Target; t.Resource != "" || t.Pool != "" || t.Clock != "" {
			before, _ := w.Before.(float64)
			after, _ := w.After.(float64)
			net[t] += after - before
		}
	}
	for _, p := range payloads {
		w, err := eventlog.Parse(p)
		if err != nil {
			return err
		}
		add(w)
	}
	for _, w := range undid {
		add(w)
	}
	for t, n := range net {
		if n != 0 {
			return cs.Fail("redoClamped", eventlog.About(eventlog.Written{Target: t}))
		}
	}
	return nil
}

// mayTakeBack is the author check Undo, TURN BACK and Redo share: without a GM every seat takes back its own steps and
// the owner any step. A guest has no user to match, so none.
func mayTakeBack(ctx context.Context, tx core.Conn, c cs.Ctx, sessionID, actionID string) error {
	var author *string
	if err := tx.QueryRow(ctx, `SELECT seat_user_id FROM session_event WHERE `+sessionDeltas+` AND action_id = $3 LIMIT 1`,
		c.CampaignID, sessionID, actionID).Scan(&author); err != nil {
		return err
	}
	if !c.HasGM() && c.Seat.Kind != cs.SeatAdmin && !view.IsOwner(c) && (c.UserID == nil || author == nil || *author != *c.UserID) {
		return cs.Fail("undoOthers")
	}
	return nil
}

// laterAsk is what laterFirst looks for: a live action of the session logged after the event `since` (not actionID
// itself) that wrote one of the set values in logged; code is the refusal that names it.
type laterAsk struct {
	cid, sessionID, actionID, since string
	logged                          []eventlog.Written
	code                            string
}

// laterFirst refuses when a later live action wrote one of the values this one set (house decision #131), naming the
// value and that action, so the GM undoes it first, as Auspex's "Undo X first". Counted values (a resource, a pool, a
// clock, a condition's count) are left out: their inverse is a change, which keeps a later one's effect.
func laterFirst(ctx context.Context, tx core.Conn, ask laterAsk) error {
	targets := []string{}
	// A condition is a row: a later row of the same condition on the same actor is the same value too (an add after an
	// undone add makes a new row, which a redo would double).
	condActors, condIDs := []string{}, []string{}
	for _, w := range ask.logged {
		t := w.Target
		if t.Resource != "" || t.Pool != "" || t.Clock != "" || t.Entry != "" || (t.Condition != "" && w.Kind == "add") {
			continue
		}
		b, err := json.Marshal(t)
		if err != nil {
			return err
		}
		targets = append(targets, string(b))
		if t.Condition != "" {
			for _, row := range []any{w.Before, w.After} {
				if r, isRow := row.(map[string]any); isRow {
					if id, ok := r["conditionId"].(string); ok {
						condActors, condIDs = append(condActors, t.ActorID), append(condIDs, id)
					}
				}
			}
		}
	}
	if len(targets) == 0 {
		return nil
	}
	var blocker string
	var payload []byte
	err := tx.QueryRow(ctx, `SELECT e.action_id::text, e.payload FROM session_event e
		WHERE e.campaign_id = $1 AND e.session_id = $2 AND e.type = 'delta' AND e.undone_by IS NULL AND e.action_id <> $3
		AND (e.created_at, e.id) > (SELECT created_at, id FROM session_event WHERE id = $4)
		AND (e.payload->'target' IN (SELECT t::jsonb FROM unnest($5::text[]) t)
			OR (e.payload->'target'->>'actorId', coalesce(e.payload->'after'->>'conditionId', e.payload->'before'->>'conditionId'))
				IN (SELECT * FROM unnest($6::text[], $7::text[])))
		ORDER BY e.created_at, e.id LIMIT 1`, ask.cid, ask.sessionID, ask.actionID, ask.since, targets, condActors, condIDs).
		Scan(&blocker, &payload)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return laterRefusal(ask.code, blocker, payload)
}

// laterRefusal is the refusal naming the later live action `blocker` and the write of it (payload) that stands in the
// way, so the GM undoes that first.
func laterRefusal(code, blocker string, payload []byte) error {
	w, err := eventlog.Parse(payload)
	if err != nil {
		return err
	}
	params := eventlog.About(w)
	params["actionId"] = blocker
	out := cs.Fail(code, params)
	about, err := eventlog.LogWrite(w)
	if err != nil {
		return err
	}
	out.Write = &about
	return out
}

// spawnedHere reads the spawn event of an action (house decision #238) and keeps the creatures that are still in the
// room; the ones already gone (a temporary creature after the fight) are passed over. None when it spawned nothing.
func spawnedHere(ctx context.Context, tx core.Conn, cid, sessionID, actionID string) ([]string, error) {
	var payload []byte
	err := tx.QueryRow(ctx, `SELECT payload FROM session_event WHERE campaign_id = $1 AND session_id = $2 AND type = 'spawn'
		AND action_id = $3 LIMIT 1`, cid, sessionID, actionID).Scan(&payload)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	_, ids, err := eventlog.ReadSpawn(payload)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `SELECT id::text FROM actor WHERE campaign_id = $1 AND id::text = ANY($2::text[])`, cid, ids)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// laterUses refuses when a later live action of the session involves one of these creatures (house decision #238): it
// wrote to one, a turn step or a runner or a follow names it, an item row belongs to it, or its strike was the creature's.
// Nothing is removed under a later step; the GM undoes that first.
func laterUses(ctx context.Context, tx core.Conn, cid, sessionID, actionID string, ids []string) error {
	var blocker string
	var payload []byte
	err := tx.QueryRow(ctx, `SELECT e.action_id::text, e.payload FROM session_event e
		WHERE e.campaign_id = $1 AND e.session_id = $2 AND e.type = 'delta' AND e.undone_by IS NULL AND e.action_id <> $3
		AND (e.created_at, e.id) > (SELECT created_at, id FROM session_event WHERE campaign_id = $1 AND action_id = $3
			ORDER BY created_at DESC, id DESC LIMIT 1)
		AND (e.payload->'target'->>'actorId' = ANY($4::text[])
			OR e.payload->'before' ?| $4::text[] OR e.payload->'after' ?| $4::text[] -- a bare id, or a list of them
			OR e.payload->'before'->>'actorId' = ANY($4::text[]) OR e.payload->'after'->>'actorId' = ANY($4::text[])
			OR EXISTS (SELECT 1 FROM session_event s WHERE s.campaign_id = $1 AND s.action_id = e.action_id AND s.type = 'strike'
				AND s.payload->>'attackerId' = ANY($4::text[])))
		ORDER BY e.created_at, e.id LIMIT 1`, cid, sessionID, actionID, ids).Scan(&blocker, &payload)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return laterRefusal("undoLaterFirst", blocker, payload)
}

// undoAction takes back one logged action of the running session, its writes in reverse order, and records the undo.
func undoAction(ctx context.Context, tx core.Conn, c cs.Ctx, sessionID, actionID string) error {
	cid := c.CampaignID
	if err := mayTakeBack(ctx, tx, c, sessionID, actionID); err != nil {
		return err
	}
	rules, err := compiled.Load(ctx, tx, cid)
	if err != nil {
		return err
	}
	if rules == nil {
		return cs.Fail("noRuleset")
	}
	rows, err := tx.Query(ctx, `SELECT id::text, payload FROM session_event WHERE `+sessionDeltas+` AND action_id = $3
		ORDER BY created_at DESC, id DESC`, cid, sessionID, actionID)
	if err != nil {
		return err
	}
	type row struct {
		ID      string
		Payload []byte
	}
	read, err := pgx.CollectRows(rows, pgx.RowToStructByPos[row])
	if err != nil {
		return err
	}
	logged := make([]eventlog.Written, len(read))
	for i, r := range read {
		if logged[i], err = eventlog.Parse(r.Payload); err != nil {
			return err
		}
	}
	// The creatures it added go (house decision #238): their own starting writes are not inverted.
	spawned, err := spawnedHere(ctx, tx, cid, sessionID, actionID)
	if err != nil {
		return err
	}
	if len(spawned) > 0 {
		if err := laterUses(ctx, tx, cid, sessionID, actionID, spawned); err != nil {
			return err
		}
		logged = slices.DeleteFunc(logged, func(w eventlog.Written) bool { return slices.Contains(spawned, w.Target.ActorID) })
	}
	if len(read) > 0 {
		if err := laterFirst(ctx, tx, laterAsk{cid: cid, sessionID: sessionID, actionID: actionID, since: read[0].ID,
			logged: logged, code: "undoLaterFirst"}); err != nil {
			return err
		}
	}
	written, passed, err := takeBack(ctx, tx, c, rules, logged)
	if err != nil {
		return err
	}
	// A request this action approved is waiting again (house decision #119); a redo approves it again.
	reopened, err := request.Reopen(ctx, tx, cid, actionID)
	if err != nil {
		return err
	}
	for _, id := range spawned {
		if err := encounter.RemoveActor(ctx, tx, c, id, true); err != nil {
			return err
		}
		if _, err := actor.Delete(ctx, tx, c, cs.Action{"type": "actor.delete", "id": id}); err != nil {
			return err
		}
	}
	payload, err := json.Marshal(undoEvent{Undone: actionID, Deltas: written, Skipped: passed, Reopened: reopened, Removed: spawned})
	if err != nil {
		return err
	}
	var eventID string
	if err := tx.QueryRow(ctx, `INSERT INTO session_event (campaign_id, session_id, type, action_id, seat_user_id, payload)
		VALUES ($1, $2, 'undo', $3, $4, $5) RETURNING id::text`, cid, sessionID, core.NewUUID(), c.UserID, payload).Scan(&eventID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE session_event SET undone_by = $4 WHERE `+sessionDeltas+` AND action_id = $3`,
		cid, sessionID, actionID, eventID)
	return err
}

// takeBack writes the inverse of each logged write, in the order given, and says what it wrote and passed over. Undo
// gives it an action's writes newest first; Redo gives it an undo's writes, oldest first.
func takeBack(ctx context.Context, tx core.Conn, c cs.Ctx, rules *engine.CompiledRuleset, writes []eventlog.Written) (_ []eventlog.Written, _ []skipped, err error) {
	cid := c.CampaignID
	written := []eventlog.Written{}
	passed := []skipped{}
	var at eventlog.Written
	// A refusal is about the write it stopped at: the table cuts it to what the seat sees (house decision #131).
	defer func() {
		var refusal *cs.Error
		if errors.As(err, &refusal) && refusal.Write == nil {
			if about, failed := eventlog.LogWrite(at); failed == nil {
				refusal.Write = &about
			}
		}
	}()
	for _, logged := range writes {
		at = logged
		t := logged.Target
		if t.Item != "" || t.Build != "" || t.Award != "" {
			// An item row (house decision #95), a saved build's documents (#63) and an XP award (#233) are set whole,
			// undone only while they hold what the step left. A deleted actor's item, build or award is passed over, as its
			// fields are. A row never changes holder, so either side of the write names it.
			owner := t.Build
			if t.Build == "" {
				for _, v := range []any{logged.After, logged.Before} {
					if row, isRow := v.(map[string]any); isRow {
						owner, _ = row["actorId"].(string)
						break
					}
				}
			}
			if owner != "" {
				var here bool
				if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM actor WHERE id::text = $1 AND campaign_id = $2)`,
					owner, cid).Scan(&here); err != nil {
					return nil, nil, err
				}
				if !here {
					passed = append(passed, skipped{ActorID: owner, Reason: "deleted"})
					continue
				}
			}
			current, err := actor.ReadTarget(ctx, tx, cid, t, "")
			if err != nil {
				return nil, nil, err
			}
			inverse, refused := eventlog.Invert(logged, current)
			if refused != nil {
				return nil, nil, refused
			}
			w, err := actor.WriteDelta(ctx, tx, actor.Write{CampaignID: cid, Delta: *inverse})
			if err != nil {
				return nil, nil, err
			}
			written = append(written, w)
			continue
		}
		if t.Codex != "" {
			// A codex field a GIVE cleared (issue #228): set back through codex.save while it holds what the step left;
			// a deleted entry is passed over.
			current, err := codex.FieldValue(ctx, tx, cid, t.Codex, t.Field)
			var refusal *cs.Error
			if errors.As(err, &refusal) && refusal.Code == "entryNotFound" {
				passed = append(passed, skipped{EntryID: t.Codex, Reason: "deleted"})
				continue
			}
			if err != nil {
				return nil, nil, err
			}
			inverse, refused := eventlog.Invert(logged, current)
			if refused != nil {
				return nil, nil, refused
			}
			w, err := codex.SetField(ctx, tx, c, t.Codex, t.Field, inverse.Value)
			if err != nil {
				return nil, nil, err
			}
			written = append(written, w)
			continue
		}
		if t.Follow != "" {
			// Whom a codex entry follows (house decision #229): set back while it holds what the step left; a deleted entry
			// is passed over, and so is a character deleted since: one the step left it following (its delete left the
			// entry following nobody), or one it would follow again, which SetFollow writes as nobody.
			current, err := codex.Follows(ctx, tx, cid, t.Follow)
			var refusal *cs.Error
			if errors.As(err, &refusal) && refusal.Code == "entryNotFound" {
				passed = append(passed, skipped{EntryID: t.Follow, Reason: "deleted"})
				continue
			}
			if err != nil {
				return nil, nil, err
			}
			if left, _ := logged.After.(string); left != "" && current == nil {
				var here bool
				if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM actor WHERE id::text = $1 AND campaign_id = $2)`,
					left, cid).Scan(&here); err != nil {
					return nil, nil, err
				}
				if !here {
					passed = append(passed, skipped{ActorID: left, Reason: "deleted"})
					continue
				}
			}
			inverse, refused := eventlog.Invert(logged, current)
			if refused != nil {
				return nil, nil, refused
			}
			w, err := codex.SetFollow(ctx, tx, cid, t.Follow, inverse.Value)
			if err != nil {
				return nil, nil, err
			}
			if gone, _ := inverse.Value.(string); gone != "" && w.After == nil {
				passed = append(passed, skipped{ActorID: gone, Reason: "deleted"})
			}
			written = append(written, w)
			continue
		}
		if t.Combatant != "" {
			// Who runs an ally (house decision #230): set back while it holds what the step left. A combatant out of the
			// fight, or a runner deleted since, is passed over.
			current, err := encounter.Controller(ctx, tx, cid, t.Combatant)
			if named, ok := logged.After.(string); ok && err == nil && current == nil {
				// The runner the step named is gone (ON DELETE SET NULL cleared it): nothing to take back.
				var here bool
				if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM actor WHERE id = $1 AND campaign_id = $2)`,
					named, cid).Scan(&here); err != nil {
					return nil, nil, err
				}
				if !here {
					passed = append(passed, skipped{ActorID: named, Reason: "deleted"})
					continue
				}
			}
			if err == nil {
				inverse, refused := eventlog.Invert(logged, current)
				if refused != nil {
					return nil, nil, refused
				}
				var w eventlog.Written
				if w, err = encounter.SetController(ctx, tx, cid, t.Combatant, inverse.Value); err == nil {
					written = append(written, w)
					continue
				}
			}
			var refusal *cs.Error
			if !errors.As(err, &refusal) || (refusal.Code != "notInFight" && refusal.Code != "characterNotFound") {
				return nil, nil, err
			}
			passed = append(passed, skipped{Reason: "deleted"})
			continue
		}
		if t.Clock != "" {
			w, skip, err := undoClock(ctx, tx, cid, logged)
			if err != nil {
				return nil, nil, err
			}
			if skip != nil {
				passed = append(passed, *skip)
			}
			if w != nil {
				written = append(written, *w)
			}
			continue
		}
		if t.Entry != "" {
			// An entry the action made (house decision #97) goes as codex.delete takes one; one already deleted is passed
			// over. The log is newest first, so the entries inside a made one go before it.
			_, err := codex.Delete(ctx, tx, c, cs.Action{"type": "codex.delete", "id": t.Entry})
			var refusal *cs.Error
			switch {
			case errors.As(err, &refusal) && refusal.Code == "entryNotFound":
				passed = append(passed, skipped{EntryID: t.Entry, Reason: "deleted"})
			case err != nil:
				return nil, nil, err
			default:
				written = append(written, eventlog.Written{Target: t, Kind: "create", Before: true, After: nil})
			}
			continue
		}
		// Read again for every step: an inverse can move another actor's bounds (a level back down lowers the max).
		actorRows, err := actor.LoadRows(ctx, tx, cid)
		if err != nil {
			return nil, nil, err
		}
		campaign, err := actor.LoadCampaign(ctx, tx, cid, rules)
		if err != nil {
			return nil, nil, err
		}
		built, err := actor.Build(rules, actorRows, campaign)
		if err != nil {
			return nil, nil, err
		}
		if t.Test != "" {
			return nil, nil, cs.Fail("cantUndoKind")
		}
		if t.Turn != "" {
			w, skip, err := undoTurn(ctx, tx, cid, logged)
			if err != nil {
				return nil, nil, err
			}
			if skip != nil {
				passed = append(passed, *skip)
			}
			if w != nil {
				written = append(written, *w)
			}
			continue
		}
		if t.Pool != "" {
			// Counted like a resource. Its bounds are read again: party.characters may have moved since.
			inverse, refused := eventlog.Invert(logged, nil)
			if refused != nil || inverse == nil {
				if refused != nil {
					return nil, nil, refused
				}
				continue
			}
			pool, declared, err := actor.BuildPool(rules, t.Pool, nil, actor.CountCharacters(actorRows), campaign)
			if err != nil {
				return nil, nil, err
			}
			if !declared {
				passed = append(passed, skipped{Pool: t.Pool, Reason: "gone"})
				continue
			}
			w, err := actor.WriteDelta(ctx, tx, actor.Write{CampaignID: cid, Delta: *inverse, Bounds: &pool.Bounds, PoolScope: pool.Scope})
			if err != nil {
				return nil, nil, err
			}
			written = append(written, w)
			continue
		}
		b, ok := built[t.ActorID]
		if !ok {
			// A deleted actor can't be brought back, so its steps are skipped and noted; the GM moves past them.
			passed = append(passed, skipped{ActorID: t.ActorID, Reason: "deleted"})
			continue
		}
		fieldType := ""
		if t.Field != "" {
			fieldType = actor.FieldTypeOf(rules, b, t.Field, logged.Before, logged.After)
		}
		var current any
		if t.Resource == "" {
			if current, err = actor.ReadTarget(ctx, tx, cid, t, fieldType); err != nil {
				return nil, nil, err
			}
		}
		inverse, refused := eventlog.Invert(logged, current)
		if refused != nil {
			return nil, nil, refused
		}
		if inverse == nil {
			continue
		}
		write := actor.Write{CampaignID: cid, Delta: *inverse, FieldType: fieldType}
		if bounds, bounded := b.Bounds[t.Resource]; t.Resource != "" && bounded {
			write.Bounds = &bounds
		}
		w, err := actor.WriteDelta(ctx, tx, write)
		if err != nil {
			return nil, nil, err
		}
		written = append(written, w)
	}
	return written, passed, nil
}

// A clock tick is counted like a resource: undo ticks back the change that was made, and a deleted clock is passed over.
func undoClock(ctx context.Context, tx core.Conn, cid string, logged eventlog.Written) (*eventlog.Written, *skipped, error) {
	inverse, refused := eventlog.Invert(logged, nil)
	if refused != nil || inverse == nil {
		return nil, nil, nilIfNone(refused)
	}
	w, err := clock.TickBy(ctx, tx, cid, logged.Target.Clock, int(inverse.Value.(float64)))
	var refusal *cs.Error
	if errors.As(err, &refusal) && refusal.Code == "clockNotFound" {
		return nil, &skipped{Reason: "deleted"}, nil
	}
	return &w, nil, err
}

// A refusal as an error, keeping a nil one nil (a nil *coreschema.Error is not a nil error).
func nilIfNone(refused *cs.Error) error {
	if refused == nil {
		return nil
	}
	return refused
}

// The round and the turn belong to the running encounter. Once it has ended there is nothing to put back.
//
// ponytail: a step of an earlier encounter of this session is compared with the running one by value only
func undoTurn(ctx context.Context, tx core.Conn, cid string, logged eventlog.Written) (*eventlog.Written, *skipped, error) {
	key := logged.Target.Turn
	e, err := turn.Active(ctx, tx, cid)
	if err != nil {
		return nil, nil, err
	}
	if e == nil {
		return nil, &skipped{Turn: key, Reason: "ended"}, nil
	}
	order := func() ([]string, error) {
		t, err := turn.Load(ctx, tx, cid)
		if err != nil || t == nil {
			return nil, err
		}
		return t.Order, nil
	}
	// Someone who left the fight since has no flag to compare: the list is read without them.
	if key == turn.Done || key == turn.Held || key == turn.Barred {
		here, err := order()
		if err != nil {
			return nil, nil, err
		}
		present := func(v any) any {
			list, isList := v.([]any)
			if !isList {
				return v
			}
			out := []any{}
			for _, id := range list {
				if s, ok := id.(string); ok && slices.Contains(here, s) {
					out = append(out, id)
				}
			}
			return out
		}
		logged.Before, logged.After = present(logged.Before), present(logged.After)
	}
	current, err := turn.Read(ctx, tx, cid, key)
	if err != nil {
		return nil, nil, err
	}
	inverse, refused := eventlog.Invert(logged, current)
	if refused != nil || inverse == nil {
		return nil, nil, nilIfNone(refused)
	}
	// The holder it would hand the turn back to has left the fight since: nothing to put back, the rest still reverts.
	if back, isID := inverse.Value.(string); (key == turn.CurrentID || key == turn.FirstID) && isID {
		here, err := order()
		if err != nil {
			return nil, nil, err
		}
		if !slices.Contains(here, back) {
			return nil, &skipped{Turn: key, Reason: "gone"}, nil
		}
	}
	w, err := actor.WriteDelta(ctx, tx, actor.Write{CampaignID: cid, Delta: *inverse})
	return &w, nil, err
}
