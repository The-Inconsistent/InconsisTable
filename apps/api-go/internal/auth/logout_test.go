package auth

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core"
	"github.com/The-Inconsistent/InconsisTable/apps/api-go/internal/core/dbtest"
)

// stubProvider is a provider that serves only discovery and its key, so a logout token can be received with no
// InconsisID running. sign makes a logout token with the given sub or sid.
func stubProvider(t *testing.T) (config SignInConfig, sign func(claims map[string]any) string) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	b64 := base64.RawURLEncoding.EncodeToString
	encode := func(v any) []byte {
		out, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	point, err := key.PublicKey.Bytes() // 0x04, x, y
	if err != nil {
		t.Fatal(err)
	}
	d, err := key.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	jwk := map[string]string{"kty": "EC", "crv": "P-256", "kid": "k", "x": b64(point[1:33]), "y": b64(point[33:])}

	mux := http.NewServeMux()
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		core.WriteJSON(w, http.StatusOK, map[string]any{
			"issuer": server.URL, "end_session_endpoint": server.URL + "/logout", "jwks_uri": server.URL + "/jwks",
			"authorization_response_iss_parameter_supported": true,
			"id_token_signing_alg_values_supported":          []string{"ES256"},
			"code_challenge_methods_supported":               []string{"S256"},
		})
	})
	public := encode(map[string]any{"keys": []any{jwk}})
	mux.HandleFunc("/jwks", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(public) })

	jwk["d"] = b64(d) // the client's own key; this test never uses it, so the provider's does
	config = SignInConfig{Issuer: server.URL, ClientID: devClientID, RedirectURI: "http://localhost:3000" + CallbackPath,
		PrivateJWK: encode(jwk)}
	return config, func(claims map[string]any) string {
		now := time.Now().Unix()
		all := map[string]any{"iss": server.URL, "aud": devClientID, "iat": now, "exp": now + 120, "jti": NewSecret(),
			"events": map[string]any{"http://schemas.openid.net/event/backchannel-logout": map[string]any{}}}
		for name, value := range claims {
			all[name] = value
		}
		signed := b64(encode(map[string]string{"alg": "ES256", "kid": "k", "typ": "logout+jwt"})) + "." + b64(encode(all))
		digest := sha256.Sum256([]byte(signed))
		r, s, err := ecdsa.Sign(rand.Reader, key, digest[:])
		if err != nil {
			t.Fatal(err)
		}
		signature := make([]byte, 64)
		r.FillBytes(signature[:32])
		s.FillBytes(signature[32:])
		return signed + "." + b64(signature)
	}
}

func TestALogoutWhoseSessionsCouldNotBeEndedCanBeSentAgain(t *testing.T) {
	db := dbtest.Open(t)
	config, sign := stubProvider(t)
	f := &Flows{Config: config, DB: db}
	ctx := context.Background()
	for _, by := range []string{"sid", "sub"} {
		t.Run(by, func(t *testing.T) {
			id := core.NewUUID()
			userID := link(t, db, config.Issuer, id)
			dropUsers(t, db, userID)
			session := issue(t, db, userID, id)
			sessions := func() int {
				return count(t, db, `SELECT count(*) FROM api_session WHERE user_id = $1`, userID)
			}

			// The delete fails for this session only: other packages use the same table at the same time.
			name := `"test_` + id + `"`
			drop := `DROP FUNCTION IF EXISTS ` + name + `() CASCADE`
			t.Cleanup(func() {
				if _, err := db.Exec(ctx, drop); err != nil {
					t.Error(err)
				}
			})
			if _, err := db.Exec(ctx, fmt.Sprintf(`
				CREATE FUNCTION %[1]s() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'not now'; END $$;
				CREATE TRIGGER %[1]s BEFORE DELETE ON api_session FOR EACH ROW WHEN (OLD.op_sid = '%[2]s')
					EXECUTE FUNCTION %[1]s()`, name, id)); err != nil {
				t.Fatal(err)
			}

			token := sign(map[string]any{by: id})
			ended, err := f.ReceiveLogout(ctx, token)
			var refused *Refused
			if err == nil || errors.As(err, &refused) {
				t.Fatalf("want an error that is not a refusal, got %v", err)
			}
			if ended != nil {
				t.Errorf("want no session reported as ended, got %v", ended)
			}
			if n := sessions(); n != 1 {
				t.Fatalf("want the session still there, got %d", n)
			}

			if _, err := db.Exec(ctx, drop); err != nil {
				t.Fatal(err)
			}
			ended, err = f.ReceiveLogout(ctx, token)
			if err != nil || !slices.Equal(ended, []string{Hash(session)}) {
				t.Errorf("the same token again: want the session ended, got %v %v", ended, err)
			}
			if n := sessions(); n != 0 {
				t.Errorf("want no session left, got %d", n)
			}
			_, err = f.ReceiveLogout(ctx, token)
			wantRefused(t, err, "replayed", "a third time")
		})
	}
}
