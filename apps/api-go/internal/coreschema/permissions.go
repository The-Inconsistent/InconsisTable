package coreschema

import (
	"slices"
	"strings"
)

// Permissions are data: every action declares the one it needs, and authorize asks CanInCampaign before the action's
// own validator runs.
var (
	// Only the room owner or an admin who opened the room as admin.
	ownerOnly = []string{"campaign:delete", "campaign:transfer", "campaign:ruleset", "campaign:table_mode", "member:appoint"}
	// Only an admin: giving a user a seat they weren't invited to.
	adminOnly = []string{"member:seat"}
	gmGrants  = []string{
		"campaign:update", "campaign:archive", "member:invite", "member:remove", "seat:leave", "session:run", "encounter:run",
		"clock:run", "test:call", "codex:read", "codex:write", "codex:read_secret", "codex:reveal", "character:create",
		"character:edit:any", "token:issue", "request:resolve", "pool:adjust",
	}
	// What each seat may do anywhere in its room. :own permissions are in ownGrants: they need a target the seat holds.
	seatGrants = map[string][]string{
		"gm": gmGrants,
		// A co-GM holds the GM's permissions that a scope covers, never campaign settings.
		"cogm": slices.DeleteFunc(slices.Clone(gmGrants), func(p string) bool {
			return p == "campaign:update" || p == "campaign:archive"
		}),
		"player": {"codex:read", "request:send", "safety:signal", "seat:leave", "pool:adjust"},
		"screen": {"codex:read"},
	}
	ownGrants = map[string][]string{"player": {"character:edit:own", "test:report:own", "phase:done:own", "whisper:receive:own"}}
	// The scopes that unlock a GM permission for a co-GM. Reading the revealed codex and leaving need none.
	cogmScopesFor = map[string][]string{
		"member:invite":      {"party"},
		"member:remove":      {"party"},
		"character:create":   {"party"},
		"character:edit:any": {"party"},
		"token:issue":        {"party"},
		"session:run":        {"session"},
		"test:call":          {"session"},
		"pool:adjust":        {"session"},
		"request:resolve":    {"session"},
		"encounter:run":      {"combat"},
		"clock:run":          {"combat"},
		"codex:write":        {"codex"},
		"codex:reveal":       {"codex"},
		"codex:read_secret":  {"codex.secrets"},
	}
)

var (
	// Without a GM every player seat runs the table together (docs/adr/0009-table-modes.md). Never codex:read_secret:
	// nothing is kept from anyone, so there is nothing to read.
	tableRunGrants = []string{"session:run", "encounter:run", "clock:run", "test:call", "codex:write", "codex:reveal"}
	// What the owner keeps without a GM seat to hold it.
	ownerTableGrants = []string{"campaign:update", "campaign:archive", "member:invite", "member:remove", "token:issue", "character:create"}
)

func (c Ctx) isOwner() bool {
	return c.UserID != nil && c.CampaignOwnerID != nil && *c.UserID == *c.CampaignOwnerID
}

// CanInCampaign is the seat's permission in its own room. An empty targetActorID means no target.
func CanInCampaign(c Ctx, perm, targetActorID string) bool {
	if c.Seat.Kind == SeatAdmin {
		return true // OPEN AS ADMIN; logged as admin_event
	}
	if slices.Contains(adminOnly, perm) {
		return false
	}
	if slices.Contains(ownerOnly, perm) {
		return c.isOwner()
	}
	role := c.Role()
	if !c.HasGM() && role == "player" && !strings.HasSuffix(perm, ":own") &&
		(slices.Contains(tableRunGrants, perm) || (c.isOwner() && slices.Contains(ownerTableGrants, perm))) {
		return true
	}
	if strings.HasSuffix(perm, ":own") {
		// "Mine" means a character this seat holds, never a match on userId: a guest has none, and someone who left the
		// room still owns the retired character but has no seat.
		return targetActorID != "" && slices.Contains(ownGrants[role], perm) && slices.Contains(c.Seat.CharacterIDs, targetActorID)
	}
	if !slices.Contains(seatGrants[role], perm) {
		return false
	}
	if c.Seat.Kind != SeatMember || role != "cogm" {
		return true
	}
	scopes, scoped := cogmScopesFor[perm]
	if !scoped {
		return true
	}
	return slices.ContainsFunc(scopes, func(s string) bool { return slices.Contains(c.Seat.Scopes, s) })
}

// RequirePerm is can(perm) for an action or an op (docs/design.md §5.3, step 3): the permission itself, or the GM-side
// one an :own permission falls back to. It returns the refusal the sender reads, or nil.
func RequirePerm(c Ctx, perm, targetActorID string) *Error {
	return RequireOpPerm(c, perm, "", targetActorID)
}

// RequireOpPerm is RequirePerm for an op that names another GM-side permission, gmPerm, which will do as well
// (engine.OpGMPerm; "" for none). It never reaches a player, as the fallback does not.
func RequireOpPerm(c Ctx, perm, gmPerm, targetActorID string) *Error {
	if CanInCampaign(c, perm, targetActorID) {
		return nil
	}
	// A GM-side permission also satisfies an :own one, but only for a seat that is on the GM side: without a GM every
	// player holds the table permissions, and that must not reach a character they do not hold.
	gmSide := c.HasGM() || c.Role() != "player"
	if fallback, ok := OwnFallback[perm]; ok && gmSide && CanInCampaign(c, fallback, targetActorID) {
		return nil
	}
	if gmPerm != "" && gmSide && CanInCampaign(c, gmPerm, targetActorID) {
		return nil
	}
	if c.Seat.Kind == SeatToken && c.Seat.Role == "screen" {
		return Fail("screenReadOnly")
	}
	if strings.HasSuffix(perm, ":own") {
		return Fail("notYourCharacter")
	}
	return Fail("noPermission")
}

// CanActOnMember says whether the seat may act on another member's seat. A GM or co-GM acts on players only; only the
// owner acts on a GM or co-GM, and nobody on the owner, who hands the room on instead.
func CanActOnMember(c Ctx, targetUserID, targetRole string) bool {
	if c.CampaignOwnerID != nil && targetUserID == *c.CampaignOwnerID {
		return false
	}
	if c.Seat.Kind == SeatAdmin || c.isOwner() {
		return true
	}
	return c.Seat.Kind == SeatMember && c.Role() != "player" && targetRole == "player"
}

// CanGrantRole says whether the seat may hand out role. Players only, unless you own the room.
func CanGrantRole(c Ctx, role string) bool {
	if c.Seat.Kind == SeatAdmin {
		return true
	}
	if !c.HasGM() && role != "player" {
		return false // no GM seats without a GM
	}
	if c.isOwner() {
		return true
	}
	return role == "player" && CanInCampaign(c, "member:invite", "")
}

// PartyKinds is permissions.ts PARTY_KINDS: actors every seat sees by name, the party.
var PartyKinds = []string{"pc", "companion"}

// GMPermOf is the permission that puts a seat on the GM side of one actor: the party scope for the party's characters,
// combat for every other kind (house decision #31).
func GMPermOf(kind string) string {
	if slices.Contains(PartyKinds, kind) {
		return "character:edit:any"
	}
	return "encounter:run"
}

// IsAlly is encounter.ts isAlly (house decision #228): a combatant on the party side (party, the ruleset's
// Initiative.PartySide, "" for none) whose actor is not of a party kind. It is always shown in full.
func IsAlly(party, side, kind string) bool {
	return party != "" && side == party && !slices.Contains(PartyKinds, kind)
}
