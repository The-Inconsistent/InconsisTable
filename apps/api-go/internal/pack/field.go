package pack

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
)

// A codex entry's stat block (house decision #231): the pack entry its kind's `follow.stats` field names, fielded by
// actor.spawn's fromEntry and served by the rules route's follower to the seat holding the character it follows. The
// entry is read here by SQL, scoped to the room, because internal/codex imports this package.

// fielded is one of the room's codex entries with what fielding it reads.
type fielded struct {
	ID, Title string
	Fields    map[string]any
	Follows   *string
	// Follow is its kind's declaration; nil when the kind has none.
	Follow *engine.CodexFollow
	// Entity and Key are the pack entry its stats field names: "" when the kind names no stats field, Key "" when the
	// entry's field is empty.
	Entity, Key string
}

// fieldedOf reads one of this campaign's codex entries; nil for an id of no entry of the room.
func fieldedOf(ctx context.Context, conn core.Conn, campaignID string, rules *engine.Ruleset, id string) (*fielded, error) {
	f := fielded{ID: id}
	var kind string
	err := conn.QueryRow(ctx, `SELECT kind, title, fields, follows_actor_id::text FROM codex_entry WHERE id = $1 AND campaign_id = $2`,
		id, campaignID).Scan(&kind, &f.Title, &f.Fields, &f.Follows)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if rules != nil && rules.Codex != nil {
		k := rules.Codex.Kinds[kind]
		if f.Follow = k.Follow; f.Follow != nil && f.Follow.Stats != "" {
			f.Entity = k.Fields[f.Follow.Stats].Entity
			f.Key, _ = f.Fields[f.Follow.Stats].(string)
		}
	}
	return &f, nil
}

// fieldFrom is the codex entry actor.spawn fields and the pack version holding its stat block, found as the rules route
// finds a ref for this seat (house decision #71), so what a codex card opens is what is fielded.
func fieldFrom(ctx context.Context, conn core.Conn, c cs.Ctx, rules *engine.Ruleset, id string) (*fielded, string, error) {
	f, err := fieldedOf(ctx, conn, c.CampaignID, rules, id)
	switch {
	case err != nil:
		return nil, "", err
	case f == nil:
		return nil, "", cs.Fail("entryNotFound")
	case f.Entity == "":
		return nil, "", cs.Fail("fieldNotDeclared", cs.Params{"entry": f.Title})
	case f.Key == "":
		return nil, "", cs.Fail("fieldNoStats", cs.Params{"entry": f.Title})
	}
	served, err := ReadRules(ctx, conn, c, RulesQuery{Type: f.Entity, Keys: []string{f.Key}, Limit: 1})
	if err != nil {
		return nil, "", err
	}
	if len(served.Entries) == 0 {
		return nil, "", cs.Fail("entryNotInPack")
	}
	return f, served.Entries[0].VersionID, nil
}
