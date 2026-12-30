// Package item is the items an actor holds in play (house decision #95): GIVE and TAKE BACK of a codex item, an item
// added by hand, EDIT CARRIED, fitting one item to another, and a counted item's quantity. Every write sets an
// actor_item row whole through actor.WriteDelta, so one action is one logged step and Undo takes it back.
package item

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/actor"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign/eventlog"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/codex"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/engine"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/ruleset"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/view"
)

// MaxQuantity is the most of one counted item an actor holds (the column's check).
const MaxQuantity = 999

// room is what every item action reads: the ruleset's items and the room's actors as built.
type room struct {
	ctx    context.Context
	tx     core.Conn
	c      cs.Ctx
	rc     *ruleset.Context
	items  *engine.ItemsBlock
	deltas []engine.Delta
	// logged are writes made outside the deltas and logged with them (a GIVE's clears, written through codex.save).
	logged []eventlog.Written
}

func open(ctx context.Context, tx core.Conn, c cs.Ctx) (*room, error) {
	rc, err := ruleset.Open(ctx, tx, c)
	if err != nil {
		return nil, err
	}
	if rc.Compiled.Ruleset.Items == nil {
		return nil, cs.Fail("noItems")
	}
	return &room{ctx: ctx, tx: tx, c: c, rc: rc, items: rc.Compiled.Ruleset.Items}, nil
}

// served is a pack entry of that type and key the room is served (the first by pack slug), with its tags.
type served struct {
	Name       string
	Tags       []string
	Body       map[string]any
	Visibility string
}

func (r *room) served(typ, key string) (*served, error) {
	var s served
	var body []byte
	err := r.tx.QueryRow(r.ctx, `SELECT e.name, e.tags, e.body, e.visibility FROM campaign_pack
		JOIN pack_entry e ON e.pack_version_id = campaign_pack.pack_version_id
		JOIN pack_version ON pack_version.id = e.pack_version_id JOIN pack ON pack.id = pack_version.pack_id
		WHERE e.type = $2 AND e.key = $3 AND `+actor.ServedPacks("$1")+` ORDER BY pack.slug LIMIT 1`,
		r.c.CampaignID, typ, key).Scan(&s.Name, &s.Tags, &body, &s.Visibility)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &s, json.Unmarshal(body, &s.Body)
}

// named is the served entry the sender names, itemNoEntry when there is none the seat reads. The visibility is checked
// on the entry found, not in the query: an item stores only its type and key, which must mean this same entry later.
func (r *room) named(typ, key string) (*served, error) {
	s, err := r.served(typ, key)
	if err != nil {
		return nil, err
	}
	if s == nil || !slices.Contains(view.ReadableEntryVisibilities(r.c), s.Visibility) {
		return nil, cs.Fail("itemNoEntry", cs.Params{"entry": key})
	}
	return s, nil
}

// holder is an actor of the room that holds items, refused when it is not one.
func (r *room) holder(actorID string) (*actor.Built, error) {
	b, ok := r.rc.Built[actorID]
	if !ok {
		return nil, cs.Fail("characterNotFound")
	}
	return b, nil
}

// kind is the kind with that id, refused when the ruleset has none or the actor's type does not hold it.
func (r *room) kind(id string, b *actor.Built) (*engine.ItemKind, error) {
	k := r.items.Kind(id)
	if k == nil {
		return nil, cs.Fail("noItemKind", cs.Params{"kind": id})
	}
	if !slices.Contains(k.Entities, b.Entity) {
		return nil, cs.Fail("itemNotFor", cs.Params{"name": b.Row.Name, "kind": k.Label})
	}
	return k, nil
}

// canHold refuses a new item of kind k (an entry's, or a hand-written one with entryKey nil) for b: one of a unique
// entry, and no more than the kind's max.
func canHold(b *actor.Built, k *engine.ItemKind, entryKey *string, label string) error {
	n := 0
	for _, x := range b.Items {
		if x.Kind != k.ID {
			continue
		}
		n++
		if k.Unique != nil && *k.Unique && entryKey != nil && x.EntryKey != nil && *x.EntryKey == *entryKey {
			return cs.Fail("itemAlready", cs.Params{"name": b.Row.Name, "item": label})
		}
	}
	if n >= k.MaxOrDefault() {
		return cs.Fail("itemsFull", cs.Params{"name": b.Row.Name, "kind": k.Label, "max": k.MaxOrDefault()})
	}
	return nil
}

// set is a write of an item row whole; nil removes it.
func (r *room) set(itemID string, value map[string]any) {
	var v any
	if value != nil {
		v = value
	}
	r.deltas = append(r.deltas, engine.Delta{Target: engine.DeltaTarget{Item: itemID}, Kind: "set", Value: v})
}

// value is an item row as it is logged, with changes applied.
func value(actorID string, x actor.ItemRow, change map[string]any) map[string]any {
	v := map[string]any{"actorId": actorID, "kind": x.Kind, "entryType": str(x.EntryType), "entryKey": str(x.EntryKey),
		"name": x.Name, "note": x.Note, "quantity": num(x.Quantity), "fittedTo": str(x.FittedTo), "fittedLine": str(x.FittedLine), "source": x.Source,
		"codexEntryId": str(x.CodexEntryID), "ordinal": float64(x.Ordinal)}
	for k, x := range change {
		v[k] = x
	}
	return v
}

func str(s *string) any {
	if s == nil {
		return nil
	}
	return *s
}

func num(n *int) any {
	if n == nil {
		return nil
	}
	return float64(*n)
}

// quantity is how many of a counted item the row is: one when it holds none, as a row written before a new ruleset
// version made its kind counted does (issue #426).
func quantity(x actor.ItemRow) int {
	if x.Quantity == nil {
		return 1
	}
	return *x.Quantity
}

// add writes a new item for b at the end of its list.
func (r *room) add(b *actor.Built, fields map[string]any) {
	ordinal := 0
	for _, x := range b.Items {
		ordinal = max(ordinal, x.Ordinal+1)
	}
	v := map[string]any{"actorId": b.Row.ID, "entryType": nil, "entryKey": nil, "name": "", "note": "", "quantity": nil,
		"fittedTo": nil, "fittedLine": nil, "codexEntryId": nil, "ordinal": float64(ordinal)}
	for k, x := range fields {
		v[k] = x
	}
	r.set(core.NewUUID(), v)
}

// remove takes an item away, the items fitted to it coming loose first.
func (r *room) remove(b *actor.Built, x actor.ItemRow) {
	for _, y := range b.Items {
		if y.FittedTo != nil && *y.FittedTo == x.ID {
			r.set(y.ID, value(b.Row.ID, y, map[string]any{"fittedTo": nil}))
		}
	}
	r.set(x.ID, nil)
}

// write writes the deltas and logs them as one action.
func (r *room) write() (cs.Result, error) {
	written := []eventlog.Written{}
	for _, d := range r.deltas {
		w, err := actor.WriteDelta(r.ctx, r.tx, actor.Write{CampaignID: r.c.CampaignID, Delta: d})
		if err != nil {
			return cs.Result{}, err
		}
		written = append(written, w)
	}
	written = append(written, r.logged...)
	id := core.NewUUID()
	logged, err := eventlog.Record(r.ctx, r.tx, r.c, id, written)
	if err != nil || !logged {
		return cs.Done(""), err
	}
	return cs.Done(id), nil
}

// loaded is an item of the room and its holder; the holder's seat or the GM side when own is set.
func (r *room) loaded(itemID string, own bool) (*actor.Built, actor.ItemRow, error) {
	for _, id := range r.rc.Order {
		b := r.rc.Built[id]
		for _, x := range b.Items {
			if x.ID == itemID {
				if own {
					if refused := cs.RequirePerm(r.c, "character:edit:own", b.Row.ID); refused != nil {
						return nil, x, refused
					}
				}
				return b, x, nil
			}
		}
	}
	return nil, actor.ItemRow{}, cs.Fail("itemNotFound")
}

// codexItem is a codex entry of kind item: its title and declared fields, and the item that holds it now.
type codexItem struct {
	Title  string
	Fields map[string]any
	Held   *string
}

func (r *room) codexItem(entryID string) (*codexItem, error) {
	var e codexItem
	var kind string
	var fields []byte
	err := r.tx.QueryRow(r.ctx, `SELECT kind, title, fields, (SELECT i.id::text FROM actor_item i WHERE i.codex_entry_id = codex_entry.id)
		FROM codex_entry WHERE id = $1 AND campaign_id = $2`, entryID, r.c.CampaignID).Scan(&kind, &e.Title, &fields, &e.Held)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && kind != "item") {
		return nil, cs.Fail("itemNotFound")
	}
	if err != nil {
		return nil, err
	}
	return &e, json.Unmarshal(fields, &e.Fields)
}

// Give is item.give (house decision #95; the source app's GIVE, rules-flow §11.112-114): the GM hands a codex item to
// a character with no Test, while a session runs. The pack entry its `give.ref` field names becomes an item of its
// kind; an item entry naming none becomes a hand-written item of `give.loose`, by its title. Refused for an item given
// already, a counted kind (counted by type: added by hand), an actor type the kind is not for, a second of a unique
// entry, and a full kind.
func Give(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	r, err := open(ctx, tx, c)
	if err != nil {
		return cs.Result{}, err
	}
	g := r.items.Give
	if g == nil {
		return cs.Result{}, cs.Fail("noItems")
	}
	session, err := eventlog.RunningSessionID(ctx, tx, c.CampaignID)
	if err != nil {
		return cs.Result{}, err
	}
	if session == nil {
		return cs.Result{}, cs.Fail("noSessionRunning")
	}
	e, err := r.codexItem(a.Str("entryId"))
	if err != nil {
		return cs.Result{}, err
	}
	if e.Held != nil {
		return cs.Result{}, cs.Fail("itemGiven", cs.Params{"item": e.Title})
	}
	b, err := r.holder(a.Str("actorId"))
	if err != nil {
		return cs.Result{}, err
	}
	fields := map[string]any{"source": "give", "codexEntryId": a.Str("entryId")}
	kindID, label := g.Loose, e.Title
	var key *string
	if k, _ := e.Fields[g.Ref].(string); k != "" {
		typ := r.rc.Compiled.Ruleset.Codex.Kinds["item"].Fields[g.Ref].Entity
		s, err := r.served(typ, k)
		if err != nil {
			return cs.Result{}, err
		}
		if s == nil {
			return cs.Result{}, cs.Fail("itemNoEntry", cs.Params{"entry": k})
		}
		kind := r.items.KindOf(typ, s.Tags)
		if kind == nil {
			return cs.Result{}, cs.Fail("itemNotAnItem", cs.Params{"entry": s.Name, "kind": ""})
		}
		kindID, label, key = kind.ID, s.Name, &k
		fields["entryType"], fields["entryKey"] = typ, k
	} else {
		fields["name"] = e.Title
	}
	kind, err := r.kind(kindID, b)
	if err != nil {
		return cs.Result{}, err
	}
	if kind.Counted() {
		return cs.Result{}, cs.Fail("itemCounted", cs.Params{"item": label})
	}
	if err := canHold(b, kind, key, label); err != nil {
		return cs.Result{}, err
	}
	fields["kind"] = kind.ID
	r.add(b, fields)
	// The codex item's fields the ruleset says a GIVE unsets (its place, its holder), logged with the item so Undo puts
	// them back and Redo clears them again.
	for _, f := range g.Clears {
		if e.Fields[f] == nil {
			continue
		}
		w, err := codex.SetField(ctx, tx, c, a.Str("entryId"), f, nil)
		if err != nil {
			return cs.Result{}, err
		}
		r.logged = append(r.logged, w)
	}
	return r.write()
}

// Take is item.take (TAKE BACK): the item a GIVE made is taken away, the items fitted to it coming loose, and the codex
// item has no holder again.
func Take(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	r, err := open(ctx, tx, c)
	if err != nil {
		return cs.Result{}, err
	}
	e, err := r.codexItem(a.Str("entryId"))
	if err != nil {
		return cs.Result{}, err
	}
	if e.Held == nil {
		return cs.Result{}, cs.Fail("itemNotGiven", cs.Params{"item": e.Title})
	}
	b, x, err := r.loaded(*e.Held, false)
	if err != nil {
		return cs.Result{}, err
	}
	r.remove(b, x)
	return r.write()
}

// Add is item.add (ADD BY HAND): a served pack entry of the kind, or a hand-written name, with a note. A counted kind
// adds to the row of the same entry or name the actor has, up to MaxQuantity.
func Add(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	r, err := open(ctx, tx, c)
	if err != nil {
		return cs.Result{}, err
	}
	b, err := r.holder(a.Str("actorId"))
	if err != nil {
		return cs.Result{}, err
	}
	kind, err := r.kind(a.Str("kind"), b)
	if err != nil {
		return cs.Result{}, err
	}
	entry, hasEntry := a["entry"].(string)
	name, hasName := a["name"].(string)
	if hasEntry == hasName {
		return cs.Result{}, cs.Fail("itemEntryOrName")
	}
	fields := map[string]any{"kind": kind.ID, "source": "hand", "note": a.Str("note"), "name": name}
	label := name
	var key *string
	if hasEntry {
		s, err := r.named(kind.Entry, entry)
		if err != nil {
			return cs.Result{}, err
		}
		if k := r.items.KindOf(kind.Entry, s.Tags); k == nil || k.ID != kind.ID {
			return cs.Result{}, cs.Fail("itemNotAnItem", cs.Params{"entry": s.Name, "kind": kind.Label})
		}
		fields["entryType"], fields["entryKey"], fields["name"], label, key = kind.Entry, entry, "", s.Name, &entry
	}
	n, _ := a["quantity"].(float64)
	if kind.Counted() {
		for _, x := range b.Items {
			same := x.Kind == kind.ID && ((key != nil && x.EntryKey != nil && *x.EntryKey == *key) || (key == nil && x.EntryKey == nil && x.Name == name))
			if same {
				r.set(x.ID, value(b.Row.ID, x, map[string]any{"quantity": float64(min(MaxQuantity, quantity(x)+int(n)))}))
				return r.write()
			}
		}
		fields["quantity"] = n
	}
	if err := canHold(b, kind, key, label); err != nil {
		return cs.Result{}, err
	}
	r.add(b, fields)
	return r.write()
}

// Edit is item.edit (EDIT CARRIED): the GM rewrites a line's note, a hand-written line's name, or removes the line.
// Refused when the line's revision is not the one the screen read (the source app's stale-line guard).
func Edit(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	r, err := open(ctx, tx, c)
	if err != nil {
		return cs.Result{}, err
	}
	b, x, err := r.loaded(a.Str("itemId"), false)
	if err != nil {
		return cs.Result{}, err
	}
	if rev, _ := a["rev"].(float64); int64(rev) != x.Rev {
		return cs.Result{}, cs.Fail("itemChanged")
	}
	if remove, _ := a["remove"].(bool); remove {
		r.remove(b, x)
		return r.write()
	}
	change := map[string]any{}
	if note, sent := a["note"].(string); sent {
		change["note"] = note
	}
	if name, sent := a["name"].(string); sent {
		if x.EntryKey != nil {
			return cs.Result{}, cs.Fail("itemEntryOrName")
		}
		change["name"] = name
	}
	r.set(x.ID, value(b.Row.ID, x, change))
	return r.write()
}

// Fit is item.fit: an item of a kind that fits is fitted to another item its holder holds, or to a weapon or the armour
// its saved build gives (`line`, house decision #102), or taken off (to null), by the holder's seat or the GM side.
// Refused for a kind that is not fitted, a host of a kind it does not fit (or one fitted itself, or the item itself),
// an item fitted already, an entry tagged as the GM's from another seat, a second of the same entry on one host, a host
// at the kind's max, and a slot taken.
func Fit(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	r, err := open(ctx, tx, c)
	if err != nil {
		return cs.Result{}, err
	}
	b, x, err := r.loaded(a.Str("itemId"), true)
	if err != nil {
		return cs.Result{}, err
	}
	kind := r.items.Kind(x.Kind)
	if kind == nil || kind.Fits == nil {
		return cs.Result{}, cs.Fail("itemNoFit", cs.Params{"item": x.Label()})
	}
	to, line := a.Str("to"), a.Str("line")
	if to == "" && line == "" {
		if x.FittedTo == nil && x.FittedLine == nil {
			return cs.Result{}, cs.Fail("itemNotFitted", cs.Params{"item": x.Label()})
		}
		r.set(x.ID, value(b.Row.ID, x, map[string]any{"fittedTo": nil, "fittedLine": nil}))
		return r.write()
	}
	if x.FittedTo != nil || x.FittedLine != nil {
		return cs.Result{}, cs.Fail("itemFitted", cs.Params{"item": x.Label()})
	}
	host, err := r.hostOf(b, kind, x.ID, x.Label(), to, line)
	if err != nil {
		return cs.Result{}, err
	}
	body, err := r.bodyOf(x)
	if err != nil {
		return cs.Result{}, err
	}
	if err := r.canFit(b, kind, fitting{Key: x.EntryKey, Label: x.Label(), Tags: x.Tags, Body: body}, host); err != nil {
		return cs.Result{}, err
	}
	r.set(x.ID, value(b.Row.ID, x, host.Change))
	return r.write()
}

// host is what an item is fitted to: a loose item of the holder's, or a line of its saved build, with its kind, its
// tags (a build line has none), the items fitted to it now and the change that fits an item there.
type host struct {
	Label  string
	Kind   string
	Tags   []string
	On     []actor.ItemRow
	Change map[string]any
}

// hostOf is the item `to` or the build line `line` (`<card>/<name>`) of b, as a host of kind's items, or the refusal:
// itemNotFound for one b does not hold, itemFitsNot for one of a kind it does not fit, fitted itself, or the item.
func (r *room) hostOf(b *actor.Built, kind *engine.ItemKind, itemID, label, to, line string) (host, error) {
	if to != "" && line != "" {
		return host{}, cs.Fail("itemFitsNot", cs.Params{"item": label, "host": line})
	}
	if to != "" {
		i := slices.IndexFunc(b.Items, func(y actor.ItemRow) bool { return y.ID == to })
		if i < 0 {
			return host{}, cs.Fail("itemNotFound")
		}
		h := b.Items[i]
		if h.ID == itemID || h.FittedTo != nil || h.FittedLine != nil || !slices.Contains(kind.Fits.To, h.Kind) {
			return host{}, cs.Fail("itemFitsNot", cs.Params{"item": label, "host": h.Label()})
		}
		out := host{Label: h.Label(), Kind: h.Kind, Tags: h.Tags, Change: map[string]any{"fittedTo": h.ID, "fittedLine": nil}}
		for _, y := range b.Items {
			if y.FittedTo != nil && *y.FittedTo == h.ID {
				out.On = append(out.On, y)
			}
		}
		return out, nil
	}
	lines, err := actor.SheetLines(r.ctx, r.tx, b.Row.ID)
	if err != nil {
		return host{}, err
	}
	if !slices.Contains(lines, line) {
		return host{}, cs.Fail("itemNotFound")
	}
	card, name, _ := strings.Cut(line, "/")
	lineKind := r.items.CardKind(card, b.Entity)
	if lineKind == nil || !slices.Contains(kind.Fits.To, lineKind.ID) {
		return host{}, cs.Fail("itemFitsNot", cs.Params{"item": label, "host": name})
	}
	// ponytail: a build line carries no tags, so an entry whose `hosts` field names some never fits one (house decision
	// #176); read the line's pack entry's tags when a sheet line names its entry.
	out := host{Label: name, Kind: lineKind.ID, Change: map[string]any{"fittedTo": nil, "fittedLine": line}}
	for _, y := range b.Items {
		if y.FittedLine != nil && *y.FittedLine == line {
			out.On = append(out.On, y)
		}
	}
	return out, nil
}

// fitting is the item to be fitted: its entry's key (nil for a hand-written one), its label, tags and its served
// entry's body (nil for a hand-written one or one the room is not served).
type fitting struct {
	Key   *string
	Label string
	Tags  []string
	Body  map[string]any
}

// canFit refuses fitting x to h: an entry tagged as the GM's from another seat; a host without a tag the entry's
// `hosts` field names; another of the same entry on the host past its `copies` (one when unset); a host at the kind's
// max, counting neither x nor the fittings tagged exempt from it; a slot taken, where neither is tagged exempt from the
// slots and copies of one entry share theirs (house decisions #95, #176).
func (r *room) canFit(b *actor.Built, kind *engine.ItemKind, x fitting, h host) error {
	f := kind.Fits
	if f.GMTag != nil && slices.Contains(x.Tags, *f.GMTag) && !view.ActorGmSide(r.c, b.Row.Kind) {
		return cs.Fail("itemFitGm", cs.Params{"item": x.Label})
	}
	if f.Hosts != nil {
		want := words(x.Body[*f.Hosts])
		if len(want) > 0 && !slices.ContainsFunc(want, func(t string) bool { return slices.Contains(h.Tags, t) }) {
			return cs.Fail("itemFitsNot", cs.Params{"item": x.Label, "host": h.Label})
		}
	}
	same := func(y actor.ItemRow) bool { return x.Key != nil && y.EntryKey != nil && *y.EntryKey == *x.Key }
	copies := 0
	for _, y := range h.On {
		if same(y) {
			copies++
		}
	}
	if copies > 0 {
		limit := 1
		if f.Copies != nil {
			if n, _ := x.Body[*f.Copies].(float64); n > 1 {
				limit = int(n)
			}
		}
		if limit == 1 {
			return cs.Fail("itemAlready", cs.Params{"name": h.Label, "item": x.Label})
		}
		if copies >= limit {
			return cs.Fail("itemFitCopies", cs.Params{"host": h.Label, "item": x.Label, "max": limit})
		}
	}
	var fromMax, fromSlot *string
	if f.Exempt != nil {
		fromMax, fromSlot = f.Exempt.Max, f.Exempt.Slot
	}
	exempt := func(tags []string, tag *string) bool { return tag != nil && slices.Contains(tags, *tag) }
	if !exempt(x.Tags, fromMax) {
		counted := 0
		for _, y := range h.On {
			if !exempt(y.Tags, fromMax) {
				counted++
			}
		}
		if counted >= f.Max {
			return cs.Fail("itemFitFull", cs.Params{"host": h.Label, "max": f.Max})
		}
	}
	slot := slotIn(f, h.Kind, x.Body)
	if slot == "" || exempt(x.Tags, fromSlot) {
		return nil
	}
	for _, y := range h.On {
		if same(y) || exempt(y.Tags, fromSlot) {
			continue
		}
		body, err := r.bodyOf(y)
		if err != nil {
			return err
		}
		if slotIn(f, h.Kind, body) == slot {
			return cs.Fail("itemSlotTaken", cs.Params{"host": h.Label, "slot": slot, "other": y.Label()})
		}
	}
	return nil
}

// slotIn is the slot an entry with body takes on a host of kind hostKind: its field `slotOn` names for that kind when
// set, else its `slot` field; "" for none.
func slotIn(f *engine.ItemFits, hostKind string, body map[string]any) string {
	if id, has := f.SlotOn[hostKind]; has {
		if v, _ := body[id].(string); v != "" {
			return v
		}
	}
	if f.Slot == nil {
		return ""
	}
	v, _ := body[*f.Slot].(string)
	return v
}

// words is a text field's value as one word, or a list field's items; none for anything else.
func words(v any) []string {
	switch v := v.(type) {
	case string:
		if v != "" {
			return []string{v}
		}
	case []any:
		var out []string
		for _, w := range v {
			if w, _ := w.(string); w != "" {
				out = append(out, w)
			}
		}
		return out
	}
	return nil
}

// bodyOf is the body of x's served entry, nil for a hand-written item or an entry the room is not served.
func (r *room) bodyOf(x actor.ItemRow) (map[string]any, error) {
	if x.EntryKey == nil {
		return nil, nil
	}
	s, err := r.served(*x.EntryType, *x.EntryKey)
	if err != nil || s == nil {
		return nil, err
	}
	return s.Body, nil
}

// Adjust is item.adjust: a counted item's quantity by a delta, the holder only spending one of a kind it spends, the
// GM side either way. A quantity that reaches 0 removes the item (the source app's empty type disappears).
func Adjust(ctx context.Context, tx core.Conn, c cs.Ctx, a cs.Action) (cs.Result, error) {
	r, err := open(ctx, tx, c)
	if err != nil {
		return cs.Result{}, err
	}
	b, x, err := r.loaded(a.Str("itemId"), true)
	if err != nil {
		return cs.Result{}, err
	}
	kind := r.items.Kind(x.Kind)
	if kind == nil || !kind.Counted() {
		return cs.Result{}, cs.Fail("itemNotCounted", cs.Params{"item": x.Label()})
	}
	by, _ := a["by"].(float64)
	if !view.ActorGmSide(c, b.Row.Kind) && (by > 0 || kind.Spend == nil || !*kind.Spend) {
		return cs.Result{}, cs.Fail("itemOnlySpend", cs.Params{"item": x.Label()})
	}
	left := quantity(x) + int(by)
	if left <= 0 {
		r.remove(b, x)
	} else {
		r.set(x.ID, value(b.Row.ID, x, map[string]any{"quantity": float64(min(MaxQuantity, left))}))
	}
	return r.write()
}

// Given are the writes that give b one item of kind for each entry key, as item.add writes a pack entry's line (house
// decision #191: a held record's gear): a counted kind's line one more, a unique kind's entry held already skipped, and
// refused `itemsFull` when the kind would pass its max. The keys are ones the room is served.
func Given(b *actor.Built, kind *engine.ItemKind, keys []string) ([]engine.Delta, error) {
	out := []engine.Delta{}
	held, ordinal := 0, 0
	for _, x := range b.Items {
		ordinal = max(ordinal, x.Ordinal+1)
		if x.Kind == kind.ID {
			held++
		}
	}
	// A key given twice in one grant: a counted line's quantity is raised again, an uncounted kind takes it once more
	// unless it is unique.
	made := map[string]int{}
	for _, key := range keys {
		if i, has := made[key]; has && (kind.Counted() || (kind.Unique != nil && *kind.Unique)) {
			if v, _ := out[i].Value.(map[string]any); kind.Counted() {
				q, _ := v["quantity"].(float64)
				v["quantity"] = min(float64(MaxQuantity), q+1)
			}
			continue
		}
		var line *actor.ItemRow
		for i, x := range b.Items {
			if x.Kind == kind.ID && x.EntryKey != nil && *x.EntryKey == key {
				line = &b.Items[i]
			}
		}
		if line != nil && kind.Counted() {
			made[key] = len(out)
			out = append(out, engine.Delta{Target: engine.DeltaTarget{Item: line.ID}, Kind: "set",
				Value: value(b.Row.ID, *line, map[string]any{"quantity": float64(min(MaxQuantity, quantity(*line)+1))})})
			continue
		}
		if line != nil && kind.Unique != nil && *kind.Unique {
			continue
		}
		if held >= kind.MaxOrDefault() {
			return nil, cs.Fail("itemsFull", cs.Params{"name": b.Row.Name, "kind": kind.Label, "max": kind.MaxOrDefault()})
		}
		var quantity any
		if kind.Counted() {
			quantity = 1.0
		}
		made[key] = len(out)
		out = append(out, engine.Delta{Target: engine.DeltaTarget{Item: core.NewUUID()}, Kind: "set", Value: map[string]any{
			"actorId": b.Row.ID, "kind": kind.ID, "entryType": kind.Entry, "entryKey": key, "name": "", "note": "",
			"quantity": quantity, "fittedTo": nil, "fittedLine": nil, "codexEntryId": nil, "source": "hand",
			"ordinal": float64(ordinal)}})
		held++
		ordinal++
	}
	return out, nil
}
