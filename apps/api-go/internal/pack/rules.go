package pack

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/actor"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/schema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
)

// The page of entries GET /api/campaigns/{id}/rules answers.
const (
	maxRulesPage     = 500
	defaultRulesPage = 200
	maxRulesKeys     = 50
)

var rulesQuery = schema.Object(
	schema.Opt("type", schema.String().Min(1).Max(64)),
	schema.Opt("q", schema.String().Min(1).Max(100)),
	// key finds the entry a codex ref field names (house decision #71); given more than once, every entry named, so a
	// creature's weapons are one read.
	schema.Opt("key", schema.Array(schema.String().Min(1).Max(120)).Max(maxRulesKeys)),
	// follower finds the stat block of a codex entry that follows a character (house decision #231).
	schema.Opt("follower", schema.UUID()),
	// ally finds what an ally's strikes read of its own lists, for the player who runs it (house decision #245).
	schema.Opt("ally", schema.UUID()),
	schema.Def("limit", schema.Int().Min(1).Max(maxRulesPage), float64(defaultRulesPage)),
	schema.Def("offset", schema.Int().Min(0), float64(0)),
)

// RulesQuery is the filter and page of a rules read.
type RulesQuery struct {
	Type, Q, Follower, Ally string
	Keys                    []string
	Limit, Offset           int
}

// parseRulesQuery reads the query string the way z.coerce.number() did: a number written in text is a number.
func parseRulesQuery(r *http.Request) (RulesQuery, error) {
	raw := map[string]any{}
	q := r.URL.Query()
	for _, key := range []string{"type", "q", "follower", "ally"} {
		if q.Has(key) {
			raw[key] = q.Get(key)
		}
	}
	if q.Has("key") {
		keys := []any{}
		for _, key := range q["key"] {
			keys = append(keys, key)
		}
		raw["key"] = keys
	}
	for _, key := range []string{"limit", "offset"} {
		if !q.Has(key) {
			continue
		}
		text := strings.TrimSpace(q.Get(key))
		if n, err := strconv.ParseFloat(text, 64); err == nil || text == "" {
			raw[key] = n
		} else {
			raw[key] = q.Get(key)
		}
	}
	out, issues := schema.Parse(rulesQuery, raw)
	if len(issues) > 0 {
		return RulesQuery{}, core.Refuse(http.StatusBadRequest, "badRequest", cs.Params{"detail": schema.Prettify(issues)})
	}
	parsed := out.(map[string]any)
	result := RulesQuery{Limit: int(parsed["limit"].(float64)), Offset: int(parsed["offset"].(float64))}
	result.Type, _ = parsed["type"].(string)
	result.Q, _ = parsed["q"].(string)
	keys, _ := parsed["key"].([]any)
	for _, key := range keys {
		result.Keys = append(result.Keys, key.(string))
	}
	result.Follower, _ = parsed["follower"].(string)
	result.Ally, _ = parsed["ally"].(string)
	if result.Follower != "" && result.Ally != "" {
		return RulesQuery{}, core.Refuse(http.StatusBadRequest, "badRequest", cs.Params{"detail": "follower or ally, not both"})
	}
	return result, nil
}

// likePattern: `%` and `_` in a search are text, not wildcards.
func likePattern(q string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
}

type rulesPack struct {
	ID   string  `json:"id"`
	Slug string  `json:"slug"`
	Name *string `json:"name"`
	// Own says the GM writes its entries at the table (creature.save, house decision #241).
	Own         bool    `json:"own"`
	Version     string  `json:"version"`
	License     string  `json:"license"`
	Attribution *string `json:"attribution"`
}

type rulesEntry struct {
	// VersionID is its pack version, for a caller in the api (house decision #231); never sent.
	VersionID  string         `json:"-"`
	Pack       string         `json:"pack"`
	Key        string         `json:"key"`
	Type       string         `json:"type"`
	Name       string         `json:"name"`
	Level      *int           `json:"level"`
	Tags       []string       `json:"tags"`
	Cite       *string        `json:"cite"`
	Visibility string         `json:"visibility"`
	Body       map[string]any `json:"body"`
	// Effects is what an actor that chose the entry gets in its numbers; [] when none.
	Effects json.RawMessage `json:"effects"`
	// Record is the ledger builder's catalogue record, keys in order (house decision #62); null when none.
	Record json.RawMessage `json:"record"`
}

type rulesRuleset struct {
	VersionID string         `json:"versionId"`
	Slug      string         `json:"slug"`
	Version   string         `json:"version"`
	Manifest  map[string]any `json:"manifest"`
}

// rulesWorld is the room's World as its seats read it (house decision #65): the theme as stored.
type rulesWorld struct {
	VersionID string          `json:"versionId"`
	Slug      string          `json:"slug"`
	Version   string          `json:"version"`
	Name      string          `json:"name"`
	Theme     json.RawMessage `json:"theme"`
	// Handouts is the World's handout layouts and their names (house decision #72); null when it brings none.
	Handouts json.RawMessage `json:"handouts"`
	// Terms is the World's words for the app's terms (issue #159); null when it brings none.
	Terms json.RawMessage `json:"terms"`
}

// Rules is what a seat may read of the room's rules.
type Rules struct {
	Ruleset *rulesRuleset `json:"ruleset"`
	// World is the pinned World while it is served (actor.ServedWorld), else nil.
	World   *rulesWorld  `json:"world"`
	Packs   []rulesPack  `json:"packs"`
	Entries []rulesEntry `json:"entries"`
	Total   int          `json:"total"`
}

// ReadRules is the pinned ruleset's manifest and the entries of the attached packs, both filtered for the seat. The only
// door to pack content (CLAUDE.md, principle 4):
//   - the caller is a seat of this room (resolved by the route; this takes its Ctx);
//   - a `gm` entry goes to the combat side only (the Seat view module), `party` and `public` to every seat;
//   - a pack taken down by an admin is served to nobody;
//   - a `private` pack is served only while its owner is a GM of this room;
//   - the pinned World only while it is not taken down and its owner runs this room (actor.ServedWorld);
//   - the one exception (house decision #231, the owner's of 2026-12-09): `follower` names a codex entry that follows a
//     character, and the seat holding that character is served the entry's stat block whatever its visibility. The
//     side that reads GM notes is served it as any entry; any other seat nothing, so no seat learns what a `gm` field
//     names;
//   - and one more (house decision #245): `ally` names an actor, and the seat whose character runs it (#230) is served,
//     whatever their visibility, the entries its strikes' list means name, by the keys its own lists hold. The side
//     that reads GM notes is served the same as any entries; any other seat nothing.
func ReadRules(ctx context.Context, conn core.Conn, c cs.Ctx, query RulesQuery) (*Rules, error) {
	out := &Rules{Packs: []rulesPack{}, Entries: []rulesEntry{}}
	var versionID, slug, version string
	var manifestRaw []byte
	var rules *engine.Ruleset
	err := conn.QueryRow(ctx, `SELECT ruleset_version.id::text, ruleset.slug, ruleset_version.version, ruleset_version.manifest
		FROM campaign JOIN ruleset_version ON ruleset_version.id = campaign.ruleset_version_id
		JOIN ruleset ON ruleset.id = ruleset_version.ruleset_id WHERE campaign.id = $1`, c.CampaignID).
		Scan(&versionID, &slug, &version, &manifestRaw)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if err == nil {
		var doc any
		if err := json.Unmarshal(manifestRaw, &doc); err != nil {
			return nil, err
		}
		manifest, problems := engine.ValidateRuleset(doc)
		if len(problems) > 0 {
			return nil, fmt.Errorf("pinned ruleset %s no longer validates", versionID)
		}
		// The options the seat's own actors were spawned with, which its sheet names (house decision #245).
		rows, err := conn.Query(ctx, `SELECT unnest(spawn_options) FROM actor WHERE campaign_id = $1 AND id = ANY($2::uuid[])`,
			c.CampaignID, view.HeldBy(c))
		if err != nil {
			return nil, err
		}
		heldOptions, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return nil, err
		}
		out.Ruleset = &rulesRuleset{versionID, slug, version, view.SeatManifest(manifest.Normalized, c, heldOptions...)}
		rules = manifest
	}

	// Every seat of the room reads the World alike, the table screen included: it holds only a look.
	var w rulesWorld
	err = conn.QueryRow(ctx, `SELECT world_version.id::text, world.slug, world_version.version, world_version.document->>'name',
			world_version.document->'theme', coalesce(world_version.document->'handouts', 'null'),
			coalesce(world_version.document->'terms', 'null')
		FROM campaign JOIN world_version ON world_version.id = campaign.world_version_id
		JOIN world ON world.id = world_version.world_id WHERE campaign.id = $1 AND `+actor.ServedWorld("$1"), c.CampaignID).
		Scan(&w.VersionID, &w.Slug, &w.Version, &w.Name, &w.Theme, &w.Handouts, &w.Terms)
	switch {
	case err == nil:
		out.World = &w
	case !errors.Is(err, pgx.ErrNoRows):
		return nil, err
	}

	// A seat that may read nothing of an own pack is not told of it (house decision #241); a stat block it holds is still
	// found below.
	rows, err := conn.Query(ctx, `SELECT pack_version.id::text, pack.slug, pack_version.name, pack_version.own, pack_version.version,
			pack.license, pack.attribution, NOT pack_version.own OR 'gm' = ANY($2) OR EXISTS (
				SELECT 1 FROM pack_entry WHERE pack_version_id = pack_version.id AND visibility = ANY($2))
		FROM campaign_pack JOIN pack_version ON pack_version.id = campaign_pack.pack_version_id
		JOIN pack ON pack.id = pack_version.pack_id WHERE `+actor.ServedPacks("$1")+` ORDER BY pack.slug ASC`, c.CampaignID, view.ReadableEntryVisibilities(c))
	if err != nil {
		return nil, err
	}
	versionIDs := []string{}
	slugOf := map[string]string{}
	for rows.Next() {
		var p rulesPack
		var told bool
		if err := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.Own, &p.Version, &p.License, &p.Attribution, &told); err != nil {
			rows.Close()
			return nil, err
		}
		versionIDs = append(versionIDs, p.ID)
		slugOf[p.ID] = p.Slug
		if told {
			out.Packs = append(out.Packs, p)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(versionIDs) == 0 {
		return out, nil
	}

	where := `pack_entry.pack_version_id = ANY($1::uuid[]) AND pack_entry.visibility = ANY($2)`
	args := []any{versionIDs, view.ReadableEntryVisibilities(c)}
	if query.Follower != "" {
		f, err := fieldedOf(ctx, conn, c.CampaignID, rules, query.Follower)
		if err != nil {
			return nil, err
		}
		holder := f != nil && f.Follows != nil && slices.Contains(view.HeldBy(c), *f.Follows)
		if f == nil || f.Key == "" || (!holder && !view.SightOf(c).Secrets) {
			return out, nil
		}
		query.Type, query.Keys = f.Entity, []string{f.Key}
		if holder {
			args[1] = []string{"public", "party", "gm"}
		}
	}
	if query.Ally != "" {
		types, keys, runs, err := allyMeans(ctx, conn, c, rules, query.Ally)
		if err != nil {
			return nil, err
		}
		if len(keys) == 0 || (!runs && !view.SightOf(c).Secrets) {
			return out, nil
		}
		// The caller's type, q and key narrow these pairs below, never widen them.
		args = append(args, types, keys)
		where += fmt.Sprintf(" AND (pack_entry.type, pack_entry.key) IN (SELECT * FROM unnest($%d::text[], $%d::text[]))",
			len(args)-1, len(args))
		if runs {
			args[1] = []string{"public", "party", "gm"}
		}
	}
	if query.Type != "" {
		args = append(args, query.Type)
		where += fmt.Sprintf(" AND pack_entry.type = $%d", len(args))
	}
	if query.Q != "" {
		args = append(args, likePattern(query.Q))
		where += fmt.Sprintf(" AND pack_entry.name ILIKE $%d", len(args))
	}
	if len(query.Keys) > 0 {
		args = append(args, query.Keys)
		where += fmt.Sprintf(" AND pack_entry.key = ANY($%d)", len(args))
	}
	if err := conn.QueryRow(ctx, `SELECT count(*)::int FROM pack_entry WHERE `+where, args...).Scan(&out.Total); err != nil {
		return nil, err
	}
	args = append(args, query.Limit, query.Offset)
	entries, err := conn.Query(ctx, `SELECT pack_version_id::text, key, type, name, level, tags, cite, visibility, body, effects, record FROM pack_entry
		WHERE `+where+fmt.Sprintf(` ORDER BY type ASC, pack_version_id ASC, ordinal ASC, key ASC LIMIT $%d OFFSET $%d`, len(args)-1, len(args)), args...)
	if err != nil {
		return nil, err
	}
	defer entries.Close()
	for entries.Next() {
		var e rulesEntry
		var packVersion string
		var level *int32
		var body, record []byte
		if err := entries.Scan(&packVersion, &e.Key, &e.Type, &e.Name, &level, &e.Tags, &e.Cite, &e.Visibility, &body, &e.Effects, &record); err != nil {
			return nil, err
		}
		e.VersionID, e.Pack = packVersion, slugOf[packVersion]
		if level != nil {
			l := int(*level)
			e.Level = &l
		}
		if err := json.Unmarshal(body, &e.Body); err != nil {
			return nil, err
		}
		e.Record = record
		out.Entries = append(out.Entries, e)
	}
	return out, entries.Err()
}

// allyMeans is what the actor's strikes read of its own lists (house decision #245): each (entry type, key) pair a
// `list` means of a strike for its type names in a field it holds, and whether this seat holds the character that runs
// it in the running fight (house decision #230). Nothing for an actor of another room.
func allyMeans(ctx context.Context, conn core.Conn, c cs.Ctx, rules *engine.Ruleset, actorID string) (types, keys []string, runs bool, err error) {
	if rules == nil {
		return nil, nil, false, nil
	}
	var entity string
	var controller *string
	err = conn.QueryRow(ctx, `SELECT a.entity_type, (SELECT cb.controller_actor_id::text FROM combatant cb
			JOIN encounter e ON e.id = cb.encounter_id WHERE cb.actor_id = a.id AND e.campaign_id = a.campaign_id AND e.active
			LIMIT 1)
		FROM actor a WHERE a.id = $1 AND a.campaign_id = $2`, actorID, c.CampaignID).Scan(&entity, &controller)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, false, nil
	}
	if err != nil {
		return nil, nil, false, err
	}
	// The entry types each of the actor's fields names, for the strikes its type takes.
	named := map[string][]string{}
	for _, s := range rules.Strikes {
		if s.Entities != nil && !slices.Contains(*s.Entities, entity) {
			continue
		}
		for _, m := range s.Means {
			if m.From == "list" && !slices.Contains(named[m.Field], m.Entry) {
				named[m.Field] = append(named[m.Field], m.Entry)
			}
		}
	}
	rows, err := conn.Query(ctx, `SELECT f.field_id, f.text_value FROM actor_field f JOIN actor a ON a.id = f.actor_id
		WHERE a.id = $1 AND a.campaign_id = $2 AND f.text_value IS NOT NULL`, actorID, c.CampaignID)
	if err != nil {
		return nil, nil, false, err
	}
	var field, value string
	if _, err := pgx.ForEachRow(rows, []any{&field, &value}, func() error {
		for _, entry := range named[field] {
			types, keys = append(types, entry), append(keys, value)
		}
		return nil
	}); err != nil {
		return nil, nil, false, err
	}
	return types, keys, controller != nil && slices.Contains(view.HeldBy(c), *controller), nil
}

// Rules is GET /api/campaigns/{id}/rules: the room's pinned ruleset and attached pack entries, filtered for the
// caller's seat. No seat, no rules.
func (s *Service) Rules(_ http.ResponseWriter, r *http.Request) (any, error) {
	id, err := core.Parse(cs.CampaignID, r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	resolved, err := s.Auth.ResolveCtx(r.Context(), id.(string), core.CookieHeader(r))
	if err != nil {
		return nil, err
	}
	if resolved == nil {
		return nil, core.Refuse(http.StatusUnauthorized, "unauthorized")
	}
	query, err := parseRulesQuery(r)
	if err != nil {
		return nil, err
	}
	return ReadRules(r.Context(), s.DB, resolved.Ctx, query)
}
