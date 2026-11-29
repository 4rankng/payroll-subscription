package billing

import (
	"testing"
	"time"

	"api-server/internal/pkg/clock"
)

func saoKeDay(y int, m time.Month, d int) time.Time {
	return time.Date(y, m, d, 0, 0, 0, 0, clock.DefaultLocation)
}

func TestParseSaoKeReportDate(t *testing.T) {
	got, err := ParseSaoKeReportDate("2026-11-28")
	if err != nil {
		t.Fatalf("parse 2026-11-28: %v", err)
	}
	if want := saoKeDay(2026, time.November, 28); !got.Equal(want) {
		t.Fatalf("parse 2026-11-28 = %v, want %v", got, want)
	}

	// empty defaults to today in the canonical timezone
	got, err = ParseSaoKeReportDate("")
	if err != nil {
		t.Fatalf("parse empty: %v", err)
	}
	now := clock.Now()
	if got.Year() != now.Year() || got.Month() != now.Month() || got.Day() != now.Day() {
		t.Fatalf("parse empty = %v, want today %v", got, now)
	}

	for _, bad := range []string{"28/11/2026", "2026-11", "2026-13-01", "2026-11-32", "not-a-date"} {
		if _, err := ParseSaoKeReportDate(bad); err == nil {
			t.Fatalf("parse %q: want error", bad)
		} else if err.Error() != "report_date phải có dạng YYYY-MM-DD" {
			t.Fatalf("parse %q error = %q", bad, err.Error())
		}
	}
}

// TestResolveSaoKeCycle pins the PAYSUB-82 contract: a report date resolves
// to the platform Kỳ of its payment window, and the label rendered on every
// statement row is the Kỳ work window — never the payroll 21→20 cycle.
func TestResolveSaoKeCycle(t *testing.T) {
	cycle := ResolveSaoKeCycle(saoKeDay(2026, time.November, 28))
	if cycle.Ky != 4 || cycle.WorkMonth != "2026-11" {
		t.Fatalf("28/11/2026 resolved to ky=%d month=%s, want ky=4 month=2026-11", cycle.Ky, cycle.WorkMonth)
	}
	if want := "Kỳ 4 (22/11/2026 – 30/11/2026)"; cycle.KyLabel() != want {
		t.Fatalf("KyLabel = %q, want %q", cycle.KyLabel(), want)
	}
	// Payment window: after Kỳ 3's pay date (24/11), through Kỳ 4's pay
	// date (01/12) end-of-day.
	if want := saoKeDay(2026, time.November, 25); !cycle.From.Equal(want) {
		t.Fatalf("window from = %v, want %v", cycle.From, want)
	}
	if want := saoKeDay(2026, time.December, 1); !sameDate(cycle.To, want) {
		t.Fatalf("window to = %v, want %v", cycle.To, want)
	}

	// Exact pay-date match wins: 10/11/2026 settles Kỳ 1 (pays day 10).
	cycle = ResolveSaoKeCycle(saoKeDay(2026, time.November, 10))
	if cycle.Ky != 1 || cycle.WorkMonth != "2026-11" {
		t.Fatalf("10/11/2026 resolved to ky=%d month=%s, want ky=1 month=2026-11", cycle.Ky, cycle.WorkMonth)
	}
	if want := "Kỳ 1 (01/11/2026 – 07/11/2026)"; cycle.KyLabel() != want {
		t.Fatalf("KyLabel = %q, want %q", cycle.KyLabel(), want)
	}

	// Kỳ 4 pays on day 1 of the next month: 01/12/2026 settles Kỳ 4 of
	// 2026-11 (pay-date match), not Kỳ 1 of 2026-12.
	cycle = ResolveSaoKeCycle(saoKeDay(2026, time.December, 1))
	if cycle.Ky != 4 || cycle.WorkMonth != "2026-11" {
		t.Fatalf("01/12/2026 resolved to ky=%d month=%s, want ky=4 month=2026-11", cycle.Ky, cycle.WorkMonth)
	}

	// Every calendar day resolves inside some payment window.
	for d := 1; d <= 30; d++ {
		c := ResolveSaoKeCycle(saoKeDay(2026, time.November, d))
		day := saoKeDay(2026, time.November, d)
		if day.Before(c.From) || day.After(c.To) {
			t.Fatalf("day %02d/11/2026 outside its own window [%v, %v]", d, c.From, c.To)
		}
	}
}
