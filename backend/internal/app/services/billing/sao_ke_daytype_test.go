package billing

import (
	"testing"
	"time"

	"api-server/internal/domain"
)

// TestSaoKeDayType locks the statement's day-type source: the paytype the
// row was priced under, not the calendar. Supra Saturdays are imported as
// "ngày thường" (the file's NT columns), so the sao kê must print ngày
// thường for them; rows whose paytype carries no day segment keep the
// calendar rule.
func TestSaoKeDayType(t *testing.T) {
	saturday := time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC) // 05/12/2026, thứ 7
	wednesday := time.Date(2026, 12, 2, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name    string
		payType string
		date    time.Time
		want    string
	}{
		{"Supra Saturday priced ngày thường", "worker.ngày thường.ca ngày", saturday, "ngày thường"},
		{"Saturday priced ngày nghỉ", "worker.ngày nghỉ.ca ngày", saturday, "ngày nghỉ"},
		{"freeform shift on Saturday falls back to calendar", "06:00-14:00", saturday, "ngày nghỉ"},
		{"freeform shift on weekday falls back to calendar", "06:00-14:00", wednesday, "ngày thường"},
		{"single-segment paytype on Saturday falls back to calendar", "tăng ca", saturday, "ngày nghỉ"},
		{"two-segment paytype reads the day segment", "ngày thường.tăng ca", saturday, "ngày thường"},
	}
	for _, tc := range cases {
		ts := &domain.Timesheet{PayType: tc.payType, Date: tc.date}
		if got := saoKeDayType(ts); got != tc.want {
			t.Errorf("%s: saoKeDayType(%q) = %q, want %q", tc.name, tc.payType, got, tc.want)
		}
	}
}
