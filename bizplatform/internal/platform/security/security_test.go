package security

import (
	"strings"
	"testing"
	"time"
)

func TestTokenRoundTrip(t *testing.T) {
	tk := NewTokens([]byte("test-secret-that-is-long-enough-123456"))
	now := time.Now()
	raw, err := tk.Sign(Claims{UserID: "u1", Name: "Bold", Perms: []string{"products:read"}, ExpiresAt: now.Add(time.Minute).Unix()})
	if err != nil {
		t.Fatal(err)
	}
	c, err := tk.Verify(raw, now)
	if err != nil {
		t.Fatalf("valid token rejected: %v", err)
	}
	if c.UserID != "u1" || !c.Has("products:read") || c.Has("products:write") {
		t.Fatalf("wrong claims: %+v", c)
	}
}

func TestTokenRejectsBadTokens(t *testing.T) {
	tk := NewTokens([]byte("test-secret-that-is-long-enough-123456"))
	other := NewTokens([]byte("another-secret-that-is-long-enough-99"))
	now := time.Now()
	good, _ := tk.Sign(Claims{UserID: "u1", ExpiresAt: now.Add(time.Minute).Unix()})
	expired, _ := tk.Sign(Claims{UserID: "u1", ExpiresAt: now.Add(-time.Second).Unix()})
	parts := strings.Split(good, ".")

	cases := map[string]string{
		"expired": expired,
		"other secret": func() string {
			s, _ := other.Sign(Claims{UserID: "u1", ExpiresAt: now.Add(time.Minute).Unix()})
			return s
		}(),
		"changed payload": parts[0] + "." + parts[1] + "x." + parts[2],
		"alg none":        "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0." + parts[1] + ".",
		"garbage":         "abc",
	}
	for name, raw := range cases {
		if _, err := tk.Verify(raw, now); err == nil {
			t.Errorf("%s: token was accepted", name)
		}
	}
}

func TestPassword(t *testing.T) {
	hash, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "pbkdf2-sha256$600000$") {
		t.Fatalf("unexpected hash format: %s", hash)
	}
	if !CheckPassword(hash, "correct horse battery") {
		t.Fatal("right password rejected")
	}
	if CheckPassword(hash, "wrong password") {
		t.Fatal("wrong password accepted")
	}
	if CheckPassword("not-a-hash", "x") {
		t.Fatal("broken hash accepted")
	}
}

func TestRefreshToken(t *testing.T) {
	tok, hash, err := NewRefreshToken()
	if err != nil {
		t.Fatal(err)
	}
	if HashToken(tok) != hash || len(hash) != 64 {
		t.Fatal("refresh token hash mismatch")
	}
}

func TestTempPassword(t *testing.T) {
	seen := map[string]bool{}
	for range 50 {
		pw, err := NewTempPassword()
		if err != nil {
			t.Fatal(err)
		}
		if len(pw) != 14 || pw[4] != '-' || pw[9] != '-' {
			t.Fatalf("bad shape: %q", pw)
		}
		if strings.ContainsAny(pw, "01ilo") {
			t.Fatalf("has look-alike letters: %q", pw)
		}
		if seen[pw] {
			t.Fatalf("repeated: %q", pw)
		}
		seen[pw] = true
	}
}
