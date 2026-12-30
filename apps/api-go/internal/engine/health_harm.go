package engine

import (
	"encoding/json"
	"fmt"
	"maps"
	"math"
	"slices"
)

// health.harm (packages/rules-engine/src/primitives/health-harm.ts, house decision #66): damage that counts up toward
// a limit, and mobs. The arithmetic is Auspex's pcHit and combatant.adjust, with every number the manifest's.

type harmProfile struct {
	entities        []string
	shockless       *string
	spent           bool
	spentWhen       *string
	spentConditions []string
	felled          bool
	felledWhen      string
	injuries        *string
	condition       *string
	healTo          *string
	destroyed       bool
	destroyedOver   string
	destroyedField  string
	destroyedWhen   *string
	convert         bool
}

type harmParams struct {
	wounds         string
	shock          *string
	mob            bool
	members, start string
	profiles       []harmProfile
}

func (r *objectReader) optStr(key string) *string {
	if !r.has(key) {
		return nil
	}
	s := r.str(key)
	return &s
}

func (r *objectReader) ids(key string, lo, hi int) []string {
	items := r.list(key, lo, hi)
	out := make([]string, len(items))
	for i, item := range items {
		if !isID(item) {
			r.fail(key)
			return nil
		}
		out[i] = item.(string)
	}
	return out
}

// ponytail: reads what the ops read (the manifest's own validator ran at import), as parseHealthParams does.
func parseHarmParams(raw any) (harmParams, *Refusal) {
	r, ok := readObject(raw)
	if !ok {
		return harmParams{}, refuse("badParams", "not an object")
	}
	p := harmParams{wounds: r.id("wounds"), shock: r.optID("shock")}
	if r.has("mob") {
		m := r.nested("mob")
		p.mob, p.members, p.start = true, m.id("members"), m.str("start")
		r.absorb("mob", m)
	}
	for _, item := range r.list("profiles", 1, 10) {
		x, ok := readObject(item)
		if !ok {
			r.fail("profiles")
			continue
		}
		profile := harmProfile{entities: x.ids("entities", 1, 50), shockless: x.optStr("shockless")}
		if x.has("spent") {
			s := x.nested("spent")
			profile.spent, profile.spentWhen = true, s.optStr("when")
			if s.has("conditions") {
				profile.spentConditions = s.ids("conditions", 0, 20)
			}
			x.absorb("spent", s)
		}
		if x.has("felled") {
			f := x.nested("felled")
			profile.felled, profile.felledWhen = true, f.str("when")
			profile.injuries, profile.condition, profile.healTo = f.optStr("injuries"), f.optID("condition"), f.optStr("healTo")
			x.absorb("felled", f)
		}
		if x.has("destroyed") {
			d := x.nested("destroyed")
			profile.destroyed, profile.destroyedOver, profile.destroyedField = true, d.str("over"), d.str("field")
			profile.destroyedWhen = d.optStr("when")
			x.absorb("destroyed", d)
		}
		profile.convert = x.boolOr("convert", false)
		r.absorb("profiles", x)
		p.profiles = append(p.profiles, profile)
	}
	return p, r.refusal("badParams")
}

func (p harmParams) targets() []TargetPattern {
	out := []TargetPattern{{"resource", p.wounds}}
	if p.shock != nil {
		out = append(out, TargetPattern{"resource", *p.shock})
	}
	if p.mob {
		out = append(out, TargetPattern{"resource", p.members}, TargetPattern{"field", p.start})
	}
	for _, x := range p.profiles {
		if x.felled && x.injuries != nil {
			out = append(out, TargetPattern{"field", *x.injuries})
		}
		if x.destroyed {
			out = append(out, TargetPattern{"field", x.destroyedField})
		}
	}
	return append(out, TargetPattern{"condition", "*"})
}

type hitInput struct {
	actorID       string
	wounds, shock float64
}

func parseHitInput(raw any) (hitInput, *Refusal) {
	r, ok := readObject(raw)
	if !ok {
		return hitInput{}, refuse("badInput", "not an object")
	}
	in := hitInput{actorID: r.str("actorId")}
	if n := r.optInt("wounds", -100, 100); n != nil {
		in.wounds = *n
	}
	if n := r.optInt("shock", -100, 100); n != nil {
		in.shock = *n
	}
	if refusal := r.refusal("badInput"); refusal != nil {
		return in, refusal
	}
	if in.wounds == 0 && in.shock == 0 {
		return in, refuse("badInput", "a hit takes wounds or shock")
	}
	return in, nil
}

type musterInput struct {
	actorID string
	members float64
}

func parseMusterInput(raw any) (musterInput, *Refusal) {
	r, ok := readObject(raw)
	if !ok {
		return musterInput{}, refuse("badInput", "not an object")
	}
	in := musterInput{actorID: r.str("actorId"), members: r.intIn("members", 0, 500)}
	return in, r.refusal("badInput")
}

// read is one expression of the block on the actor. The manifest's text is parsed here: the validator checked it.
func read(source string, scope *Record, path string) (any, *Refusal) {
	node, err := ParseExpr(source)
	if err == nil {
		var v any
		if v, err = Evaluate(node, scope); err == nil {
			return v, nil
		}
	}
	return nil, refuse("wrongState", "%s: %s", path, err.Error())
}

func readBool(source string, scope *Record, path string) (bool, *Refusal) {
	v, refusal := read(source, scope, path)
	if refusal != nil {
		return false, refusal
	}
	b, ok := v.(bool)
	if !ok {
		return false, refuse("wrongState", "%s: not a boolean", path)
	}
	return b, nil
}

func readNumber(source string, scope *Record, path string) (float64, *Refusal) {
	v, refusal := read(source, scope, path)
	if refusal != nil {
		return 0, refusal
	}
	n, ok := v.(float64)
	if !ok {
		return 0, refuse("wrongState", "%s: not a number", path)
	}
	return n, nil
}

func (a *ActorState) holds(condition string) bool {
	return slices.ContainsFunc(a.Conditions, func(c ConditionState) bool { return c.ConditionID == condition })
}

func (a *ActorState) optResource(id *string) *ResourceState {
	if id == nil {
		return nil
	}
	return a.resource(*id)
}

// profileOf is health-harm.ts profileOf: the actor and the profile its type falls under.
func (p harmParams) profileOf(state *RuleState, actorID string) (*ActorState, *harmProfile, int, *Refusal) {
	actor := state.actor(actorID)
	if actor == nil {
		return nil, nil, 0, refuse("unknownActor", `no actor "%s"`, actorID)
	}
	at := -1
	if actor.Entity != "" {
		at = slices.IndexFunc(p.profiles, func(x harmProfile) bool { return slices.Contains(x.entities, actor.Entity) })
	}
	if at < 0 {
		return nil, nil, 0, refuse("noHarmHere", `"%s" takes no hits under this ruleset`, actorID)
	}
	return actor, &p.profiles[at], at, nil
}

// load is profileOf for an op that reads the block's expressions: refused while the actor has no scope.
func (p harmParams) load(state *RuleState, actorID string) (*ActorState, *harmProfile, int, *Refusal) {
	actor, profile, at, refusal := p.profileOf(state, actorID)
	if refusal == nil && actor.Scope == nil {
		return nil, nil, 0, refuse("wrongState", `"%s" has values that cannot be read yet`, actorID)
	}
	return actor, profile, at, refusal
}

// spentNow is health-harm.ts spentNow: past its shock limit, by `spent.when` or a condition held.
func (x *harmProfile) spentNow(actor *ActorState, scope *Record, path string) (bool, *Refusal) {
	if !x.spent {
		return false, nil
	}
	if x.spentWhen != nil {
		v, refusal := readBool(*x.spentWhen, scope, path+".spent.when")
		if refusal != nil || v {
			return v, refusal
		}
	}
	return slices.ContainsFunc(x.spentConditions, actor.holds), nil
}

type convertInput struct {
	actorID string
	amount  float64
}

func parseConvertInput(raw any) (convertInput, *Refusal) {
	r, ok := readObject(raw)
	if !ok {
		return convertInput{}, refuse("badInput", "not an object")
	}
	in := convertInput{actorID: r.str("actorId"), amount: r.intIn("amount", 1, 100)}
	return in, r.refusal("badInput")
}

// convert is health-harm.ts convert (house decision #84): up to amount wounds become shock, never below zero wounds.
func (p harmParams) convert(state *RuleState, in convertInput) ([]Delta, *Refusal) {
	actor, profile, at, refusal := p.load(state, in.actorID)
	if refusal != nil {
		return nil, refusal
	}
	scope, id, path := actor.Scope, actor.ID, fmt.Sprintf("health.harm.profiles[%d]", at)
	if !profile.convert || p.shock == nil || actor.optResource(p.shock) == nil {
		return nil, refuse("noConvertHere", `"%s" converts no harm under this ruleset`, id)
	}
	if profile.shockless != nil {
		never, refusal := readBool(*profile.shockless, scope, path+".shockless")
		if refusal != nil {
			return nil, refusal
		}
		if never {
			return nil, refuse("neverShocked", `"%s" never takes shock`, id)
		}
	}
	spent, refusal := profile.spentNow(actor, scope, path)
	if refusal != nil {
		return nil, refusal
	}
	if spent {
		return nil, refuse("wrongState", `"%s" is spent`, id)
	}
	_, wRes, refusal := actorResource(state, id, p.wounds)
	if refusal != nil {
		return nil, refusal
	}
	moved := math.Min(in.amount, wRes.Value)
	if moved <= 0 {
		return nil, refuse("wrongState", `"%s" has no wounds to convert`, id)
	}
	return []Delta{addResource(id, p.wounds, -moved), addResource(id, *p.shock, moved)}, nil
}

// parseActorInput is the input of injure and restore: the actor alone.
func parseActorInput(raw any) (string, *Refusal) {
	r, ok := readObject(raw)
	if !ok {
		return "", refuse("badInput", "not an object")
	}
	return r.str("actorId"), r.refusal("badInput")
}

// injured is one more on the profile's injuries field.
func injured(actor *ActorState, field string) Delta {
	had, _ := actor.Fields[field].(float64)
	return setField(actor.ID, field, had+1)
}

// injure is health-harm.ts injure: one injury by hand, down or not, on an unreadable sheet too (issue #418).
func (p harmParams) injure(state *RuleState, actorID string) ([]Delta, *Refusal) {
	actor, profile, _, refusal := p.profileOf(state, actorID)
	if refusal != nil {
		return nil, refusal
	}
	if profile.injuries == nil {
		return nil, refuse("wrongState", "this ruleset counts no injuries here")
	}
	return []Delta{injured(actor, *profile.injuries)}, nil
}

// restore is health-harm.ts restore: the destroyed field cleared by hand, the same delta whether it was on or not, so
// the answer never says what a hidden field holds (issue #481).
func (p harmParams) restore(state *RuleState, actorID string) ([]Delta, *Refusal) {
	actor, profile, _, refusal := p.profileOf(state, actorID)
	if refusal != nil {
		return nil, refusal
	}
	if !profile.destroyed {
		return nil, refuse("wrongState", "this ruleset destroys nobody here")
	}
	return []Delta{setField(actor.ID, profile.destroyedField, false)}, nil
}

// hit is what one hit does, in the order of house decision #66; every expression is read on the actor before it.
func (p harmParams) hit(state *RuleState, in hitInput) ([]Delta, *Refusal) {
	actor, profile, at, refusal := p.load(state, in.actorID)
	if refusal != nil {
		return nil, refusal
	}
	scope, id, path := actor.Scope, actor.ID, fmt.Sprintf("health.harm.profiles[%d]", at)
	if in.shock != 0 {
		if p.shock == nil {
			return nil, refuse("badRequest", "this ruleset has no shock")
		}
		if profile.shockless != nil {
			never, refusal := readBool(*profile.shockless, scope, path+".shockless")
			if refusal != nil {
				return nil, refusal
			}
			if never {
				return nil, refuse("neverShocked", `"%s" never takes shock`, id)
			}
		}
	}
	shockRes := actor.optResource(p.shock)
	// b. A mob: wounds take members away, and more shock in one hit than its limit takes one more. It keeps no wounds.
	if members := actor.resource(p.members); p.mob && members != nil {
		var limit *float64
		if shockRes != nil {
			limit = shockRes.Limit
			if limit == nil {
				limit = shockRes.Max
			}
		}
		loss := in.wounds
		if limit != nil && in.shock > *limit {
			loss++
		}
		ceiling := math.Inf(1)
		if members.Max != nil {
			ceiling = *members.Max
		}
		next := math.Max(0, math.Min(ceiling, members.Value-loss))
		if next == members.Value {
			return []Delta{}, nil
		}
		return []Delta{addResource(id, p.members, next-members.Value)}, nil
	}
	_, wRes, refusal := actorResource(state, id, p.wounds)
	if refusal != nil {
		return nil, refusal
	}
	wounds, shock := in.wounds, in.shock
	// a. Already spent: shock taken becomes wounds. Healing shock is never turned into anything.
	if shock > 0 {
		spent, refusal := profile.spentNow(actor, scope, path)
		if refusal != nil {
			return nil, refusal
		}
		if spent {
			wounds, shock = wounds+shock, 0
		}
	}
	// c. Destroyed: one hit past the line ends the actor outright, and nothing else changes.
	if profile.destroyed {
		when := true
		if profile.destroyedWhen != nil {
			var refusal *Refusal
			if when, refusal = readBool(*profile.destroyedWhen, scope, path+".destroyed.when"); refusal != nil {
				return nil, refusal
			}
		}
		if when {
			over, refusal := readNumber(profile.destroyedOver, scope, path+".destroyed.over")
			if refusal != nil {
				return nil, refusal
			}
			if wounds > over {
				return []Delta{setField(id, profile.destroyedField, true)}, nil
			}
		}
	}
	deltas := []Delta{}
	// d. Shock: never below 0, no ceiling.
	if shockRes != nil && shock != 0 {
		if next := math.Max(0, shockRes.Value+shock); next != shockRes.Value {
			deltas = append(deltas, addResource(id, *p.shock, next-shockRes.Value))
		}
	}
	if wounds == 0 {
		return deltas, nil
	}
	// e. Wounds. Down already: a wound is one more injury, healing lifts it no higher than healTo.
	down := false
	if profile.felled {
		if down, refusal = readBool(profile.felledWhen, scope, path+".felled.when"); refusal != nil {
			return nil, refusal
		}
	}
	if down {
		if wounds > 0 {
			if profile.injuries != nil {
				deltas = append(deltas, injured(actor, *profile.injuries))
			}
			return deltas, nil
		}
		ceiling := math.Inf(1)
		if profile.healTo != nil {
			if ceiling, refusal = readNumber(*profile.healTo, scope, path+".felled.healTo"); refusal != nil {
				return nil, refusal
			}
		}
		if next := math.Max(0, math.Min(ceiling, wRes.Value+wounds)); next != wRes.Value {
			deltas = append(deltas, addResource(id, p.wounds, next-wRes.Value))
		}
		return deltas, nil
	}
	next := math.Max(0, wRes.Value+wounds)
	if next != wRes.Value {
		deltas = append(deltas, addResource(id, p.wounds, next-wRes.Value))
	}
	if !profile.felled || profile.condition == nil {
		return deltas, nil
	}
	// Brought down by this hit: felled.when read again with the new wounds (the rest of the scope as before).
	// ponytail: derived values keep their pre-hit numbers, so a limit derived from the wounds themselves is stale here;
	// derive again with the new wounds if a ruleset needs it.
	res := map[string]any{}
	if r, ok := scope.Fields["res"].(*Record); ok {
		res = maps.Clone(r.Fields)
	}
	res[p.wounds] = next
	after := &Record{maps.Clone(scope.Fields)}
	after.Fields["res"] = &Record{res}
	nowDown, refusal := readBool(profile.felledWhen, after, path+".felled.when")
	if refusal != nil {
		return nil, refusal
	}
	if nowDown && !actor.holds(*profile.condition) {
		deltas = append(deltas, Delta{DeltaTarget{ActorID: id, ApplyCondition: *profile.condition}, "add", 1.0})
	}
	return deltas, nil
}

func (p harmParams) mobOf(state *RuleState, actorID string) (*ActorState, *ResourceState, *Refusal) {
	actor := state.actor(actorID)
	if actor == nil {
		return nil, nil, refuse("unknownActor", `no actor "%s"`, actorID)
	}
	members := actor.resource(p.members)
	if !p.mob || members == nil {
		return nil, nil, refuse("notAMob", `"%s" is not a mob`, actorID)
	}
	return actor, members, nil
}

var healthHarm = definePrimitive(parseHarmParams, map[string]primitiveOp{
	"hit": defineOp("encounter:run", parseHitInput, harmParams.targets,
		func(p harmParams, state *RuleState, in hitInput) *Refusal {
			_, refusal := p.hit(state, in)
			return refusal
		},
		func(p harmParams, state *RuleState, in hitInput) []Delta {
			deltas, _ := p.hit(state, in)
			return deltas
		}),
	"muster": defineOp("encounter:run", parseMusterInput, harmParams.targets,
		func(p harmParams, state *RuleState, in musterInput) *Refusal {
			_, _, refusal := p.mobOf(state, in.actorID)
			return refusal
		},
		func(p harmParams, state *RuleState, in musterInput) []Delta {
			actor, members, refusal := p.mobOf(state, in.actorID)
			if refusal != nil {
				return []Delta{}
			}
			start, _ := actor.Fields[p.start].(float64)
			deltas := []Delta{}
			if in.members > start {
				deltas = append(deltas, setField(actor.ID, p.start, in.members))
			}
			if in.members != members.Value {
				deltas = append(deltas, addResource(actor.ID, p.members, in.members-members.Value))
			}
			return deltas
		}),
	// What writing the field by hand asks, or running the fight (issue #481); then the field's editableBy.
	"injure": defineOp("character:edit:own", parseActorInput, harmParams.targets,
		func(p harmParams, state *RuleState, actorID string) *Refusal {
			_, refusal := p.injure(state, actorID)
			return refusal
		},
		func(p harmParams, state *RuleState, actorID string) []Delta {
			deltas, _ := p.injure(state, actorID)
			return deltas
		}).orGM("encounter:run"),
	// Asks what injure asks.
	"restore": defineOp("character:edit:own", parseActorInput, harmParams.targets,
		func(p harmParams, state *RuleState, actorID string) *Refusal {
			_, refusal := p.restore(state, actorID)
			return refusal
		},
		func(p harmParams, state *RuleState, actorID string) []Delta {
			deltas, _ := p.restore(state, actorID)
			return deltas
		}).orGM("encounter:run"),
	"convert": defineOp("encounter:run", parseConvertInput, harmParams.targets,
		func(p harmParams, state *RuleState, in convertInput) *Refusal {
			_, refusal := p.convert(state, in)
			return refusal
		},
		func(p harmParams, state *RuleState, in convertInput) []Delta {
			deltas, _ := p.convert(state, in)
			return deltas
		}),
})

// UnmarshalJSON reads a scope as decoded JSON (the vectors hand one to an op through the state).
func (r *Record) UnmarshalJSON(b []byte) error {
	var raw map[string]any
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	r.Fields = ValueFromJSON(raw).(*Record).Fields
	return nil
}
