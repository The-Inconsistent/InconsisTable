package codex

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/encounter"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset/compiled"
)

// A codex entry given to a character as a follower, and taken back (house decision #229; the source app's GIVE and
// TAKE BACK of a Codex NPC, rules-flow §11.208, which work as an item's, §11.112-114).

// following is one of this campaign's entries with what a follow reads: its kind, its title, whom it follows and its
// fields (for the kind's category, house decision #231).
type following struct {
	Kind, Title string
	Follows     *string
	Fields      map[string]any
}

func followOf(ctx context.Context, tx core.Conn, campaignID, id string) (*following, error) {
	var f following
	err := tx.QueryRow(ctx, `SELECT kind, title, follows_actor_id::text, fields FROM codex_entry WHERE id = $1 AND campaign_id = $2`,
		id, campaignID).Scan(&f.Kind, &f.Title, &f.Follows, &f.Fields)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, cs.Fail("entryNotFound")
	}
	return &f, err
}

// Follow is codex.follow: while a session runs, an entry of a kind the ruleset declares `follow` on, following nobody,
// follows a party character of this room. One logged step, so Undo takes it back.
func Follow(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	cid, id := c.CampaignID, a.Str("id")
	session, err := eventlog.RunningSessionID(ctx, tx, cid)
	if err != nil {
		return cs.Result{}, err
	}
	if session == nil {
		return cs.Result{}, cs.Fail("noSessionRunning")
	}
	e, err := followOf(ctx, tx, cid, id)
	if err != nil {
		return cs.Result{}, err
	}
	rules, err := compiled.Load(ctx, tx, cid)
	if err != nil {
		return cs.Result{}, err
	}
	if rules == nil || rules.Ruleset.Codex == nil || rules.Ruleset.Codex.Kinds[e.Kind].Follow == nil {
		return cs.Result{}, cs.Fail("followNotDeclared", cs.Params{"entry": e.Title})
	}
	// The kind's category may keep this entry from being given (house decision #231).
	if !rules.Ruleset.Codex.Kinds[e.Kind].Follow.Allowed("give", e.Fields) {
		return cs.Result{}, cs.Fail("followNotAllowed", cs.Params{"entry": e.Title})
	}
	if e.Follows != nil {
		return cs.Result{}, cs.Fail("entryFollows", cs.Params{"entry": e.Title})
	}
	var party bool
	err = tx.QueryRow(ctx, `SELECT kind IN ('pc', 'companion') FROM actor WHERE id = $1 AND campaign_id = $2`, a.Str("actorId"), cid).
		Scan(&party)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !party) {
		return cs.Result{}, cs.Fail("characterNotFound")
	}
	if err != nil {
		return cs.Result{}, err
	}
	return logFollow(ctx, tx, c, id, a.Str("actorId"))
}

// Unfollow is codex.unfollow: the entry follows nobody again. Any time, a session running or not.
func Unfollow(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	e, err := followOf(ctx, tx, c.CampaignID, a.Str("id"))
	if err != nil {
		return cs.Result{}, err
	}
	if e.Follows == nil {
		return cs.Result{}, cs.Fail("entryNotFollowing", cs.Params{"entry": e.Title})
	}
	w, err := SetFollow(ctx, tx, c.CampaignID, a.Str("id"), nil)
	if err != nil {
		return cs.Result{}, err
	}
	// Its ally that character runs in the running fight goes back to the GM, still an ally, in the same step (house
	// decision #231; Auspex: "TAKE BACK ends the follow; its row reverts to GM control and stays an ally").
	rows, err := tx.Query(ctx, `SELECT c.id::text FROM combatant c JOIN encounter e ON e.id = c.encounter_id
		JOIN actor a ON a.id = c.actor_id
		WHERE e.campaign_id = $1 AND e.active AND a.codex_entry_id = $2 AND c.controller_actor_id = $3`, c.CampaignID, a.Str("id"), *e.Follows)
	if err != nil {
		return cs.Result{}, err
	}
	allies, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return cs.Result{}, err
	}
	written := []eventlog.Written{w}
	for _, ally := range allies {
		w, err := encounter.SetController(ctx, tx, c.CampaignID, ally, nil)
		if err != nil {
			return cs.Result{}, err
		}
		written = append(written, w)
	}
	return record(ctx, tx, c, written)
}

// logFollow sets whom the entry follows and logs it as one action, whose id it answers.
func logFollow(ctx context.Context, tx core.Conn, c cs.Ctx, entryID string, actorID any) (cs.Result, error) {
	w, err := SetFollow(ctx, tx, c.CampaignID, entryID, actorID)
	if err != nil {
		return cs.Result{}, err
	}
	return record(ctx, tx, c, []eventlog.Written{w})
}

// record logs what a follow step wrote as one action, whose id it answers.
func record(ctx context.Context, tx core.Conn, c cs.Ctx, written []eventlog.Written) (cs.Result, error) {
	id := core.NewUUID()
	logged, err := eventlog.Record(ctx, tx, c, id, written)
	if err != nil || !logged {
		return cs.Done(""), err
	}
	return cs.Done(id), nil
}

// Follows is whom one of this campaign's entries follows now (an actor id, or nil); entryNotFound for an entry it does
// not hold.
func Follows(ctx context.Context, tx core.Conn, campaignID, entryID string) (any, error) {
	e, err := followOf(ctx, tx, campaignID, entryID)
	if err != nil || e.Follows == nil {
		return nil, err
	}
	return *e.Follows, nil
}

// SetFollow sets whom an entry of this campaign follows (an actor id, or nil for nobody) and says what it changed, as
// the log keeps it. An actor no longer in the campaign (deleted since a step Undo or Redo puts back) is nobody, so the
// write never names a row that is gone.
func SetFollow(ctx context.Context, tx core.Conn, campaignID, entryID string, actorID any) (eventlog.Written, error) {
	before, err := Follows(ctx, tx, campaignID, entryID)
	if err != nil {
		return eventlog.Written{}, err
	}
	var after *string
	if err := tx.QueryRow(ctx, `UPDATE codex_entry SET follows_actor_id = (SELECT id FROM actor WHERE id::text = $3 AND campaign_id = $2)
		WHERE id = $1 AND campaign_id = $2 RETURNING follows_actor_id::text`, entryID, campaignID, actorID).Scan(&after); err != nil {
		return eventlog.Written{}, err
	}
	w := eventlog.Written{Target: engine.DeltaTarget{Follow: entryID}, Kind: "set", Before: before}
	if after != nil {
		w.After = *after
	}
	return w, nil
}
