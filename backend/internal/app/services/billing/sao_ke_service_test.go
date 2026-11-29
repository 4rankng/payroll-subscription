package billing

import (
	"testing"
	"time"

	"api-server/internal/domain"
	"api-server/internal/pkg/clock"
)

func saoKeDay(y int, m time.Month, d int) time.Time {
	return time.Date(y, m, d, 0, 0, 0, 0, clock.DefaultLocation)
}

func saoKeIntPtr(v int) *int { return &v }

func TestParseSaoKeWorkMonth(t *testing.T) {
	got, err := ParseSaoKeWorkMonth("2026-11")
	if err != nil {
		t.Fatalf("parse 2026-11: %v", err)
	}
	if want := saoKeDay(2026, time.November, 1); !got.Equal(want) {
		t.Fatalf("2026-11 = %s, want %s", got, want)
	}

	// empty defaults to the current canonical month
	got, err = ParseSaoKeWorkMonth("")
	if err != nil {
		t.Fatalf("parse empty: %v", err)
	}
	now := clock.Now()
	if want := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, clock.DefaultLocation); !got.Equal(want) {
		t.Fatalf("empty = %s, want %s", got, want)
	}

	for _, bad := range []string{"2026-13", "11/2026", "2026", "not-a-month", "2026-111"} {
		if _, err := ParseSaoKeWorkMonth(bad); err == nil {
			t.Fatalf("parse %q: want error", bad)
		} else if err.Error() != "work_month phải có dạng YYYY-MM" {
			t.Fatalf("parse %q error = %q", bad, err.Error())
		}
	}
}

func TestProjectSalaryWindow(t *testing.T) {
	november := saoKeDay(2026, time.November, 15) // any instant inside the month

	tests := []struct {
		name     string
		from, to *int
		wantFrom string // dd/mm/yyyy
		wantTo   string
	}{
		{"unconfigured → calendar month", nil, nil, "01/11/2026", "30/11/2026"},
		{"21→20 crosses into October", saoKeIntPtr(21), saoKeIntPtr(20), "21/10/2026", "20/11/2026"},
		{"5→25 stays inside the month", saoKeIntPtr(5), saoKeIntPtr(25), "05/11/2026", "25/11/2026"},
		{"from=1 to=nil → full month", saoKeIntPtr(1), nil, "01/11/2026", "30/11/2026"},
		{"to=31 in a 30-day month clamps", nil, saoKeIntPtr(31), "01/11/2026", "30/11/2026"},
		{"from=31 in a 30-day month clamps", saoKeIntPtr(31), nil, "30/11/2026", "30/11/2026"},
		{"from=29 to=5 crosses with prev-month from", saoKeIntPtr(29), saoKeIntPtr(5), "29/10/2026", "05/11/2026"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			p := &domain.Project{SalaryPeriodFrom: tt.from, SalaryPeriodTo: tt.to}
			from, to := ProjectSalaryWindow(p, november)
			if got := from.Format("02/01/2006"); got != tt.wantFrom {
				t.Fatalf("from = %s, want %s", got, tt.wantFrom)
			}
			if got := to.Format("02/01/2006"); got != tt.wantTo {
				t.Fatalf("to = %s, want %s", got, tt.wantTo)
			}
		})
	}

	// February clamps day 31 to the month's length
	february := saoKeDay(2026, time.February, 10)
	p := &domain.Project{SalaryPeriodTo: saoKeIntPtr(31)}
	from, to := ProjectSalaryWindow(p, february)
	if from.Format("02/01/2006") != "01/02/2026" || to.Format("02/01/2006") != "28/02/2026" {
		t.Fatalf("february window = %s–%s, want 01/02/2026–28/02/2026", from, to)
	}

	// the configured end is end-of-day so same-day paid dates land inside
	p = &domain.Project{SalaryPeriodFrom: saoKeIntPtr(21), SalaryPeriodTo: saoKeIntPtr(20)}
	_, to = ProjectSalaryWindow(p, november)
	if to.Hour() != 23 || to.Minute() != 59 || to.Second() != 59 {
		t.Fatalf("to time = %s, want end-of-day", to)
	}

	// nil project reads as the calendar month
	from, to = ProjectSalaryWindow(nil, november)
	if from.Format("02/01/2006") != "01/11/2026" || to.Format("02/01/2006") != "30/11/2026" {
		t.Fatalf("nil project window = %s–%s", from, to)
	}
}
