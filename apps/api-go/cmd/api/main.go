// Command api is the InconsisTable api (docs/adr/0008-go-api.md). It applies the embedded migrations at boot.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/admin"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/auth"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/campaign"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/codex"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	charlib "github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/library"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/module"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/pack"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/roomdoc"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/table"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func run() error {
	if err := core.CheckAdminKey(os.Getenv("ADMIN_KEY")); err != nil {
		return err
	}
	ctx := context.Background()
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		log.Fatal("DATABASE_URL is not set")
	}
	db, err := core.Open(ctx, databaseURL)
	if err != nil {
		return err
	}
	defer db.Close()
	if err := core.RunMigrations(ctx, db); err != nil {
		return err
	}

	// Read once at boot: a bad config refuses to boot; no config means sign-in is off.
	signInConfig, err := auth.LoadSignInConfig(os.Getenv)
	if err != nil {
		return err
	}

	authService := &auth.Service{DB: db, SignIn: signInConfig != nil}
	if authService.SignIn {
		if err := auth.DropAnonymousOffers(ctx, db); err != nil {
			return err
		}
	}
	rooms := &campaign.Service{DB: db, Auth: authService}

	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	// ServeMux answered /api/lobby/ with the 404 below; Gin would redirect it.
	router.RedirectTrailingSlash = false
	// For the platform's restart check. Unauthenticated; answers 200 or 503 and never says why.
	route(router, "GET", "/api/health", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := db.Ping(r.Context()); err != nil {
			core.WriteJSON(w, http.StatusServiceUnavailable, map[string]any{"statusCode": 503, "message": "Service Unavailable"})
		}
	}))
	route(router, "POST", "/api/campaigns", core.Serve(rooms.Create))
	route(router, "GET", "/api/lobby", core.Serve(rooms.Lobby))
	route(router, "PATCH", "/api/me", core.Serve(rooms.Rename))
	route(router, "GET", "/api/campaigns/:id/me", core.Serve(rooms.Me))
	route(router, "GET", "/api/campaigns/:id/next.ics", core.Serve(rooms.NextIcs))
	route(router, "POST", "/api/join", core.Serve(rooms.Join))
	route(router, "GET", "/api/guest", core.Serve(rooms.Guest))
	router.NoRoute(func(c *gin.Context) {
		core.WriteJSON(c.Writer, http.StatusNotFound, map[string]any{
			"statusCode": 404, "error": "Not Found", "message": "Cannot " + c.Request.Method + " " + c.Request.URL.Path,
		})
	})

	// The table socket. Like socket.io under Nest it sits beside the REST guards, not behind them: its polling POSTs
	// carry no Fetch Metadata from scripts, and its own door is the handshake (CORS with WEB_ORIGIN, the connect limit,
	// the seat).
	// Admin-key calls, right or wrong key alike, REST and socket handshakes together, so the key can't be guessed at speed.
	adminKey := core.NewLimiter(20, time.Minute)
	gateway := table.NewGateway(db, authService, core.WebOrigins(os.Getenv("WEB_ORIGIN")), adminKey)
	defer gateway.Close()

	// Invites: accepting one runs in the table's queue and rebroadcasts like an action.
	rooms.Mutate = gateway.Mutate
	route(router, "GET", "/api/invites/:code", core.Serve(rooms.Invite))
	route(router, "POST", "/api/invites/:code/accept", core.Serve(rooms.Accept))

	// The owner-scoped library, the admin console, and the rules a seat reads.
	library := &pack.Service{DB: db, Auth: authService}
	console := &admin.Service{DB: db, Table: gateway}
	route(router, "POST", "/api/rulesets", core.Serve(library.ImportRuleset))
	route(router, "GET", "/api/rulesets", core.Serve(library.Rulesets))
	route(router, "GET", "/api/rulesets/:id/export", core.Serve(library.ExportRuleset))
	route(router, "POST", "/api/packs", core.Serve(library.ImportPack))
	route(router, "GET", "/api/packs", core.Serve(library.Packs))
	route(router, "GET", "/api/packs/:id/export", core.Serve(library.Export))
	route(router, "POST", "/api/packs/:id/hide", core.Serve(library.Hide))
	route(router, "POST", "/api/worlds", core.Serve(library.ImportWorld))
	// A room document as a new room of the caller's (house decision #74).
	roomDocs := &roomdoc.Service{DB: db, Auth: authService}
	route(router, "POST", "/api/campaigns/import", core.Serve(roomDocs.Import))
	// The room's document, for its owner running it and for the admin key (house decision #103).
	route(router, "GET", "/api/campaigns/:id/export", core.Serve(roomDocs.Export))
	route(router, "GET", "/api/admin/campaigns/:id/export", core.Serve(roomDocs.AdminExport))
	// The character library: a user's own characters outside any room (house decision #104).
	characters := &charlib.Service{DB: db, Auth: authService}
	route(router, "GET", "/api/library", core.Serve(characters.List))
	route(router, "POST", "/api/library", core.Serve(characters.Create))
	route(router, "POST", "/api/library/from-room", core.Serve(characters.FromRoom))
	route(router, "GET", "/api/library/:id", core.Serve(characters.Get))
	route(router, "GET", "/api/library/:id/rules", core.Serve(characters.Rules))
	route(router, "PATCH", "/api/library/:id", core.Serve(characters.Patch))
	route(router, "DELETE", "/api/library/:id", core.Serve(characters.Delete))
	route(router, "GET", "/api/worlds", core.Serve(library.Worlds))
	route(router, "GET", "/api/worlds/:id/export", core.Serve(library.ExportWorld))
	route(router, "POST", "/api/worlds/:id/hide", core.Serve(library.HideWorld))
	// Game modules: one file brings in a whole game, and a room is made from one in one step (house decisions #122-#125).
	modules := &module.Service{Library: library}
	route(router, "POST", "/api/modules", core.Serve(modules.Import))
	route(router, "GET", "/api/modules", core.Serve(modules.List))
	route(router, "GET", "/api/modules/:id/export", core.Serve(modules.Export))
	route(router, "POST", "/api/modules/:id/hide", core.Serve(modules.Hide))
	route(router, "POST", "/api/campaigns/from-module", core.Serve(modules.Room))
	route(router, "GET", "/api/admin/campaigns", core.Serve(console.Campaigns))
	route(router, "POST", "/api/admin/campaigns/:id/action", core.Serve(console.Action))
	route(router, "GET", "/api/admin/packs", core.Serve(console.Packs))
	route(router, "POST", "/api/admin/packs/:id/disable", core.Serve(console.DisablePack))
	route(router, "POST", "/api/admin/worlds/:id/disable", core.Serve(console.DisableWorld))
	route(router, "GET", "/api/admin/events", core.Serve(console.Events))
	route(router, "GET", "/api/admin/users", core.Serve(console.Users))
	route(router, "DELETE", "/api/admin/users/:id/seats", core.Serve(console.RemoveSeats))
	route(router, "GET", "/api/campaigns/:id/rules", core.Serve(library.Rules))
	route(router, "GET", "/api/campaigns/:id/catalogue", core.Serve(library.Catalogue))

	// Pictures on codex entries: bytes go by REST, attaching and showing them are actions (house decision #70).
	pictures := &codex.Pictures{DB: db, Auth: authService}
	route(router, "POST", "/api/campaigns/:id/images", core.Serve(pictures.Upload))
	// An actor's picture (house decision #155): the seat holding it or its GM side uploads, actor.picture attaches.
	route(router, "POST", "/api/campaigns/:id/actors/:actorId/images", core.Serve(pictures.UploadForActor))
	route(router, "GET", "/api/campaigns/:id/images/:imageId", core.Serve(pictures.Serve))

	// Signing in through InconsisID, and the signed-in account's page.
	signIn := &auth.SignInRoutes{Auth: authService, Sockets: gateway}
	if signInConfig != nil {
		signIn.Flows = &auth.Flows{Config: *signInConfig, DB: db}
		// Discovery now, so a misconfigured provider shows in the boot log; sign-in retries it on first use either way.
		if _, err := signIn.Flows.IDP(ctx); err != nil {
			log.Printf("sign-in: %v (%v)", err, errors.Unwrap(err))
		}
	}
	route(router, "GET", "/api/auth/me", core.Serve(signIn.Me))
	route(router, "POST", "/api/auth/login", core.Serve(signIn.Login))
	route(router, "GET", "/api/auth/callback", core.Serve(signIn.Callback))
	route(router, "POST", "/api/auth/logout", core.Serve(signIn.Logout))
	route(router, "POST", "/api/auth/backchannel-logout", core.Serve(signIn.BackchannelLogout))
	route(router, "GET", "/api/account", core.Serve(signIn.Account))
	route(router, "PATCH", "/api/account", core.Serve(signIn.RenameAccount))

	rest := guarded(router, adminKey)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if under(r.URL.Path, "/socket.io") {
			gateway.ServeHTTP(w, r)
			return
		}
		rest.ServeHTTP(w, r)
	})

	address := ":" + env("PORT", "4000")
	log.Printf("listening on %s", address)
	return http.ListenAndServe(address, handler)
}

// route mounts a net/http handler on Gin and copies Gin's params into r.PathValue, so the services never see Gin.
func route(router *gin.Engine, method, path string, h http.Handler) {
	serve := func(c *gin.Context) {
		for _, p := range c.Params {
			c.Request.SetPathValue(p.Key, p.Value)
		}
		h.ServeHTTP(c.Writer, c.Request)
	}
	router.Handle(method, path, serve)
	// ServeMux answered HEAD on every GET route.
	if method == http.MethodGet {
		router.Handle(http.MethodHead, path, serve)
	}
}

func under(path string, prefixes ...string) bool {
	for _, prefix := range prefixes {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			return true
		}
	}
	return false
}

// guarded puts the limits and the CSRF check in front of every route, before any body is read, so a flood is refused
// cheaply. The order and numbers are those the NestJS api had (docs/adr/0008-go-api.md).
func guarded(next http.Handler, adminKey *core.Limiter) http.Handler {
	// The unauthenticated door: 60/min leaves room for a whole table of phones behind one NAT.
	door := core.NewLimiter(60, time.Minute)
	// Signing in and out, /api/auth/me and the provider's back-channel logout.
	signIn := core.NewLimiter(60, time.Minute)
	// ponytail: per-IP window; key it by the device user once imports and the library land.
	signedIn := core.NewLimiter(120, time.Minute)
	// ponytail: per-IP like the rest; per user once the limiter is keyed by device user.
	imports := core.NewLimiter(20, time.Minute)
	// Auspex's picture uploads: 20 a minute (per caller there; per IP here, like the imports).
	uploads := core.NewLimiter(20, time.Minute)
	webOrigins := core.WebOrigins(os.Getenv("WEB_ORIGIN"))

	tooMany := func(w http.ResponseWriter, message string) {
		core.WriteJSON(w, http.StatusTooManyRequests, map[string]string{"message": message})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, ip := r.URL.Path, core.ClientIP(r)
		const slowDown = "Too many requests. Wait a minute."
		if under(path, "/api/join", "/api/guest", "/api/invites") && !door.Allow(ip) {
			tooMany(w, slowDown)
			return
		}
		if under(path, "/api/auth") && !signIn.Allow(ip) {
			tooMany(w, slowDown)
			return
		}
		if under(path, "/api/lobby", "/api/me", "/api/account", "/api/campaigns", "/api/admin", "/api/rulesets", "/api/packs", "/api/worlds", "/api/modules", "/api/library") && !signedIn.Allow(ip) {
			tooMany(w, slowDown)
			return
		}
		if under(path, "/api") && r.Header.Get("X-Admin-Key") != "" && !adminKey.Allow(ip) {
			tooMany(w, slowDown)
			return
		}
		if under(path, "/api/rulesets", "/api/packs", "/api/worlds", "/api/modules", "/api/campaigns/import") && r.Method == http.MethodPost && !imports.Allow(ip) {
			tooMany(w, "Too many imports. Wait a minute.")
			return
		}
		// A room's export reads the whole room, pictures and all: held to the imports' window.
		if under(path, "/api/campaigns", "/api/admin/campaigns") && strings.HasSuffix(path, "/export") && !imports.Allow(ip) {
			tooMany(w, "Too many exports. Wait a minute.")
			return
		}
		if under(path, "/api/campaigns") && strings.HasSuffix(path, "/images") && r.Method == http.MethodPost && !uploads.Allow(ip) {
			tooMany(w, "Too many uploads. Wait a minute.")
			return
		}
		if core.CrossSiteWrite(r, webOrigins) {
			core.WriteJSON(w, http.StatusForbidden, map[string]string{"message": "Cross-site request refused."})
			return
		}
		next.ServeHTTP(w, r)
	})
}
