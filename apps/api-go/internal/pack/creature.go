package pack

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"
	"golang.org/x/text/unicode/norm"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/actor"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset/compiled"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/schema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
)

// creature.save and creature.delete (house decision #241): the GM writes a creature at the table into a pack of their
// own. Each builds the pack's next version from the one this room has attached, and puts it through the import and the
// attach any pack goes through, in the action's transaction.

const (
	maxOwnCreatures = 100
	maxEntryKey     = 80
	maxKeyName      = 40
	maxParam        = 200 // core-schema RefusalParamsSchema: the web drops every param when one is longer
	maxUsesNamed    = 5
)

// ownPack is the pack being written, as a document built from its base version.
type ownPack struct {
	cs.Ctx
	rules     *engine.Ruleset
	owner     string
	versionID string // of the ruleset the room pins
	doc       *exportedPack
	// held is the keys of the document's parts that an actor of the room holds: weapons are read from the pack by key, so
	// a creature on the table keeps its numbers only while its entry stays as it was.
	held map[string]bool
}

// openRoom reads the room and refuses a type that is no creature (entity, with the name it was sent under; "" asks
// nothing), then a caller who may not write a pack here: one who does not run the room (the rule a private pack
// follows), or may not import.
func openRoom(ctx context.Context, tx core.Conn, c cs.Ctx, entity, name string) (*ownPack, *exportedPack, error) {
	rules, err := compiled.Load(ctx, tx, c.CampaignID)
	if err != nil {
		return nil, nil, err
	}
	if rules == nil {
		return nil, nil, cs.Fail("noRuleset")
	}
	if entity != "" && !rules.Ruleset.IsCreature(entity) {
		return nil, nil, cs.Fail("notPlaceable", cs.Params{"name": name})
	}
	if !runsRoom(c) || c.UserID == nil {
		return nil, nil, cs.Fail("privatePackGmOnly")
	}
	if !c.Creator {
		return nil, nil, cs.Fail("importCreatorsOnly")
	}
	p := &ownPack{Ctx: c, rules: rules.Ruleset, owner: *c.UserID}
	// Before the base is read, so two rooms of one owner cannot build on the same version at once.
	if err := ruleset.LockImport(ctx, tx, p.owner); err != nil {
		return nil, nil, err
	}
	// The pack a room starts with: its own, for the ruleset it pins.
	fresh := &exportedPack{ID: "own-" + c.CampaignID, Own: true, License: "private", Sources: json.RawMessage("[]")}
	var room, version string
	var theirs bool
	err = tx.QueryRow(ctx, `SELECT campaign.name, v.id::text, v.version, r.slug, r.owner_user_id = $2 FROM campaign
		JOIN ruleset_version v ON v.id = campaign.ruleset_version_id JOIN ruleset r ON r.id = v.ruleset_id WHERE campaign.id = $1`,
		c.CampaignID, p.owner).Scan(&room, &p.versionID, &version, &fresh.Ruleset.ID, &theirs)
	if err != nil {
		return nil, nil, err
	}
	// A pack is written for a ruleset its owner imported (ImportTx); a room handed on keeps the first owner's.
	if !theirs {
		return nil, nil, cs.Fail("rulesetNotFound")
	}
	fresh.Ruleset.Range = "^" + version
	const suffix = ": own creatures"
	title := strings.TrimSpace(sliceUnits(room, 80-len(suffix))) + suffix
	fresh.Name = &title
	return p, fresh, nil
}

// load takes a stored version as the document to write.
func (p *ownPack) load(ctx context.Context, tx core.Conn, versionID string) error {
	doc, err := documentOf(ctx, tx, versionID)
	if err != nil {
		return err
	}
	p.doc = doc
	return p.readHeld(ctx, tx)
}

func (p *ownPack) readHeld(ctx context.Context, tx core.Conn) error {
	keys := []string{}
	for _, e := range p.doc.Entries {
		if p.isPart(e.Type) {
			keys = append(keys, e.Key)
		}
	}
	rows, err := tx.Query(ctx, `SELECT f.text_value FROM actor_field f JOIN actor ON actor.id = f.actor_id
			WHERE actor.campaign_id = $1 AND f.text_value = ANY($2)
		UNION SELECT i.entry_key FROM actor_item i JOIN actor ON actor.id = i.actor_id
			WHERE actor.campaign_id = $1 AND i.entry_key = ANY($2)`, p.CampaignID, keys)
	if err != nil {
		return err
	}
	held, err := pgx.CollectRows(rows, pgx.RowTo[string])
	p.held = map[string]bool{}
	for _, k := range held {
		p.held[k] = true
	}
	return err
}

// openStored is the pack a stored creature is edited or deleted in, and where the creature stands in it.
func openStored(ctx context.Context, tx core.Conn, c cs.Ctx, entity, name, slug, key string) (*ownPack, int, error) {
	p, _, err := openRoom(ctx, tx, c, entity, name)
	if err != nil {
		return nil, 0, err
	}
	version, err := p.attached(ctx, tx, `AND pack.slug = $3`, slug)
	if err != nil {
		return nil, 0, err
	}
	if version == "" {
		return nil, 0, cs.Fail("notOwnCreature")
	}
	if err := p.load(ctx, tx, version); err != nil {
		return nil, 0, err
	}
	at := slices.IndexFunc(p.doc.Entries, func(e exportedEntry) bool { return e.Key == key && (entity == "" || e.Type == entity) })
	if at < 0 {
		return nil, 0, cs.Fail("entryNotInPack")
	}
	return p, at, nil
}

// attached is the first version, by slug, of an own pack of the caller's that this room is served; "" when none.
func (p *ownPack) attached(ctx context.Context, tx core.Conn, and string, args ...any) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `SELECT pack_version.id::text FROM campaign_pack
		JOIN pack_version ON pack_version.id = campaign_pack.pack_version_id JOIN pack ON pack.id = pack_version.pack_id
		WHERE `+actor.ServedPacks("$1")+` AND pack_version.own AND pack.owner_user_id = $2 `+and+` ORDER BY pack.slug LIMIT 1`,
		append([]any{p.CampaignID, p.owner}, args...)...).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}

// openNew is the room's own private pack, for a creature that is new to it: the one attached, else the one this room
// had before it was taken off, else none yet. bumped is false for that last one, whose first version this is.
func openNew(ctx context.Context, tx core.Conn, c cs.Ctx, entity, name string) (p *ownPack, bumped bool, err error) {
	p, fresh, err := openRoom(ctx, tx, c, entity, name)
	if err != nil {
		return nil, false, err
	}
	version, err := p.attached(ctx, tx, `AND pack.license = 'private'`)
	if err != nil {
		return nil, false, err
	}
	if version == "" {
		err = tx.QueryRow(ctx, `SELECT v.id::text FROM pack_version v JOIN pack ON pack.id = v.pack_id
			WHERE pack.owner_user_id = $1 AND pack.slug = $2 ORDER BY v.created_at DESC, v.id DESC LIMIT 1`, p.owner, fresh.ID).Scan(&version)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, false, err
		}
	}
	if version == "" {
		fresh.Version, p.doc = "0.1.0", fresh
		return p, false, nil
	}
	if err := p.load(ctx, tx, version); err != nil {
		return nil, false, err
	}
	p.doc.Own = true
	return p, true, nil
}

// partsOf is the entity type each list field of an entity type declares as its parts, by field id.
func (p *ownPack) partsOf(entity string) map[string]string {
	out := map[string]string{}
	for _, e := range p.rules.Entities {
		for id, f := range e.Fields {
			if e.ID == entity && f.Parts != "" {
				out[id] = f.Parts
			}
		}
	}
	return out
}

func (p *ownPack) isPart(entity string) bool {
	return slices.ContainsFunc(p.rules.Entities, func(e engine.EntityType) bool {
		for _, f := range e.Fields {
			if f.Parts == entity {
				return true
			}
		}
		return false
	})
}

// named is the keys an entry's parts lists name.
func (p *ownPack) named(e exportedEntry) []string {
	keys := []string{}
	for field := range p.partsOf(e.Type) {
		list, _ := e.Body[field].([]any)
		for _, k := range list {
			if key, ok := k.(string); ok {
				keys = append(keys, key)
			}
		}
	}
	return keys
}

// prune drops the parts nothing needs any more: no entry of the pack names them and no actor of the room holds them.
// Only a part's own kind of key, "<creature>.<part>": an entry of that type the GM imported by itself stays.
func (p *ownPack) prune() {
	needed := maps.Clone(p.held)
	if needed == nil {
		needed = map[string]bool{}
	}
	for _, e := range p.doc.Entries {
		for _, k := range p.named(e) {
			needed[k] = true
		}
	}
	p.doc.Entries = slices.DeleteFunc(p.doc.Entries, func(e exportedEntry) bool { return p.isPart(e.Type) && strings.Contains(e.Key, ".") && !needed[e.Key] })
}

// SaveCreature is creature.save.
func SaveCreature(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	entity, name, key := a.Str("entity"), a.Str("name"), a.Str("key")
	var p *ownPack
	var err error
	at, bump, under := -1, true, "own-"
	if key != "" {
		p, at, err = openStored(ctx, tx, c, entity, name, a.Str("pack"), key)
		under = partPrefix(key)
	} else {
		p, bump, err = openNew(ctx, tx, c, entity, name)
	}
	if err != nil {
		return cs.Result{}, err
	}

	// The keys already in use: every entry the room is served, and the pack's own.
	taken, err := servedKeys(ctx, tx, c.CampaignID, under)
	if err != nil {
		return cs.Result{}, err
	}
	for _, e := range p.doc.Entries {
		taken[e.Key] = true
	}
	// A room without a GM has no seat that reads a gm entry: there everyone runs the creatures.
	creature := exportedEntry{Type: entity, Visibility: "gm"}
	if !c.HasGM() {
		creature.Visibility = "party"
	}
	if at >= 0 {
		creature = p.doc.Entries[at]
	} else {
		mine := 0
		for _, e := range p.doc.Entries {
			if p.rules.IsCreature(e.Type) {
				mine++
			}
		}
		if mine >= maxOwnCreatures {
			return cs.Result{}, cs.Fail("ownCreaturesFull", cs.Params{"max": strconv.Itoa(maxOwnCreatures)})
		}
		if copyOf, ok := a["copyOf"].(map[string]any); ok {
			if creature.Cite, err = citeOf(ctx, tx, c, entity, copyOf); err != nil {
				return cs.Result{}, err
			}
		}
		creature.Key = freeKey("own-", slugOf(name, "creature"), taken)
	}
	stored := p.named(creature)
	others := map[string]bool{}
	for i, e := range p.doc.Entries {
		if i != at {
			for _, k := range p.named(e) {
				others[k] = true
			}
		}
	}

	creature.Name, creature.Level, creature.Tags = name, nil, []string{}
	if level, ok := a["level"].(float64); ok {
		l := int(level)
		creature.Level = &l
	}
	for _, t := range listOf(a["tags"]) {
		creature.Tags = append(creature.Tags, t.(string))
	}
	body, _ := a["body"].(map[string]any)
	creature.Body = valuesOf(body)
	fields := p.partsOf(entity)
	sent, _ := a["parts"].(map[string]any)
	for _, field := range slices.Sorted(maps.Keys(body)) {
		if fields[field] != "" {
			return cs.Result{}, p.refused(entity, field, "body."+field+": this list is written from parts")
		}
	}
	for _, field := range slices.Sorted(maps.Keys(sent)) {
		if fields[field] == "" {
			return cs.Result{}, p.refused(entity, field, "parts."+field+": this field holds no parts")
		}
	}
	added := []exportedEntry{}
	used := map[string]bool{} // the stored parts already sent, in any of its lists
	for _, field := range slices.Sorted(maps.Keys(fields)) {
		keys := []any{}
		for _, x := range listOf(sent[field]) {
			in := x.(map[string]any)
			partName, _ := in["name"].(string)
			partKey, _ := in["key"].(string)
			values, _ := in["body"].(map[string]any)
			part := exportedEntry{Type: fields[field], Cite: creature.Cite, Visibility: creature.Visibility, Tags: []string{}}
			was := -1
			// A key this creature does not hold, or sent twice, is no part of it: what it carries is a part of its own.
			if slices.Contains(stored, partKey) && !used[partKey] {
				used[partKey] = true
				was = slices.IndexFunc(p.doc.Entries, func(e exportedEntry) bool { return e.Key == partKey && e.Type == part.Type })
			}
			if was >= 0 {
				part = p.doc.Entries[was]
			}
			before := engine.CanonicalJSON([]any{part.Name, part.Body})
			// ponytail: one level of parts; a part whose own type declares parts keeps that list as sent. Nest the action's
			// parts when a ruleset needs it.
			part.Name, part.Body = partName, valuesOf(values)
			same := string(before) == string(engine.CanonicalJSON([]any{part.Name, part.Body}))
			switch {
			case was >= 0 && (same || (!p.held[partKey] && !others[partKey])):
				p.doc.Entries[was] = part
			default:
				// New, or changed while a creature on the table (or another of the pack) reads the stored one: a key of its own.
				part.Key = freeKey(partPrefix(creature.Key), slugOf(partName, "part"), taken)
				added = append(added, part)
			}
			keys = append(keys, part.Key)
		}
		if len(keys) > 0 {
			creature.Body[field] = keys
		}
	}
	if at >= 0 {
		p.doc.Entries[at] = creature
	} else {
		p.doc.Entries = append(p.doc.Entries, creature)
	}
	p.doc.Entries = append(p.doc.Entries, added...)
	if err := p.write(ctx, tx, bump, creature.Key); err != nil {
		return cs.Result{}, err
	}
	return cs.Result{OK: true, Entry: &cs.EntryRef{Pack: p.doc.ID, Key: creature.Key}}, nil
}

// DeleteCreature is creature.delete: refused while the room's prep or codex names it. Creatures of it already on the
// table stay, with their parts.
func DeleteCreature(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	p, at, err := openStored(ctx, tx, c, "", "", a.Str("pack"), a.Str("key"))
	if err != nil {
		return cs.Result{}, err
	}
	creature := p.doc.Entries[at]
	if !p.rules.IsCreature(creature.Type) {
		return cs.Result{}, cs.Fail("notPlaceable", cs.Params{"name": creature.Name})
	}
	uses, err := p.uses(ctx, tx, creature)
	if err != nil {
		return cs.Result{}, err
	}
	if len(uses) > 0 {
		return cs.Result{}, cs.Fail("creatureInUse", cs.Params{"name": creature.Name, "where": sliceUnits(strings.Join(uses, ", "), maxParam)})
	}
	p.doc.Entries = slices.Delete(p.doc.Entries, at, at+1)
	return cs.Done(""), p.write(ctx, tx, true, "")
}

// uses is the titles of what names a creature in this room: a scene's prepared roster, by pack and key, and an entry's
// `ref` field of the creature's type, by key, unless another pack the room is served has that key too.
func (p *ownPack) uses(ctx context.Context, tx core.Conn, e exportedEntry) ([]string, error) {
	var elsewhere bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM campaign_pack JOIN pack_version ON pack_version.id = campaign_pack.pack_version_id
		JOIN pack ON pack.id = pack_version.pack_id JOIN pack_entry ON pack_entry.pack_version_id = pack_version.id
		WHERE `+actor.ServedPacks("$1")+` AND pack_entry.type = $2 AND pack_entry.key = $3
			AND NOT (pack.slug = $4 AND pack.owner_user_id = $5))`, p.CampaignID, e.Type, e.Key, p.doc.ID, p.owner).Scan(&elsewhere); err != nil {
		return nil, err
	}
	// The ref fields to look in, as parallel lists of kind and field.
	kinds, fields := []string{}, []string{}
	if p.rules.Codex != nil && !elsewhere {
		for kind, k := range p.rules.Codex.Kinds {
			for id, f := range k.Fields {
				if f.Type == "ref" && f.Entity == e.Type {
					kinds, fields = append(kinds, kind), append(fields, id)
				}
			}
		}
	}
	rows, err := tx.Query(ctx, `SELECT title FROM codex_entry WHERE campaign_id = $1 AND (
			prep->'roster' @> jsonb_build_array(jsonb_build_object('pack', $2::text, 'key', $3::text))
			OR EXISTS (SELECT 1 FROM unnest($4::text[], $5::text[]) AS f(kind, field)
				WHERE f.kind = codex_entry.kind AND codex_entry.fields->>f.field = $3::text))
		ORDER BY title, id LIMIT $6`, p.CampaignID, p.doc.ID, e.Key, kinds, fields, maxUsesNamed)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// write imports the document as the pack's next version, checked against the ruleset the room pins, and attaches it.
// saved is the key of the creature being saved, "" for a delete.
func (p *ownPack) write(ctx context.Context, tx core.Conn, bump bool, saved string) error {
	p.prune()
	if bump {
		p.doc.Version = nextPatch(p.doc.Version)
	}
	raw, err := json.Marshal(p.doc)
	if err != nil {
		return err
	}
	input, err := schema.DecodeJSON(raw) // a stored record keeps its keys' order
	if err != nil {
		return err
	}
	out, err := ImportTx(ctx, tx, p.owner, input, p.versionID)
	var refused *ruleset.Refused
	if errors.As(err, &refused) && len(refused.Problems) > 0 {
		return p.refusal(refused.Problems[0], saved)
	}
	if err != nil {
		return err
	}
	return Attach(ctx, tx, p.Ctx, out.VersionID)
}

// refusal says what the validator found: the field by its label, after the entry's name when it is on another entry than
// the creature being saved (a part, or one stored before the ruleset changed).
func (p *ownPack) refusal(problem engine.Problem, saved string) error {
	var i int
	if _, err := fmt.Sscanf(problem.Path, "entries[%d]", &i); err != nil || i >= len(p.doc.Entries) {
		return p.refused("", "", problem.Message)
	}
	e := p.doc.Entries[i]
	field, _ := strings.CutPrefix(problem.Path, fmt.Sprintf("entries[%d].body.", i))
	if field == problem.Path {
		field = ""
	}
	field, _, _ = strings.Cut(field, "[") // a list's item
	label := p.label(e.Type, field)
	if e.Key != saved {
		label = strings.TrimSuffix(e.Name+": "+label, ": ")
	}
	return cs.Fail("creatureRefused", cs.Params{"field": sliceUnits(label, maxParam), "detail": sliceUnits(problem.Message, maxParam)})
}

func (p *ownPack) refused(entity, field, detail string) error {
	return cs.Fail("creatureRefused", cs.Params{"field": sliceUnits(p.label(entity, field), maxParam), "detail": sliceUnits(detail, maxParam)})
}

// label is a field's label, or its id when the entity type has no such field.
func (p *ownPack) label(entity, field string) string {
	for _, e := range p.rules.Entities {
		if f, ok := e.Fields[field]; ok && e.ID == entity {
			return f.Label
		}
	}
	return field
}

// citeOf is the page of the entry a new creature is copied from, which this seat must be able to read.
func citeOf(ctx context.Context, tx core.Conn, c cs.Ctx, entity string, from map[string]any) (*string, error) {
	var cite *string
	err := tx.QueryRow(ctx, `SELECT pack_entry.cite FROM campaign_pack JOIN pack_version ON pack_version.id = campaign_pack.pack_version_id
		JOIN pack ON pack.id = pack_version.pack_id JOIN pack_entry ON pack_entry.pack_version_id = pack_version.id
		WHERE `+actor.ServedPacks("$1")+` AND pack.slug = $2 AND pack_entry.key = $3 AND pack_entry.type = $4 AND pack_entry.visibility = ANY($5)
		LIMIT 1`, c.CampaignID, from["pack"], from["key"], entity, view.ReadableEntryVisibilities(c)).Scan(&cite)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, cs.Fail("entryNotInPack")
	}
	return cite, err
}

// servedKeys is the keys under a prefix that the packs this room is served already use.
func servedKeys(ctx context.Context, tx core.Conn, campaignID, under string) (map[string]bool, error) {
	rows, err := tx.Query(ctx, `SELECT pack_entry.key FROM campaign_pack JOIN pack_version ON pack_version.id = campaign_pack.pack_version_id
		JOIN pack ON pack.id = pack_version.pack_id JOIN pack_entry ON pack_entry.pack_version_id = pack_version.id
		WHERE `+actor.ServedPacks("$1")+` AND starts_with(pack_entry.key, $2)`, campaignID, under)
	if err != nil {
		return nil, err
	}
	keys, err := pgx.CollectRows(rows, pgx.RowTo[string])
	out := map[string]bool{}
	for _, k := range keys {
		out[k] = true
	}
	return out, err
}

func listOf(v any) []any {
	list, _ := v.([]any)
	return list
}

// valuesOf is a body as sent, without the fields sent as null: a pack leaves out what is not set.
func valuesOf(sent map[string]any) map[string]any {
	out := maps.Clone(sent)
	maps.DeleteFunc(out, func(_ string, v any) bool { return v == nil })
	return out
}

// slugOf is a name as the middle of an entry key: its Latin letters and digits without their marks, the rest as "-".
func slugOf(name, fallback string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(norm.NFKD.String(name)) {
		switch {
		case unicode.Is(unicode.M, r):
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'):
			b.WriteRune(r)
		case b.Len() > 0 && !strings.HasSuffix(b.String(), "-"):
			b.WriteByte('-')
		}
	}
	slug := b.String()
	slug = strings.TrimRight(slug[:min(len(slug), maxKeyName)], "-")
	if slug == "" {
		return fallback
	}
	return slug
}

// partPrefix is what a creature's parts' keys start with: its own key, cut to leave a part's name room.
func partPrefix(key string) string {
	return strings.TrimRight(key[:min(len(key), maxEntryKey-maxKeyName/2)], "-_.") + "."
}

// freeKey is prefix and slug, within the length of a key, numbered from 2 until nothing has it; it takes the key.
func freeKey(prefix, slug string, taken map[string]bool) string {
	for n := 1; ; n++ {
		suffix := ""
		if n > 1 {
			suffix = "-" + strconv.Itoa(n)
		}
		stem := prefix + slug
		key := strings.TrimRight(stem[:min(len(stem), maxEntryKey-len(suffix))], "-.") + suffix
		if !taken[key] {
			taken[key] = true
			return key
		}
	}
}

// nextPatch is the next patch version of a stored semantic version; a prerelease's is the one it led up to, raised.
func nextPatch(version string) string {
	core, _, _ := strings.Cut(version, "+")
	core, _, _ = strings.Cut(core, "-")
	parts := strings.Split(core, ".")
	last := len(parts) - 1
	patch, _ := strconv.Atoi(parts[last])
	parts[last] = strconv.Itoa(patch + 1)
	return strings.Join(parts, ".")
}
