package money

import (
	"testing"
	"time"
)

func day(s string) time.Time {
	t, err := time.Parse(dayFormat, s)
	if err != nil {
		panic(err)
	}
	return t
}

func TestBillStatus(t *testing.T) {
	now := day("2026-12-24")
	for _, c := range []struct {
		due, status string
		days        int
	}{{"2026-12-28", "due", 4}, {"2026-12-24", "due", 0}, {"2026-12-23", "late", 0}, {"2027-01-01", "due", 8}} {
		if status, days := billStatus(day(c.due), now); status != c.status || days != c.days {
			t.Errorf("due %s: got %s in %d days, want %s in %d", c.due, status, days, c.status, c.days)
		}
	}
}

// 17:00 UTC on the last day of the month is already the next month in Mongolia.
func TestDaysAreInMongolia(t *testing.T) {
	got := monthOf(dayOf(time.Date(2026, 11, 30, 17, 0, 0, 0, time.UTC)))
	if want := day("2026-12-01"); !got.Equal(want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestReadMonth(t *testing.T) {
	now := day("2026-12-24")
	for s, want := range map[string]string{"": "2026-12-01", "2026-12": "2026-12-01", "2025-02": "2025-02-01"} {
		if got, err := readMonth(s, now); err != nil || !got.Equal(day(want)) {
			t.Errorf("%q: got %v %v, want %s", s, got, err, want)
		}
	}
	for _, s := range []string{"2027-01", "2026-13", "2026-12-01", "x", "1999-12"} {
		if _, err := readMonth(s, now); err == nil {
			t.Errorf("%q should be refused", s)
		}
	}
}
