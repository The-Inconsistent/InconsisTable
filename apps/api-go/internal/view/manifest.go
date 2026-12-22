package view

import (
	"maps"
	"slices"

	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
)

// SeatManifest is the manifest as a seat may read it, from the normalized manifest (decoded JSON, defaults applied). A
// seat that sees `gm` values reads all of it; any other seat gets the definitions of fields, derived values, resources
// and conditions whose visibility is not `gm` (fail-closed: a definition that declares none is `gm`). The values
// themselves are filtered per actor in Of. What is left is cut until it compiles (house decision #101): a part that
// names a definition the seat may not read goes with it. The input is never written to.
//
// ponytail: the manifest is not split per entity kind; a co-GM with `party` or `combat` reads every definition.
func SeatManifest(manifest map[string]any, c cs.Ctx, heldOptions ...string) map[string]any {
	sight := SightOf(c)
	out := seatCodexDefs(seatDefinitions(manifest, sight, c), sight.Secrets)
	// The setup checklist (house decision #90) and the generators (house decision #98) are the GM's: only the side that
	// reads GM notes is sent them, and in a room without a GM its owner, who runs it (house decision #146).
	runs := sight.Secrets || (!c.HasGM() && isOwner(c))
	for _, key := range []string{"checklist", "generators"} {
		if _, has := out[key]; has && !runs {
			out = maps.Clone(out)
			delete(out, key)
		}
	}
	// The spawn block is the GM side's (house decision #245): who spawns, and who writes or reads the scene lines that
	// name an option. Another seat is sent only the options the actors it holds were spawned with (heldOptions), which
	// its sheet names, and nothing when there are none, whatever numbers it may read.
	if spawn, has := out["spawn"].(map[string]any); has && !(sight.Combat || sight.Codex || sight.Secrets) {
		out = maps.Clone(out)
		delete(out, "spawn")
		var own []any
		for _, item := range list(spawn["options"]) {
			option, _ := item.(map[string]any)
			if id, _ := option["id"].(string); slices.Contains(heldOptions, id) {
				own = append(own, option)
			}
		}
		if own != nil {
			out["spawn"] = map[string]any{"options": own}
		}
	}
	if tables, has := manifest["tables"].(map[string]any); has && !sight.Tables {
		out = maps.Clone(out)
		out["tables"] = seatTableDefs(tables)
	}
	// Only a manifest that compiles is cut to compile for a seat: a room always pins one (an import compiles it).
	if _, problems := engine.CompileRuleset(manifest); len(problems) > 0 {
		return out
	}
	return compilable(out)
}

func seatDefinitions(manifest map[string]any, sight Sight, c cs.Ctx) map[string]any {
	if sight.All || (c.HasGM() && (sight.Combat || sight.Party)) {
		return manifest
	}
	out := maps.Clone(manifest)
	var entities []any
	for _, item := range list(manifest["entities"]) {
		entity, _ := item.(map[string]any)
		shown := maps.Clone(entity)
		fields := map[string]any{}
		if all, ok := entity["fields"].(map[string]any); ok {
			for id, def := range all {
				if shows(def) {
					fields[id] = def
				}
			}
		}
		shown["fields"] = fields
		shown["derived"] = shownOf(entity["derived"])
		entities = append(entities, shown)
	}
	out["entities"] = orEmpty(entities)
	out["resources"] = shownOf(manifest["resources"])
	out["conditions"] = shownOf(manifest["conditions"])
	return out
}

// The table definitions a seat reads (house decision #49): the side that runs the table with a GM reads every entry, anyone else
// only those of a `party` table. The entries of a `gm` or `owner` table are what a roll or a deal keeps secret, so a seat
// that runs a deal without a GM still sees the table's title and no entry.
func seatTableDefs(tables map[string]any) map[string]any {
	out := make(map[string]any, len(tables))
	for id, v := range tables {
		t, _ := v.(map[string]any)
		if visibility, _ := t["visibility"].(string); visibility != "party" {
			t = maps.Clone(t)
			t["entries"] = []any{}
		}
		out[id] = t
	}
	return out
}

func list(v any) []any {
	l, _ := v.([]any)
	return l
}

func orEmpty(l []any) []any {
	if l == nil {
		return []any{}
	}
	return l
}

func shows(def any) bool {
	d, _ := def.(map[string]any)
	visibility, _ := d["visibility"].(string)
	return visibility != "" && visibility != "gm"
}

func shownOf(v any) []any {
	var out []any
	for _, def := range list(v) {
		if shows(def) {
			out = append(out, def)
		}
	}
	return orEmpty(out)
}
