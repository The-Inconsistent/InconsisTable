package table

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// sessionGateway seats "signed" through a session that ends at endsAt, and anyone else as testGateway does.
func sessionGateway(t *testing.T, endsAt time.Time) (*Gateway, *httptest.Server) {
	t.Helper()
	g, server := testGateway(t, nil)
	resolve := g.resolve
	g.resolve = func(ctx context.Context, r *http.Request, handshake map[string]any) (*seat, error) {
		if handshake["who"] != "signed" {
			return resolve(ctx, r, handshake)
		}
		userID := "signed"
		return &seat{ctx: cs.Ctx{CampaignID: testCampaign, UserID: &userID, Seat: seats()["player"]}, seatKey: "signed",
			session: &seatSession{tokenHash: "hash", endsAt: endsAt}}, nil
	}
	g.sessionLive = func(context.Context, string) (bool, error) { return true, nil }
	return g, server
}

func (c *rawClient) expectClosed(t *testing.T) {
	t.Helper()
	select {
	case <-c.closed:
	case <-time.After(2 * time.Second):
		t.Fatal("the transport stayed open")
	}
}

func TestAQuietSocketEndsWithItsSession(t *testing.T) {
	endsAt := time.Now().Add(400 * time.Millisecond)
	g, server := sessionGateway(t, endsAt)
	plain := joined(t, server, "player")
	signed := joined(t, server, "signed")
	signed.expect(t, "41")
	if time.Now().Before(endsAt) {
		t.Fatal("disconnected before the session ended")
	}
	signed.expectClosed(t)
	if left := g.socketsIn(sessionRoom("hash")); len(left) != 0 {
		t.Fatalf("%d sockets left in the session's room", len(left))
	}
	if left := g.socketsIn(room(testCampaign)); len(left) != 1 {
		t.Fatalf("want the socket without a session alone in the room, got %d", len(left))
	}
	if err := g.broadcast(testCampaign, Touches{State: true}); err != nil {
		t.Fatal(err)
	}
	plain.expect(t, `42["state"`)
	for len(signed.frames) > 0 {
		t.Errorf("a frame after the disconnect packet: %s", <-signed.frames)
	}
}

func TestASessionAlreadyOverDropsTheSocketAtOnce(t *testing.T) {
	_, server := sessionGateway(t, time.Now().Add(-time.Minute))
	c := dial(t, server, map[string]any{"who": "signed"})
	c.expect(t, "41")
	c.expectClosed(t)
}

// An event that arrives past the limit before the timer has run is refused, and the refusal reaches the socket first.
func TestAnEventPastTheSessionsEndIsRefusedThenTheSocketGoes(t *testing.T) {
	g, server := sessionGateway(t, time.Now().Add(time.Hour))
	c := joined(t, server, "signed")
	seatOf(g.socketsIn(sessionRoom("hash"))[0]).session.endsAt = time.Now().Add(-time.Second)
	c.emit(t, 1, "action", map[string]any{"type": "encounter.start"})
	if got := c.ack(t, 1); got["code"] != "unauthorized" {
		t.Fatalf("answered %v", got)
	}
	c.expect(t, "41")
	c.expectClosed(t)
}

// The timer and an event at the limit (sessionEnded) may both kick the socket.
func TestTwoKicksOfOneSocketAreAsOne(t *testing.T) {
	g, server := sessionGateway(t, time.Now().Add(time.Hour))
	c := joined(t, server, "signed")
	s := g.socketsIn(sessionRoom("hash"))[0]
	go g.kickSocket(s)
	g.kickSocket(s)
	c.expect(t, "41")
	c.expectClosed(t)
	joined(t, server, "player") // still serving
}
