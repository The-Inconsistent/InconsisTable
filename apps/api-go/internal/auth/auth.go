// Package auth resolves who is calling: a signed-in session, a device's anonymous user, or a guest token, and the seat
// they hold at one table.
package auth

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

const (
	// GuestCookie is the guest login cookie (a player QR token). Every device also has DeviceCookie.
	GuestCookie = "it_token"
	// DeviceCookie names a device's anonymous user by a random secret.
	DeviceCookie = "it_device"
	// SessionCookie holds a signed-in session's token. The __Host- prefix keeps a sibling subdomain from setting it.
	SessionCookie = "__Host-it_session"
	defaultName   = "Player"
	// sessionIdle matches SESSION_IDLE_MS in apps/api/src/auth/session.schema.ts.
	sessionIdle = 30 * 24 * time.Hour
)

// Hash is what is stored for every secret: only its SHA-256.
func Hash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

var secretPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{32,200}$`)

// IsDeviceSecret says what the api accepts as a device secret or a session token.
func IsDeviceSecret(s string) bool { return secretPattern.MatchString(s) }

// ReadCookie reads one cookie by the rules of the header it was given. The header is attacker-controlled: a malformed
// escape reads as no value.
func ReadCookie(header, name string) (string, bool) {
	for part := range strings.SplitSeq(header, ";") {
		key, value, _ := strings.Cut(strings.TrimSpace(part), "=")
		if key != name {
			continue
		}
		decoded, err := url.PathUnescape(value)
		if err != nil || !utf8.ValidString(decoded) {
			return "", false
		}
		return decoded, true
	}
	return "", false
}

// User is the caller. Roles are set when the caller came through a session (signed in).
type User struct {
	UserID  string
	Name    string
	Creator bool
	Roles   []string
	Account bool
}

// Session is a live session: its user, the hash that names its sockets' room, and when it ends unless used again.
type Session struct {
	TokenHash string
	User      User
	EndsAt    time.Time
}

// Service reads identities from the database. SignIn is on when the sign-in config loaded (IDP_SIGN_IN): an HTTPS
// deployment, whose socket refuses the adminKey handshake (auth-service-security.md §7.7).
type Service struct {
	DB     *pgxpool.Pool
	SignIn bool
}

// SessionOf reads the caller's session from its cookie. One statement checks both limits and touches last_seen_at, so
// an expired session never reads as live. It returns nil for no cookie or a dead session.
func (s *Service) SessionOf(ctx context.Context, cookieHeader string) (*Session, error) {
	token, _ := ReadCookie(cookieHeader, SessionCookie)
	if !IsDeviceSecret(token) {
		return nil, nil
	}
	tokenHash := Hash(token)
	now := time.Now()
	var userID string
	var roles []string
	var expiresAt time.Time
	err := s.DB.QueryRow(ctx, `UPDATE api_session SET last_seen_at = $1
		WHERE token_hash = $2 AND expires_at > $1 AND last_seen_at > $3
		RETURNING user_id, roles, expires_at`, now, tokenHash, now.Add(-sessionIdle)).Scan(&userID, &roles, &expiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var name, role string
	err = s.DB.QueryRow(ctx, `WITH seen AS (UPDATE app_user SET last_seen_at = now()
			WHERE id = $1 AND last_seen_at < now() - interval '1 hour')
		SELECT name, role FROM app_user WHERE id = $1`, userID).Scan(&name, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	ends := now.Add(sessionIdle)
	if expiresAt.Before(ends) {
		ends = expiresAt
	}
	return &Session{tokenHash, User{userID, name, role == "creator", roles, true}, ends}, nil
}

// SessionLive says whether the session of this hash is still there and within both limits. It touches nothing.
func (s *Service) SessionLive(ctx context.Context, tokenHash string) (bool, error) {
	var live bool
	now := time.Now()
	err := s.DB.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM api_session
		WHERE token_hash = $1 AND expires_at > $2 AND last_seen_at > $3)`, tokenHash, now, now.Add(-sessionIdle)).Scan(&live)
	return live, err
}

// DeviceUser is the caller: a signed-in session first, else the device's user. It makes no user: it is nil for
// a missing or malformed secret, and for a device that has no user yet (EnsureDeviceUser makes it). Both ways touch the
// user's last_seen_at, at most once an hour, so a request is not a write.
func (s *Service) DeviceUser(ctx context.Context, cookieHeader string) (*User, error) {
	session, err := s.SessionOf(ctx, cookieHeader)
	if err != nil {
		return nil, err
	}
	if session != nil {
		return &session.User, nil
	}
	secret, _ := ReadCookie(cookieHeader, DeviceCookie)
	if !IsDeviceSecret(secret) {
		return nil, nil
	}
	return s.deviceUser(ctx, Hash(secret))
}

func (s *Service) deviceUser(ctx context.Context, tokenHash string) (*User, error) {
	var u User
	var role string
	err := s.DB.QueryRow(ctx, `WITH seen AS (UPDATE app_user SET last_seen_at = now() FROM device
			WHERE device.token_hash = $1 AND app_user.id = device.user_id AND app_user.last_seen_at < now() - interval '1 hour')
		SELECT app_user.id, app_user.name, app_user.role FROM device
		JOIN app_user ON app_user.id = device.user_id WHERE device.token_hash = $1`, tokenHash).Scan(&u.UserID, &u.Name, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	u.Creator = DeviceCreates(role, s.SignIn)
	return &u, nil
}

// Visitor is the caller of a read that shows a new device an empty state: DeviceUser, else, for a well-formed secret
// with no user yet, the user it would become, with no id, so owner-scoped reads find nothing. Never write as it.
func (s *Service) Visitor(ctx context.Context, cookieHeader string) (*User, error) {
	user, err := s.DeviceUser(ctx, cookieHeader)
	if user != nil || err != nil {
		return user, err
	}
	if secret, _ := ReadCookie(cookieHeader, DeviceCookie); !IsDeviceSecret(secret) {
		return nil, nil
	}
	return &User{Name: defaultName, Creator: DeviceCreates("creator", s.SignIn)}, nil
}

// EnsureDeviceUser is DeviceUser for a write: the device's user is made on its first write, so a visit that only looks
// leaves no row. Two first writes at once make one user: the loser of the device insert undoes the user it just made
// and reads the winner's.
func (s *Service) EnsureDeviceUser(ctx context.Context, cookieHeader string) (*User, error) {
	known, err := s.DeviceUser(ctx, cookieHeader)
	if known != nil || err != nil {
		return known, err
	}
	secret, _ := ReadCookie(cookieHeader, DeviceCookie)
	if !IsDeviceSecret(secret) {
		return nil, nil
	}
	tokenHash := Hash(secret)
	err = core.InTx(ctx, s.DB, func(tx pgx.Tx) error {
		var id string
		if err := tx.QueryRow(ctx, `INSERT INTO app_user (id, name) VALUES (uuidv7()::text, $1) RETURNING id`, defaultName).Scan(&id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `INSERT INTO device (token_hash, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, tokenHash, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			_, err = tx.Exec(ctx, `DELETE FROM app_user WHERE id = $1`, id)
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.deviceUser(ctx, tokenHash)
}

// RenameUser sets the name other seats see.
func (s *Service) RenameUser(ctx context.Context, userID, name string) error {
	_, err := s.DB.Exec(ctx, `UPDATE app_user SET name = $1, updated_at = now() WHERE id = $2`, name, userID)
	return err
}

// roomRow is what a Ctx takes from the campaign row: the id as stored, the owner and how the table sits. The id names
// the room's queue, its sockets and its rate limits, so it is never the client's spelling of it.
type roomRow struct {
	id    string
	owner *string
	mode  string
}

// room reads a campaign's stored id, owner and table mode. exists is false when there is no such campaign.
func (s *Service) room(ctx context.Context, campaignID string) (row roomRow, exists bool, err error) {
	err = s.DB.QueryRow(ctx, `SELECT id::text, owner_user_id, table_mode FROM campaign WHERE id = $1`, campaignID).
		Scan(&row.id, &row.owner, &row.mode)
	if errors.Is(err, pgx.ErrNoRows) {
		return roomRow{}, false, nil
	}
	return row, err == nil, err
}

// guestSeat is a guest token's seat and its token's hash (what the rate limits key a token seat by).
func (s *Service) guestSeat(ctx context.Context, token string) (*coreschema.Ctx, string, error) {
	if token == "" {
		return nil, "", nil
	}
	var tokenHash, campaignID, role string
	var actorID *string
	err := s.DB.QueryRow(ctx, `SELECT token_hash, campaign_id::text, role, actor_id::text FROM access_token
		WHERE token_hash = $1 AND revoked_at IS NULL`, Hash(token)).Scan(&tokenHash, &campaignID, &role, &actorID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	row, exists, err := s.room(ctx, campaignID)
	if err != nil || !exists {
		return nil, "", err
	}
	characters := []string{}
	if actorID != nil {
		characters = append(characters, *actorID)
	}
	return &coreschema.Ctx{
		CampaignID:      campaignID,
		CampaignOwnerID: row.owner,
		TableMode:       row.mode,
		Seat:            coreschema.Seat{Kind: coreschema.SeatToken, Role: role, CharacterIDs: characters},
	}, tokenHash, nil
}

// ResolveGuest is a guest token's seat, or nil.
func (s *Service) ResolveGuest(ctx context.Context, token string) (*coreschema.Ctx, error) {
	c, _, err := s.guestSeat(ctx, token)
	return c, err
}

// Resolved is a caller's seat at one table, and the key their rate limits share across sockets.
type Resolved struct {
	Ctx     coreschema.Ctx
	SeatKey string
}

// ResolveCtx is the caller at campaignID: a member (by device) first, else a token for that same campaign. OPEN AS ADMIN
// is not here: it is the socket's adminKey handshake.
func (s *Service) ResolveCtx(ctx context.Context, campaignID, cookieHeader string) (*Resolved, error) {
	user, err := s.DeviceUser(ctx, cookieHeader)
	if err != nil {
		return nil, err
	}
	if user != nil {
		row, exists, err := s.room(ctx, campaignID)
		if err != nil || !exists {
			return nil, err
		}
		var membershipID, role string
		var scopes []string
		err = s.DB.QueryRow(ctx, `SELECT id::text, role, scopes FROM membership WHERE campaign_id = $1 AND user_id = $2`,
			campaignID, user.UserID).Scan(&membershipID, &role, &scopes)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if err == nil {
			characters, err := s.heldCharacters(ctx, membershipID)
			if err != nil {
				return nil, err
			}
			userID := user.UserID
			return &Resolved{coreschema.Ctx{
				CampaignID:      row.id,
				UserID:          &userID,
				Creator:         user.Creator,
				CampaignOwnerID: row.owner,
				TableMode:       row.mode,
				Seat:            coreschema.Seat{Kind: coreschema.SeatMember, Role: role, Scopes: scopes, CharacterIDs: characters},
			}, row.id + ":" + userID}, nil
		}
	}
	token, _ := ReadCookie(cookieHeader, GuestCookie)
	guest, tokenID, err := s.guestSeat(ctx, token)
	if err != nil || guest == nil || guest.CampaignID != campaignID {
		return nil, err
	}
	return &Resolved{*guest, campaignID + ":" + tokenID}, nil
}

// Reseat is a seat taken at the handshake with the role and scopes its membership has now, or noSeatHere when its
// membership or its link is gone. The admin key's seat comes back as it is.
//
// ponytail: a token seat doesn't know which link it came by, so any live link to the same character (or any screen's)
// will do: a revoke takes them all. Carry the token's hash in Ctx if links are ever revoked one by one.
func Reseat(ctx context.Context, conn core.Conn, seated coreschema.Ctx) (coreschema.Ctx, error) {
	if seated.Seat.Kind == coreschema.SeatToken {
		var live bool
		err := conn.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM access_token WHERE campaign_id = $1 AND role = $2
			AND revoked_at IS NULL AND (actor_id IS NULL OR actor_id = ANY($3::uuid[])))`,
			seated.CampaignID, seated.Seat.Role, seated.Seat.CharacterIDs).Scan(&live)
		if err == nil && !live {
			err = coreschema.Fail("noSeatHere")
		}
		return seated, err
	}
	if seated.Seat.Kind != coreschema.SeatMember || seated.UserID == nil {
		return seated, nil
	}
	c := seated
	err := conn.QueryRow(ctx, `SELECT role, scopes FROM membership WHERE campaign_id = $1 AND user_id = $2`,
		c.CampaignID, *c.UserID).Scan(&c.Seat.Role, &c.Seat.Scopes)
	if errors.Is(err, pgx.ErrNoRows) {
		return seated, coreschema.Fail("noSeatHere")
	}
	return c, err
}

func (s *Service) heldCharacters(ctx context.Context, membershipID string) ([]string, error) {
	rows, err := s.DB.Query(ctx, `SELECT actor_id::text FROM membership_character WHERE membership_id = $1
		ORDER BY actor_id`, membershipID)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if out == nil {
		out = []string{}
	}
	return out, err
}
