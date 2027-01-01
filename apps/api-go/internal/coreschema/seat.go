// Package coreschema is the Go twin of packages/core-schema: refusals, seats, permissions and REST shapes. The web keeps
// the TypeScript one, and vectors/core.ts holds the two equal (docs/adr/0008-go-api.md).
package coreschema

import "encoding/json"

// SeatKind says how someone sits at a table.
type SeatKind string

const (
	// SeatMember is a signed-in user's seat.
	SeatMember SeatKind = "member"
	// SeatToken is a guest's character or the table's TV. Neither is a membership.
	SeatToken SeatKind = "token"
	// SeatAdmin is OPEN AS ADMIN: the admin key at a table, with no user and no seat.
	SeatAdmin SeatKind = "admin"
)

// Seat is who someone is at one table. A seat is per campaign, never per account.
type Seat struct {
	Kind SeatKind
	// Role is gm, cogm or player for a member, player or screen for a token, and empty for an admin.
	Role string
	// Scopes is what the owner handed a co-GM. Only a member has them.
	Scopes       []string
	CharacterIDs []string
}

// MarshalJSON writes the shape the web's Me schema parses, whose fields depend on the kind.
func (s Seat) MarshalJSON() ([]byte, error) {
	characters := s.CharacterIDs
	if characters == nil {
		characters = []string{}
	}
	switch s.Kind {
	case SeatMember:
		scopes := s.Scopes
		if scopes == nil {
			scopes = []string{}
		}
		return json.Marshal(map[string]any{"kind": s.Kind, "role": s.Role, "scopes": scopes, "characterIds": characters})
	case SeatToken:
		return json.Marshal(map[string]any{"kind": s.Kind, "role": s.Role, "characterIds": characters})
	}
	return json.Marshal(map[string]any{"kind": s.Kind})
}

// Ctx is the caller at one table.
type Ctx struct {
	CampaignID string `json:"campaignId"`
	// UserID is nil for token seats and the admin key.
	UserID *string `json:"userId"`
	// Creator says whether the user may import rulesets and packs, as auth.DeviceUser decides it (house decision #33);
	// false for token seats and the admin key.
	Creator bool `json:"-"`
	// OwnerNeedsAccount says a room may be handed only to a user with an account: sign-in is on (house decision #33). The
	// gateway sets it on every action.
	OwnerNeedsAccount bool `json:"-"`
	// CampaignOwnerID is nil while an owner-less room waits for an admin.
	CampaignOwnerID *string `json:"campaignOwnerId"`
	// TableMode is how the room sits: gm, gmless or solo (docs/adr/0009-table-modes.md). The server reads it from the
	// campaign row wherever it builds a Ctx; the empty string is read as gm.
	TableMode string `json:"tableMode"`
	Seat      Seat   `json:"seat"`
}

// Mode is the table mode, gm when none was set.
func (c Ctx) Mode() string {
	if c.TableMode == "" {
		return TableModeGM
	}
	return c.TableMode
}

// The table modes. A room without a GM is run by every player seat together.
const (
	TableModeGM     = "gm"
	TableModeGMLess = "gmless"
	TableModeSolo   = "solo"
)

// HasGM says whether the room has a GM seat.
func (c Ctx) HasGM() bool { return c.Mode() == TableModeGM }

// Role is the role the seat acts as. Without a GM there are no GM or co-GM seats: one left over from before the table
// changed mode acts as a player until it reconnects. An admin acts as a GM.
func (c Ctx) Role() string {
	if c.Seat.Kind == SeatAdmin {
		return "gm"
	}
	if !c.HasGM() && (c.Seat.Role == "gm" || c.Seat.Role == "cogm") {
		return "player"
	}
	return c.Seat.Role
}

// SeatRole is the role a seat acts as; an admin acts as a GM.
func (s Seat) SeatRole() string {
	if s.Kind == SeatAdmin {
		return "gm"
	}
	return s.Role
}
