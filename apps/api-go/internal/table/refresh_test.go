package table

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// What each socket is sent after an action whose change shows in both snapshots (issue #420).

// liveGateway is testGateway over the play's transaction: the real ApplyAction and LoadSnapshot.
func liveGateway(p *play, ctxs map[string]cs.Ctx) *httptest.Server {
	g, server := testGateway(p.t, func(ctx context.Context, c cs.Ctx, a cs.Action) (Result, error) {
		return ApplyAction(ctx, p.tx, c, a)
	})
	g.resolve = func(_ context.Context, _ *http.Request, handshake map[string]any) (*seat, error) {
		who, _ := handshake["who"].(string)
		return &seat{ctx: ctxs[who], seatKey: who}, nil
	}
	g.load = func(ctx context.Context, campaignID string) (*Loaded, error) {
		return LoadSnapshot(ctx, p.tx, campaignID)
	}
	return server
}

// sent reads one `state` and one `codex` frame, in that order, as a broadcast of both emits them.
func (c *rawClient) sent(t *testing.T) (state cs.LiveState, codex cs.Codex) {
	t.Helper()
	read := func(event string, into any) {
		t.Helper()
		prefix := `42["` + event + `",`
		f := c.expect(t, `42["`)
		for strings.HasPrefix(f, `42["book:`) {
			f = c.expect(t, `42["`)
		}
		body, ok := strings.CutPrefix(f, prefix)
		if !ok {
			t.Fatalf("want a %s frame, got %.60s", event, f)
		}
		if err := json.Unmarshal([]byte(strings.TrimSuffix(body, "]")), into); err != nil {
			t.Fatal(err)
		}
	}
	read("state", &state)
	read("codex", &codex)
	return state, codex
}

func TestTakingBackASceneStartSendsBothSnapshots(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		p := newPlay(t, tx)
		gm := p.room.GM()
		ana := p.room.Seat(t, tx, dbtest.User(t, tx, "Ana"), p.character("Ash", 1))
		npc := p.send(gm, map[string]any{"type": "codex.save", "kind": "npc", "title": "Keeper"}).ID
		scene := p.send(gm, map[string]any{"type": "codex.save", "kind": "scene", "title": "Gate", "prep": map[string]any{
			"roster": []any{}, "tests": []any{}, "pools": []any{}, "exits": []any{},
			"reveals": []any{map[string]any{"id": "ra", "label": "Line A", "entryId": npc}},
		}}).ID
		p.send(gm, map[string]any{"type": "clock.create", "name": "Alarm", "visibility": "party", "entryId": npc})

		server := liveGateway(p, map[string]cs.Ctx{"gm": gm, "ana": ana})
		gmSocket, anaSocket := dial(t, server, map[string]any{"who": "gm"}), dial(t, server, map[string]any{"who": "ana"})
		for _, c := range []*rawClient{gmSocket, anaSocket} {
			c.expect(t, "40{")
			c.sent(t)
		}
		// act sends one action as the GM and returns what the GM and the player are sent for it.
		ackID := 0
		act := func(action map[string]any) (cs.LiveState, cs.Codex, cs.LiveState, cs.Codex, map[string]any) {
			t.Helper()
			ackID++
			gmSocket.emit(t, ackID, "action", action)
			gmState, gmCodex := gmSocket.sent(t)
			anaState, anaCodex := anaSocket.sent(t)
			ack := gmSocket.ack(t, ackID)
			if ack["ok"] != true {
				t.Fatalf("%v: %s", action["type"], strconv.Quote(ack["error"].(string)))
			}
			return gmState, gmCodex, anaState, anaCodex, ack
		}

		_, _, anaState, anaCodex, ack := act(map[string]any{"type": "scene.begin", "sceneId": scene})
		if len(anaCodex.Entries) != 1 || len(anaState.Clocks) != 1 || anaState.Clocks[0].EntryID == nil || *anaState.Clocks[0].EntryID != npc {
			t.Fatalf("begun: the revealed entry and its clock's link reach the player: %+v %+v", anaCodex.Entries, anaState.Clocks)
		}
		begin := ack["id"].(string)
		// spotlight.show sends both too.
		if gmState, _, anaState, _, _ := act(map[string]any{"type": "spotlight.show", "entryId": npc}); gmState.Spotlight == nil || anaState.Spotlight == nil {
			t.Fatal("the card is up")
		}

		gmState, _, anaState, anaCodex, _ := act(map[string]any{"type": "scene.undoBegin", "beginId": begin})
		if gmState.Spotlight != nil || anaState.Spotlight != nil {
			t.Fatalf("the card is down: %+v %+v", gmState.Spotlight, anaState.Spotlight)
		}
		if len(anaCodex.Entries) != 0 || len(anaState.Clocks) != 1 || anaState.Clocks[0].EntryID != nil {
			t.Fatalf("sealed again, and the clock no longer names it: %+v %+v", anaCodex.Entries, anaState.Clocks)
		}
	})
}

// The codex is cut by the pinned ruleset's declarations, so pinning and unpinning send it too.
func TestPinningARulesetSendsBothSnapshots(t *testing.T) {
	for _, action := range []string{"campaign.setRuleset", "campaign.unpinRuleset"} {
		a := cs.Action{"type": action}
		if got := TouchesOf(a); got != (Touches{State: true, Codex: true}) {
			t.Errorf("%s: %+v", action, got)
		}
	}
}
