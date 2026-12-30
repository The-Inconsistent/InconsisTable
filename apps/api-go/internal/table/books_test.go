package table

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
	cs "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/coreschema"
)

// booksGateway counts the snapshots loaded and the campaign rows read.
func booksGateway(t *testing.T) (g *Gateway, server *httptest.Server, loads, rows *atomic.Int32) {
	t.Helper()
	g, server = testGateway(t, nil)
	loads, rows = new(atomic.Int32), new(atomic.Int32)
	load, bookRoom := g.load, g.bookRoom
	g.load = func(ctx context.Context, campaignID string) (*Loaded, error) {
		loads.Add(1)
		return load(ctx, campaignID)
	}
	g.bookRoom = func(ctx context.Context, campaignID string) (string, *string, error) {
		rows.Add(1)
		return bookRoom(ctx, campaignID)
	}
	return g, server, loads, rows
}

// serve announces one source and waits until the server is past it: the event has no ack, so a broken action sent after
// it on the same socket answers in its place. It returns the frames that came before that answer.
func serve(t *testing.T, c *rawClient, source string) string {
	t.Helper()
	c.emit(t, 1, "book:serving", map[string]any{"sources": []string{source}})
	c.emit(t, 2, "action", map[string]any{"type": "nope"})
	var seen strings.Builder
	for {
		f := c.expect(t, "")
		if strings.HasPrefix(f, "432[") {
			return seen.String()
		}
		seen.WriteString(f)
	}
}

func TestBookServingFromAPlayerOrAScreenLoadsNoSnapshotAndAnnouncesNothing(t *testing.T) {
	for _, who := range []string{"player", "screen"} {
		t.Run(who, func(t *testing.T) {
			_, server, loads, rows := booksGateway(t)
			c := joined(t, server, who)
			for range 3 {
				if seen := serve(t, c, "src"); strings.Contains(seen, `"src"`) {
					t.Fatalf("announced: %s", seen)
				}
			}
			if loads.Load() != 1 || rows.Load() != 3 {
				t.Fatalf("want the first snapshot and 3 row reads, got %d and %d", loads.Load(), rows.Load())
			}
		})
	}
}

func TestBookServingFromAGMAnnouncesWithoutLoadingTheSnapshot(t *testing.T) {
	_, server, loads, _ := booksGateway(t)
	c := joined(t, server, "gm")
	c.emit(t, 1, "book:serving", map[string]any{"sources": []string{"src"}})
	c.expect(t, `42["book:available",{"sources":["src"]}`)
	if loads.Load() != 1 {
		t.Fatalf("want the first snapshot only, got %d loads", loads.Load())
	}
}

func TestBookServingPastTheReadLimitReadsAndAnnouncesNothing(t *testing.T) {
	g, server, _, rows := booksGateway(t)
	g.allowRead = core.NewLimiter(1, time.Minute)
	c := joined(t, server, "gm")
	if seen := serve(t, c, "first"); !strings.Contains(seen, `"first"`) {
		t.Fatalf("the first was not announced: %s", seen)
	}
	if seen := serve(t, c, "second"); strings.Contains(seen, `"second"`) {
		t.Fatalf("announced past the limit: %s", seen)
	}
	if rows.Load() != 1 {
		t.Fatalf("want 1 row read, got %d", rows.Load())
	}
}

func TestBookServingIsRefusedWhenTheRowCannotBeRead(t *testing.T) {
	g, server, _, _ := booksGateway(t)
	g.bookRoom = func(context.Context, string) (string, *string, error) { return "", nil, pgx.ErrNoRows }
	if seen := serve(t, joined(t, server, "gm"), "src"); strings.Contains(seen, `"src"`) {
		t.Fatalf("announced: %s", seen)
	}
}

func TestBookRoomReadsTheCampaignRow(t *testing.T) {
	dbtest.Tx(t, dbtest.Open(t), func(tx pgx.Tx) {
		ctx := context.Background()
		room := dbtest.NewRoom(t, tx)
		mode, owner, err := bookRoom(ctx, tx, room.ID)
		if err != nil || mode != cs.TableModeGM || owner == nil || *owner != room.Owner {
			t.Fatalf("got %q, %v, %v", mode, owner, err)
		}
		dbtest.Exec(t, tx, `UPDATE campaign SET table_mode = 'gmless', owner_user_id = NULL WHERE id = $1`, room.ID)
		if mode, owner, err = bookRoom(ctx, tx, room.ID); err != nil || mode != "gmless" || owner != nil {
			t.Fatalf("got %q, %v, %v", mode, owner, err)
		}
		if _, _, err = bookRoom(ctx, tx, testCampaign); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("a missing room answered %v", err)
		}
	})
}
