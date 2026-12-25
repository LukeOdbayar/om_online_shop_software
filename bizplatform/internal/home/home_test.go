package home

import (
	"strings"
	"testing"

	"bizplatform/internal/platform/security"
)

// "a b C" → todos a and b to do, C ticked.
func list(s string) []Todo {
	var out []Todo
	for _, k := range strings.Fields(s) {
		out = append(out, Todo{Key: k, Done: strings.ToUpper(k) == k})
	}
	return out
}

func TestPick(t *testing.T) {
	for _, c := range []struct {
		in, want string
		more     int
	}{
		{"", "", 0},
		{"a B c", "a B c", 0},
		{"a b c d e", "a b c", 2},
		{"A b C d e f", "b d e", 1}, // ticked ones never hide what still waits
		{"A B C D e", "A B e", 0},
		{"A B C D", "A B C", 0},
	} {
		got, more := pick(list(c.in), 3)
		keys := []string{}
		for _, x := range got {
			keys = append(keys, x.Key)
		}
		if s := strings.Join(keys, " "); s != c.want || more != c.more {
			t.Errorf("pick(%q) = %q, %d more; want %q, %d more", c.in, s, more, c.want, c.more)
		}
	}
}

func TestOnlyMyJobs(t *testing.T) {
	for perms, want := range map[string]bool{
		"services:read services:work":                true,  // installer
		"services:read services:write services:work": false, // seller, owner
		"services:read":                              false, // accountant
		"":                                           false,
	} {
		if got := onlyMyJobs(security.Claims{Perms: strings.Fields(perms)}); got != want {
			t.Errorf("onlyMyJobs(%q) = %v", perms, got)
		}
	}
}

func TestKey(t *testing.T) {
	const id = "0754ad8f-6b25-4d28-9a46-fce387152b17"
	for key, want := range map[string]bool{
		"return:" + id: true, "bill:" + id + ":2026-12": true, "jobpay:" + id: true,
		"": false, id: false, "other:" + id: false, "return:" + id + "x": false, "return:1": false,
	} {
		if got := keyRe.MatchString(key); got != want {
			t.Errorf("key %q ok = %v", key, got)
		}
	}
}
