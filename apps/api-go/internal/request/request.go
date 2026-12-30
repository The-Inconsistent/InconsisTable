// Package request holds spend requests: a player asks to spend from a resource they cannot change themselves, and the
// GM side approves or denies (docs/p2-plan.md group C, house decision #43). Approval spends through the same pipeline a
// GM's resource delta uses, so it is clamped (CLAUDE.md, principle 6), logged and undoable.
package request

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/actor"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
)

// MaxPending is how many requests one character may have waiting (house decision #169), unless the ruleset's requests.max says (house decision #84).
const MaxPending = 5

// answersKept is how many of a player's latest answers the snapshot carries, and for how long.
const (
	answersKept = 10
	answersFor  = 10 * time.Minute
)

// Load is the campaign's pending requests, oldest first, whole. The Seat view decides what each seat gets.
func Load(ctx context.Context, conn core.Conn, campaignID string) ([]cs.SpendRequest, error) {
	rows, err := conn.Query(ctx, `SELECT id::text, user_id, actor_id::text, resource_id, amount, spend_id, inputs, note, created_at,
			acquire_type, acquire_key, acquire_host, coalesce((SELECT e.name FROM campaign_pack
				JOIN pack_entry e ON e.pack_version_id = campaign_pack.pack_version_id
				JOIN pack_version ON pack_version.id = e.pack_version_id JOIN pack ON pack.id = pack_version.pack_id
				WHERE e.type = spend_request.acquire_type AND e.key = spend_request.acquire_key AND `+actor.ServedPacks("$1")+`
				ORDER BY pack.slug LIMIT 1), acquire_key)
		FROM spend_request WHERE campaign_id = $1 AND status = 'pending' ORDER BY created_at, id`, campaignID)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (cs.SpendRequest, error) {
		var q cs.SpendRequest
		var at time.Time
		var acquireType, acquireKey, acquireHost, acquireName *string
		err := r.Scan(&q.ID, &q.UserID, &q.ActorID, &q.ResourceID, &q.Amount, &q.SpendID, &q.Inputs, &q.Note, &at,
			&acquireType, &acquireKey, &acquireHost, &acquireName)
		q.CreatedAt = core.ISOTime(at)
		if acquireKey != nil && acquireType != nil {
			ask := askOf(waiting{acquireType: *acquireType, acquireKey: *acquireKey, acquireHost: deref(acquireHost)})
			q.Acquire = &cs.RequestAcquire{Type: ask.Type, Entry: ask.Key, Name: deref(acquireName), To: ask.To, Line: ask.Line}
		}
		return q, err
	})
	if out == nil {
		out = []cs.SpendRequest{}
	}
	return out, err
}

// LoadAnswers is the recent approved and denied requests of the room, newest first, with their askers: the Seat view
// gives each player their own (with userId), so a phone can say what the GM answered.
func LoadAnswers(ctx context.Context, conn core.Conn, campaignID string) ([]cs.RequestAnswer, error) {
	rows, err := conn.Query(ctx, `SELECT id::text, user_id, actor_id::text, resource_id, amount, spend_id, status, reason
		FROM spend_request WHERE campaign_id = $1 AND status IN ('approved', 'denied') AND resolved_at > now() - $2::interval
		ORDER BY resolved_at DESC, id DESC LIMIT 100`, campaignID, answersFor.String())
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (cs.RequestAnswer, error) {
		var a cs.RequestAnswer
		return a, r.Scan(&a.ID, &a.UserID, &a.ActorID, &a.ResourceID, &a.Amount, &a.SpendID, &a.Status, &a.Reason)
	})
	if out == nil {
		out = []cs.RequestAnswer{}
	}
	return out, err
}

// Send is request.send: a resource the seat may not change itself, on a character it holds, or a spend of the ruleset
// (house decision #84, sendSpend).
//
// ponytail: shared pools have storage now, but a request against one is the next step, so a request with no actor is
// refused; the table already allows a NULL actor_id for it. A room without a GM applies a request at once instead of queuing it.
func Send(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	actorID, resource := a.Str("actorId"), a.Str("resourceId")
	_, hasAmount := a["amount"]
	_, acquiring := a["acquire"].(map[string]any)
	// One form of three: a resource and an amount, a spend (house decision #84), or an acquisition (#102).
	spending, resourcing := a.Str("spendId") != "", resource != "" || hasAmount
	if forms := len(slices.DeleteFunc([]bool{spending, resourcing, acquiring}, func(b bool) bool { return !b })); forms != 1 ||
		resourcing && (resource == "" || !hasAmount) {
		return cs.Result{}, cs.Fail("requestKind")
	}
	if actorID == "" {
		return cs.Result{}, cs.Fail("requestNoPool")
	}
	if session, err := eventlog.RunningSessionID(ctx, tx, c.CampaignID); err != nil {
		return cs.Result{}, err
	} else if session == nil {
		return cs.Result{}, cs.Fail("noSessionRunning")
	}
	rc, err := ruleset.Open(ctx, tx, c)
	if err != nil {
		return cs.Result{}, err
	}
	max := MaxPending
	if r := rc.Compiled.Ruleset.Requests; r != nil {
		max = int(r.Max)
	}
	if spending {
		return sendSpend(ctx, tx, c, rc, a, max)
	}
	if acquiring {
		return sendAcquire(ctx, tx, c, a, max)
	}
	b, ok := rc.Built[actorID]
	if !ok {
		return cs.Result{}, cs.Fail("characterNotFound")
	}
	if !slices.Contains(heldBy(c), actorID) {
		return cs.Result{}, cs.Fail("notYourCharacter")
	}
	res, known := rc.Compiled.Resources[resource]
	if !known {
		return cs.Result{}, cs.Fail("noResourceHere", cs.Params{"resource": resource})
	}
	// Only an entity-scoped resource a player can see: a `gm` one is hidden from them, a gm or campaign pool is not theirs
	// to spend from (#43). A health track takes damage through its own op.
	if res.Def.Scope != "entity" || res.Def.Visibility == "gm" {
		return cs.Result{}, cs.Fail("requestNotAllowed")
	}
	if _, bounded := b.Bounds[resource]; !bounded {
		return cs.Result{}, cs.Fail("noResourceHere", cs.Params{"resource": resource})
	}
	for _, t := range rc.Compiled.Ruleset.Health.Tracks {
		if t.Resource == resource {
			return cs.Result{}, cs.Fail("hpThroughDamage")
		}
	}
	if dec, _ := engine.StepsFor(res.Def.EditableBy, false); dec {
		return cs.Result{}, cs.Fail("requestSpendYourself")
	}
	amount, _ := a["amount"].(float64)
	if !c.HasGM() {
		// Nobody answers a request without a GM, so the table does: the spend applies at once, through the same clamped,
		// logged path an approval takes, under the asker's name. Everything above has been checked as for a request.
		table := c
		table.Seat = cs.Seat{Kind: cs.SeatAdmin}
		actionID, err := spend(ctx, tx, table, actorID, resource, int(amount))
		return cs.Done(actionID), err
	}
	if err := underLimit(ctx, tx, c, actorID, max); err != nil {
		return cs.Result{}, err
	}
	var id string
	err = tx.QueryRow(ctx, `INSERT INTO spend_request (campaign_id, user_id, actor_id, resource_id, amount, note)
		VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text`,
		c.CampaignID, c.UserID, actorID, resource, int(amount), a.Str("note")).Scan(&id)
	return cs.Done(id), err
}

var heldBy = view.HeldBy

// underLimit refuses an ask for a character that already has max requests waiting: the limit is per character, as
// Auspex's is per Agent (house decision #169), so a user holding two characters may have max waiting on each.
func underLimit(ctx context.Context, tx core.Conn, c cs.Ctx, actorID string, max int) error {
	var waiting int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM spend_request WHERE campaign_id = $1 AND actor_id = $2 AND status = 'pending'`,
		c.CampaignID, actorID).Scan(&waiting); err != nil {
		return err
	}
	if waiting >= max {
		return cs.Fail("requestLimit")
	}
	return nil
}

// Cancel is request.cancel: the asker's own pending request (a guest's: one with no user on a character it holds). Another user's request is not found, not refused, so its
// existence is not confirmed.
func Cancel(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	id := a.Str("id")
	var status string
	// A member's request is theirs by user; a guest's has no user and is its seat's by the character it holds (#43).
	err := tx.QueryRow(ctx, `SELECT status FROM spend_request WHERE id = $1 AND campaign_id = $2 AND
			(user_id = $3 OR user_id IS NULL AND $3::text IS NULL AND actor_id::text = ANY($4)) FOR UPDATE`,
		id, c.CampaignID, c.UserID, heldBy(c)).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return cs.Result{}, cs.Fail("requestNotFound")
	}
	if err != nil {
		return cs.Result{}, err
	}
	if status != "pending" {
		return cs.Result{}, cs.Fail("requestAnswered")
	}
	_, err = tx.Exec(ctx, `UPDATE spend_request SET status = 'cancelled', resolved_at = now() WHERE id = $1`, id)
	return cs.Done(id), err
}

// CancelPending cancels every pending request of the room: the session they were asked in is over, so nobody is waiting
// on an answer.
func CancelPending(ctx context.Context, tx core.Conn, campaignID string) error {
	_, err := tx.Exec(ctx, `UPDATE spend_request SET status = 'cancelled', resolved_at = now()
		WHERE campaign_id = $1 AND status = 'pending'`, campaignID)
	return err
}

// waiting is one pending request: a resource and an amount, or a spend and its inputs.
type waiting struct {
	actorID, resource, spendID string
	// An acquisition (house decision #102): the entry asked for and its host.
	acquireType, acquireKey, acquireHost string
	amount                               int
	inputs                               map[string]any
}

// The pending request of this room, locked, or the refusal.
func pending(ctx context.Context, tx core.Conn, campaignID, id string) (waiting, error) {
	var status string
	var actor, resource, spend, acquireType, acquireKey, acquireHost *string
	var amount *int
	var w waiting
	err := tx.QueryRow(ctx, `SELECT status, actor_id::text, resource_id, amount, spend_id, inputs, acquire_type, acquire_key,
			acquire_host FROM spend_request WHERE id = $1 AND campaign_id = $2 FOR UPDATE`, id, campaignID).
		Scan(&status, &actor, &resource, &amount, &spend, &w.inputs, &acquireType, &acquireKey, &acquireHost)
	if errors.Is(err, pgx.ErrNoRows) {
		return w, cs.Fail("requestNotFound")
	}
	if err != nil {
		return w, err
	}
	if status != "pending" {
		return w, cs.Fail("requestAnswered")
	}
	for to, from := range map[*string]*string{&w.actorID: actor, &w.resource: resource, &w.spendID: spend,
		&w.acquireType: acquireType, &w.acquireKey: acquireKey, &w.acquireHost: acquireHost} {
		if from != nil {
			*to = *from
		}
	}
	if amount != nil {
		w.amount = *amount
	}
	return w, nil
}

// Approve is request.approve: -amount through the resource.capped adjust op and the actor pipeline, as a GM's own delta,
// so the server clamps it and the log keeps it for event.undo. A spend that no longer applies (the resource is gone,
// the character is deleted, a seat without the scope for it) refuses, and the request stays for the GM to deny.
func Approve(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	id := a.Str("id")
	w, err := pending(ctx, tx, c.CampaignID, id)
	if err != nil {
		return cs.Result{}, err
	}
	var actionID string
	switch {
	case w.acquireKey != "":
		ask := askOf(w)
		ask.Item, _ = a["item"].(map[string]any)
		actionID, err = callAcquire(ctx, tx, c, ask) // a Test call's id, not a logged action: nothing to reopen
	case a["item"] != nil:
		err = cs.Fail("badRequest", cs.Params{"detail": "only an acquisition's item can be changed"})
	case w.spendID != "":
		actionID, err = doSpend(ctx, tx, c, w.spendID, w.actorID, w.inputs)
	default:
		actionID, err = spend(ctx, tx, c, w.actorID, w.resource, w.amount)
	}
	if err != nil {
		return cs.Result{}, err
	}
	// The logged action Undo may take back (house decision #119); none for an acquisition, or a spend that changed
	// nothing (Apply answers "" when every delta is a no-op).
	var logged *string
	if w.acquireKey == "" && actionID != "" {
		logged = &actionID
	}
	_, err = tx.Exec(ctx, `UPDATE spend_request SET status = 'approved', resolved_at = now(), action_id = $2 WHERE id = $1`,
		id, logged)
	return cs.Done(actionID), err
}

// Reopen puts back to pending the request whose approval was the logged action actionID, which Undo has just taken back
// (#227, house decision #119): the cost is returned, so the GM side may answer the ask again. It answers the requests
// it reopened, which the undo keeps for a redo (Reapprove).
func Reopen(ctx context.Context, tx core.Conn, campaignID, actionID string) ([]string, error) {
	rows, err := tx.Query(ctx, `UPDATE spend_request SET status = 'pending', resolved_at = NULL, action_id = NULL
		WHERE campaign_id = $1 AND action_id = $2 AND status = 'approved' RETURNING id::text`, campaignID, actionID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// Reapprove is the redo of an undone approval (house decision #132): each request the undo reopened is approved again
// by the same logged action, while it is still waiting. One answered or withdrawn since refuses the redo, which would
// otherwise spend the cost twice.
func Reapprove(ctx context.Context, tx core.Conn, campaignID string, requestIDs []string, actionID string) error {
	for _, id := range requestIDs {
		tag, err := tx.Exec(ctx, `UPDATE spend_request SET status = 'approved', resolved_at = now(), action_id = $3
			WHERE campaign_id = $1 AND id = $2 AND status = 'pending'`, campaignID, id, actionID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return cs.Fail("requestAnsweredSince")
		}
	}
	return nil
}

// spend takes amount off the resource: the resource.capped adjust op and the actor pipeline, as a GM's own delta. It
// returns the logged action's id.
func spend(ctx context.Context, tx core.Conn, c cs.Ctx, actorID, resource string, amount int) (string, error) {
	rc, err := ruleset.Open(ctx, tx, c)
	if err != nil {
		return "", err
	}
	deltas, err := rc.Run(ctx, ruleset.Run{Primitive: "resource.capped", Op: "adjust", NoTurn: true,
		Input: map[string]any{"actorId": actorID, "resource": resource, "delta": float64(-amount)}})
	if err != nil {
		return "", err
	}
	return rc.Apply(ctx, deltas)
}

// Deny is request.deny, with the GM's reason if they gave one.
func Deny(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	id := a.Str("id")
	if _, err := pending(ctx, tx, c.CampaignID, id); err != nil {
		return cs.Result{}, err
	}
	_, err := tx.Exec(ctx, `UPDATE spend_request SET status = 'denied', reason = $2, resolved_at = now() WHERE id = $1`,
		id, a.Str("reason"))
	return cs.Done(id), err
}
