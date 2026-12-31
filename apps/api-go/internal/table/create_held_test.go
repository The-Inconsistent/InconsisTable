package table

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/auth"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// A character made in a room without a GM is its creator's (docs/adr/0009-table-modes.md), and an open socket keeps the
// characters its handshake read: these run the real gateway over sockets, on committed rows (issue #415).

type liveRoom struct {
	server        *httptest.Server
	id            string
	owner, player string // Cookie headers
	held          string // the player's character
}

func newLiveRoom(t *testing.T, mode string) *liveRoom {
	t.Helper()
	db := dbtest.Open(t)
	ctx := context.Background()
	service := &auth.Service{DB: db}
	r := &liveRoom{owner: auth.DeviceCookie + "=" + auth.NewSecret(), player: auth.DeviceCookie + "=" + auth.NewSecret()}
	owner := dbtest.Must[*auth.User](t)(service.EnsureDeviceUser(ctx, r.owner))
	player := dbtest.Must[*auth.User](t)(service.EnsureDeviceUser(ctx, r.player))
	t.Cleanup(func() {
		_, _ = db.Exec(ctx, `DELETE FROM campaign WHERE owner_user_id = $1`, owner.UserID)
		_, _ = db.Exec(ctx, `DELETE FROM ruleset WHERE owner_user_id = $1`, owner.UserID)
		_, _ = db.Exec(ctx, `DELETE FROM app_user WHERE id = ANY($1)`, []string{owner.UserID, player.UserID})
	})
	if err := core.InTx(ctx, db, func(tx pgx.Tx) error {
		room := dbtest.Room{Owner: owner.UserID}
		room.ID = dbtest.Scalar[string](t, tx, `INSERT INTO campaign (name, owner_user_id, table_mode) VALUES ('Room', $1, $2) RETURNING id::text`,
			owner.UserID, mode)
		role := "player"
		if mode == cs.TableModeGM {
			role = "gm"
		}
		dbtest.Exec(t, tx, `INSERT INTO membership (campaign_id, user_id, role) VALUES ($1, $2, $3)`, room.ID, owner.UserID, role)
		var manifest map[string]any
		if err := json.Unmarshal([]byte(modeFixture(t, "gm", "gmless", "solo")), &manifest); err != nil {
			return err
		}
		manifest["creation"] = []any{map[string]any{"id": "born", "label": "Born", "actor": "character", "kind": "fields",
			"fields": []any{"level"}, "cite": "Fixture p.2"}}
		body, err := json.Marshal(manifest)
		if err != nil {
			return err
		}
		room.Pin(t, tx, string(body))
		r.id, r.held = room.ID, room.Actor(t, tx, "pc", "Lyra", "character")
		room.Seat(t, tx, player.UserID, r.held)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	g := NewGateway(db, service, nil, nil)
	r.server = httptest.NewServer(g)
	t.Cleanup(func() {
		r.server.Close()
		g.Close()
	})
	return r
}

func (r *liveRoom) join(t *testing.T, cookie string) *rawClient {
	t.Helper()
	c := dialAs(t, r.server, map[string]any{"campaignId": r.id}, cookie)
	c.expect(t, "40{")
	c.expect(t, `42["book:available"`) // the last frame of a join: the first snapshot is read
	return c
}

// act sends an action and returns its ack.
func (c *rawClient) act(t *testing.T, id int, action map[string]any) map[string]any {
	t.Helper()
	c.emit(t, id, "action", action)
	return c.ack(t, id)
}

// quiet fails on a disconnect packet or a close within the time a delayed kick takes, and returns the frames it read.
func (c *rawClient) quiet(t *testing.T) []string {
	t.Helper()
	var frames []string
	deadline := time.After(3 * KickGrace)
	for {
		select {
		case f := <-c.frames:
			if strings.HasPrefix(f, "41") {
				t.Fatal("the socket was kicked")
			}
			frames = append(frames, f)
		case <-c.closed:
			t.Fatal("the socket closed")
		case <-deadline:
			return frames
		}
	}
}

func TestWithoutAGMANewCharacterIsPlayableOnceItsCreatorReconnects(t *testing.T) {
	for mode, create := range map[string]map[string]any{
		cs.TableModeGMLess: {"type": "actor.create", "kind": "pc", "name": "Wren", "entityType": "character"},
		cs.TableModeSolo:   {"type": "actor.create", "name": "Wren"}, // untyped, and a pc by default
	} {
		t.Run(mode, func(t *testing.T) {
			r := newLiveRoom(t, mode)
			tablet, phone := r.join(t, r.owner), r.join(t, r.owner)
			made := tablet.act(t, 1, create) // the ack comes before the kick
			if made["ok"] != true {
				t.Fatalf("create: %v", made)
			}
			// Both of the creator's sockets held the old list; each goes, and the web reloads on this packet.
			for _, c := range []*rawClient{tablet, phone} {
				c.expect(t, "41")
				c.expectClosed(t)
			}
			again := r.join(t, r.owner)
			if got := again.act(t, 1, map[string]any{"type": "actor.rename", "id": made["id"], "name": "Wren Hale"}); got["ok"] != true {
				t.Errorf("rename: %v", got)
			}
			if create["entityType"] != nil {
				build := map[string]any{"type": "actor.build", "actorId": made["id"], "answers": map[string]any{"born": map[string]any{"level": 2}}}
				if got := again.act(t, 2, build); got["ok"] != true {
					t.Errorf("build: %v", got)
				}
			}
			again.quiet(t) // one reconnect, not a loop
		})
	}
}

func TestACreatorsReconnectLeavesTheOtherSeatsAlone(t *testing.T) {
	r := newLiveRoom(t, cs.TableModeGMLess)
	owner, player := r.join(t, r.owner), r.join(t, r.player)
	issued := owner.act(t, 1, map[string]any{"type": "screen.issue"})
	screen := r.join(t, auth.GuestCookie+"="+issued["token"].(string))
	player.quiet(t) // the state screen.issue sent

	made := owner.act(t, 2, map[string]any{"type": "actor.create", "kind": "pc", "name": "Wren", "entityType": "character"})
	owner.expect(t, "41")
	owner = r.join(t, r.owner)
	for name, c := range map[string]*rawClient{"player": player, "screen": screen} {
		var states []string
		for _, f := range c.quiet(t) {
			if strings.HasPrefix(f, `42["state"`) {
				states = append(states, f)
			}
		}
		if len(states) != 1 || !strings.Contains(states[0], `"Wren"`) {
			t.Errorf("%s: want the one state the create broadcasts, got %d", name, len(states))
		}
	}
	// On the socket it opened before the create, the player still plays their own character and not the new one.
	if got := player.act(t, 3, map[string]any{"type": "actor.rename", "id": r.held, "name": "Lyra Vale"}); got["ok"] != true {
		t.Errorf("their own character: %v", got)
	}
	if got := player.act(t, 4, map[string]any{"type": "actor.rename", "id": made["id"], "name": "Mine"}); got["code"] != "notYourCharacter" {
		t.Errorf("the creator's character: %v", got)
	}
}

func TestACreateThatSeatsNobodyKicksNobody(t *testing.T) {
	for name, x := range map[string]struct{ mode, kind string }{
		"a character with a GM": {cs.TableModeGM, "pc"},
		"a creature without":    {cs.TableModeGMLess, "creature"},
	} {
		t.Run(name, func(t *testing.T) {
			r := newLiveRoom(t, x.mode)
			owner, player := r.join(t, r.owner), r.join(t, r.player)
			if got := owner.act(t, 1, map[string]any{"type": "actor.create", "kind": x.kind, "name": "Wren"}); got["ok"] != true {
				t.Fatal(got)
			}
			owner.quiet(t)
			player.quiet(t)
		})
	}
	// A refused create kicks nobody either: only the owner makes characters without a GM.
	r := newLiveRoom(t, cs.TableModeGMLess)
	player := r.join(t, r.player)
	if got := player.act(t, 1, map[string]any{"type": "actor.create", "name": "Wren"}); got["code"] != "noPermission" {
		t.Fatal(got)
	}
	player.quiet(t)
	// The admin key's seat holds no characters.
	admin := cs.Ctx{TableMode: cs.TableModeGMLess, Seat: cs.Seat{Kind: cs.SeatAdmin}}
	if k := KicksOf(admin, cs.Action{"type": "actor.create", "kind": "pc"}); len(k) != 0 {
		t.Errorf("admin: %v", k)
	}
}
