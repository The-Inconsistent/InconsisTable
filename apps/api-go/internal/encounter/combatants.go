package encounter

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset/compiled"
)

// The tracker's rows (apps/api/src/encounter/encounter.combatants.ts).

// Ranked is one combatant as the tracker orders it.
type Ranked struct {
	ID, ActorID     string
	InitiativeScore *int
	Ord             int
}

// ordered is the combatants of one encounter in turn order.
func ordered(ctx context.Context, conn core.Conn, encounterID string) ([]Ranked, error) {
	rows, err := conn.Query(ctx, `SELECT id::text, actor_id::text, initiative_score, ord FROM combatant WHERE encounter_id = $1
		ORDER BY ord, id`, encounterID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Ranked, error) {
		var c Ranked
		return c, r.Scan(&c.ID, &c.ActorID, &c.InitiativeScore, &c.Ord)
	})
}

// renumber writes `ord` 0..n-1 in the order given.
func renumber(ctx context.Context, tx core.Conn, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `UPDATE combatant c SET ord = u.n::int - 1
		FROM unnest($1::uuid[]) WITH ORDINALITY AS u(v, n) WHERE c.id = u.v`, ids)
	return err
}

// rerank ranks the whole encounter again by initiative (those without one last) and numbers it.
func rerank(ctx context.Context, tx core.Conn, encounterID string) error {
	rows, err := ordered(ctx, tx, encounterID)
	if err != nil {
		return err
	}
	return renumber(ctx, tx, RankIDs(rows))
}

// SideFor is the side an actor joins (house decision #60). With a sides order a given side must be one of the manifest's;
// none given, the actor joins the side that lists its entity type, and one on no side is refused by name. With any other
// order the side must be party, foe or other.
func SideFor(rules *engine.CompiledRuleset, given, entity, name string) (string, error) {
	var init *engine.Initiative
	if rules != nil {
		init = rules.Ruleset.Initiative
	}
	if init == nil || init.Strategy != "sides" {
		if !slices.Contains([]string{"party", "foe", "other"}, given) {
			return "", cs.Fail("badInput", cs.Params{"detail": "side is party, foe or other"})
		}
		return given, nil
	}
	if given != "" {
		if !slices.ContainsFunc(init.Sides, func(s engine.Side) bool { return s.ID == given }) {
			return "", cs.Fail("badInput", cs.Params{"detail": `"` + given + `" is not a side of this game`})
		}
		return given, nil
	}
	for _, s := range init.Sides {
		if s.Entities != nil && slices.Contains(*s.Entities, entity) {
			return s.ID, nil
		}
	}
	return "", cs.Fail("wrongState", cs.Params{"detail": name + " is on no side"})
}

// AddCombatants puts actors of this campaign into an encounter. The caller has checked the encounter is the campaign's;
// the actors are looked up here against campaignID, never trusted from the client. side is "" to let a sides order place
// each actor by its entity type. An ally joins shown in full whatever visibility says (house decision #228). controllerID
// is "" for none, else the character whose player runs every one of them, each of which must join as an ally (#230).
func AddCombatants(ctx context.Context, tx core.Conn, campaignID, encounterID string, actorIDs []string, side, visibility, controllerID string) error {
	wanted := []string{}
	for _, id := range actorIDs {
		if !slices.Contains(wanted, id) {
			wanted = append(wanted, id)
		}
	}
	rows, err := tx.Query(ctx, `SELECT a.id::text, a.name, coalesce(a.entity_type, ''), a.kind, e.kind, e.title, e.fields
		FROM actor a LEFT JOIN codex_entry e ON e.id = a.codex_entry_id WHERE a.campaign_id = $1 AND a.id = ANY($2::uuid[])`, campaignID, wanted)
	if err != nil {
		return err
	}
	type found struct {
		id, name, entity, kind string
		entry                  fieldedEntry
	}
	actors, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (found, error) {
		var f found
		return f, r.Scan(&f.id, &f.name, &f.entity, &f.kind, &f.entry.kind, &f.entry.title, &f.entry.fields)
	})
	if err != nil {
		return err
	}
	if len(actors) != len(wanted) {
		return cs.Fail("characterNotFound")
	}
	present, err := ordered(ctx, tx, encounterID)
	if err != nil {
		return err
	}
	next := 0
	for _, c := range present {
		next = max(next, c.Ord+1)
	}
	for _, a := range actors {
		if slices.ContainsFunc(present, func(c Ranked) bool { return c.ActorID == a.id }) {
			return cs.Fail("alreadyInFight", cs.Params{"name": a.name})
		}
	}
	rules, err := compiled.Load(ctx, tx, campaignID)
	if err != nil {
		return err
	}
	party := partyOf(rules)
	sides, shown := map[string]string{}, map[string]string{}
	for _, a := range actors {
		if sides[a.id], err = SideFor(rules, side, a.entity, a.name); err != nil {
			return err
		}
		shown[a.id] = visibility
		ally := cs.IsAlly(party, sides[a.id], a.kind)
		if ally {
			shown[a.id] = "full"
		}
		if controllerID != "" && !ally {
			return cs.Fail("notAnAlly")
		}
		// One fielded from a codex entry fights as a foe, and is run by a player, only as its kind's category allows
		// (house decision #231).
		if sides[a.id] != party && !a.entry.allowed(rules, "foe") {
			return cs.Fail("entryNotFoe", cs.Params{"entry": *a.entry.title})
		}
		if controllerID != "" && !a.entry.allowed(rules, "playerRuns") {
			return cs.Fail("entryGMRuns", cs.Params{"entry": *a.entry.title})
		}
	}
	var controller *string
	if controllerID != "" {
		if err := checkController(ctx, tx, campaignID, controllerID); err != nil {
			return err
		}
		controller = &controllerID
	}
	for i, actorID := range wanted {
		if _, err := tx.Exec(ctx, `INSERT INTO combatant (encounter_id, actor_id, side, visibility, ord, controller_actor_id)
			VALUES ($1, $2, $3, $4, $5, $6)`, encounterID, actorID, sides[actorID], shown[actorID], next+i, controller); err != nil {
			return err
		}
	}
	return rerank(ctx, tx, encounterID)
}

// fieldedEntry is the codex entry an actor was fielded from (house decision #231): every part nil when none.
type fieldedEntry struct {
	kind, title *string
	fields      map[string]any
}

// allowed says whether the entry's value is in its kind's category list; an actor fielded from no entry, or a kind with
// no category, is unrestricted.
func (e fieldedEntry) allowed(rules *engine.CompiledRuleset, list string) bool {
	if e.kind == nil || rules == nil || rules.Ruleset.Codex == nil {
		return true
	}
	return rules.Ruleset.Codex.Kinds[*e.kind].Follow.Allowed(list, e.fields)
}

// checkController refuses a runner that is not a character of the party in this campaign (house decision #230); it
// need not be in the fight.
func checkController(ctx context.Context, conn core.Conn, campaignID, actorID string) error {
	var found bool
	if err := conn.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM actor WHERE id = $1 AND campaign_id = $2 AND kind = ANY($3))`,
		actorID, campaignID, cs.PartyKinds).Scan(&found); err != nil {
		return err
	}
	if !found {
		return cs.Fail("characterNotFound")
	}
	return nil
}

// Controller is who runs a combatant of the campaign's running encounter now: the character's id, nil for the GM;
// notInFight when it is not one.
func Controller(ctx context.Context, conn core.Conn, campaignID, combatantID string) (any, error) {
	var controller *string
	err := conn.QueryRow(ctx, `SELECT c.controller_actor_id::text FROM combatant c JOIN encounter e ON e.id = c.encounter_id
		WHERE c.id = $1 AND e.campaign_id = $2 AND e.active`, combatantID, campaignID).Scan(&controller)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, cs.Fail("notInFight")
	}
	if err != nil || controller == nil {
		return nil, err
	}
	return *controller, nil
}

// SetController names the character whose player runs an ally, or the GM (actorID nil), and says what it changed as
// the log keeps it: encounter.setController, and its Undo and Redo (house decision #230). The ally's pending asks are
// deleted, as Auspex's clearAllySpends does: they were asked by whoever ran it before.
func SetController(ctx context.Context, tx core.Conn, campaignID, combatantID string, actorID any) (eventlog.Written, error) {
	var side, kind, actorOf string
	var before *string
	err := tx.QueryRow(ctx, `SELECT c.side, a.kind, a.id::text, c.controller_actor_id::text FROM combatant c
		JOIN actor a ON a.id = c.actor_id JOIN encounter e ON e.id = c.encounter_id
		WHERE c.id = $1 AND e.campaign_id = $2 AND e.active`, combatantID, campaignID).Scan(&side, &kind, &actorOf, &before)
	if errors.Is(err, pgx.ErrNoRows) {
		return eventlog.Written{}, cs.Fail("notInFight")
	}
	if err != nil {
		return eventlog.Written{}, err
	}
	rules, err := compiled.Load(ctx, tx, campaignID)
	if err != nil {
		return eventlog.Written{}, err
	}
	if !cs.IsAlly(partyOf(rules), side, kind) {
		return eventlog.Written{}, cs.Fail("notAnAlly")
	}
	var after *string
	if id, named := actorID.(string); named {
		if err := checkController(ctx, tx, campaignID, id); err != nil {
			return eventlog.Written{}, err
		}
		after = &id
	}
	w := eventlog.Written{Target: engine.DeltaTarget{Combatant: combatantID}, Kind: "set"}
	if before != nil {
		w.Before = *before
	}
	if after != nil {
		w.After = *after
	}
	if eventlog.SameValue(w.Before, w.After) {
		return w, nil // nothing changes, so nobody's ask is cleared
	}
	if _, err := tx.Exec(ctx, `UPDATE combatant SET controller_actor_id = $1 WHERE id = $2`, after, combatantID); err != nil {
		return eventlog.Written{}, err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM spend_request WHERE campaign_id = $1 AND actor_id = $2 AND status = 'pending'`,
		campaignID, actorOf); err != nil {
		return eventlog.Written{}, err
	}
	return w, nil
}

// setController is encounter.setController: one logged step, so Undo and Redo take it back (house decision #230).
func setController(ctx context.Context, tx core.Conn, c cs.Ctx, combatantID string, actorID any) (cs.Result, error) {
	w, err := SetController(ctx, tx, c.CampaignID, combatantID, actorID)
	if err != nil {
		return cs.Result{}, err
	}
	// The GM hands a player only an ally its entry's category lets a player run (house decision #231). Checked here, not
	// in SetController, so Undo and Redo put back what was, as they do a runner.
	if _, named := actorID.(string); named {
		var e fieldedEntry
		if err := tx.QueryRow(ctx, `SELECT e.kind, e.title, e.fields FROM combatant c JOIN actor a ON a.id = c.actor_id
			LEFT JOIN codex_entry e ON e.id = a.codex_entry_id WHERE c.id = $1`, combatantID).Scan(&e.kind, &e.title, &e.fields); err != nil {
			return cs.Result{}, err
		}
		rules, err := compiled.Load(ctx, tx, c.CampaignID)
		if err != nil {
			return cs.Result{}, err
		}
		if !e.allowed(rules, "playerRuns") {
			return cs.Result{}, cs.Fail("entryGMRuns", cs.Params{"entry": *e.title})
		}
	}
	actionID := core.NewUUID()
	logged, err := eventlog.Record(ctx, tx, c, actionID, []eventlog.Written{w})
	if err != nil || !logged {
		return cs.Done(""), err
	}
	return cs.Done(actionID), nil
}

// partyOf is the room's party side (house decision #228); a room without a ruleset reads as one without an order.
func partyOf(rules *engine.CompiledRuleset) string {
	var init *engine.Initiative
	if rules != nil {
		init = rules.Ruleset.Initiative
	}
	return init.PartySide()
}

// setVisibility sets how the table sees a combatant; an ally is always shown in full (house decision #228).
func setVisibility(ctx context.Context, tx core.Conn, campaignID, id, visibility string) (cs.Result, error) {
	if visibility != "full" {
		var side, kind string
		err := tx.QueryRow(ctx, `SELECT c.side, a.kind FROM combatant c JOIN actor a ON a.id = c.actor_id
			JOIN encounter e ON e.id = c.encounter_id WHERE c.id = $1 AND e.campaign_id = $2 AND e.active`, id, campaignID).Scan(&side, &kind)
		if errors.Is(err, pgx.ErrNoRows) {
			return cs.Result{}, cs.Fail("notInFight")
		}
		if err != nil {
			return cs.Result{}, err
		}
		rules, err := compiled.Load(ctx, tx, campaignID)
		if err != nil {
			return cs.Result{}, err
		}
		if cs.IsAlly(partyOf(rules), side, kind) {
			return cs.Result{}, cs.Fail("allyShown")
		}
	}
	return setColumn(ctx, tx, campaignID, id, `UPDATE combatant SET visibility = $1 WHERE id = $2`, visibility)
}

// ownCombatant is one combatant of the campaign's running encounter, or a refusal: its id and its encounter's.
func ownCombatant(ctx context.Context, conn core.Conn, campaignID, id string) (string, error) {
	var encounterID string
	err := conn.QueryRow(ctx, `SELECT c.encounter_id::text FROM combatant c JOIN encounter e ON e.id = c.encounter_id
		WHERE c.id = $1 AND e.campaign_id = $2 AND e.active`, id, campaignID).Scan(&encounterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", cs.Fail("notInFight")
	}
	return encounterID, err
}
