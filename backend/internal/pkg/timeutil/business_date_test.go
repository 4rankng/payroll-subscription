package timeutil

import (
	"testing"
	"time"
)

func TestParseBusinessDate(t *testing.T) {
	tests := []struct {
		name    string
		value   string
		wantErr bool
		want    time.Time
	}{
		{
			name:  "valid date",
			value: "2026-06-21",
			want:  time.Date(2026, time.June, 21, 0, 0, 0, 0, time.Local),
		},
		{
			name:  "year boundary date",
			value: "2025-12-31",
			want:  time.Date(2025, time.December, 31, 0, 0, 0, 0, time.Local),
		},
		{
			name:  "leap day",
			value: "2024-02-29",
			want:  time.Date(2024, time.February, 29, 0, 0, 0, 0, time.Local),
		},
		{name: "empty string", value: "", wantErr: true},
		{name: "wrong layout slash", value: "2026/06/21", wantErr: true},
		{name: "datetime suffix rejected", value: "2026-06-21T00:00:00Z", wantErr: true},
		{name: "impossible date", value: "2026-02-30", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := ParseBusinessDate(tt.value)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("ParseBusinessDate(%q) expected error, got %v", tt.value, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseBusinessDate(%q) unexpected error: %v", tt.value, err)
			}
			if !got.Equal(tt.want) {
				t.Fatalf("ParseBusinessDate(%q) = %v, want %v", tt.value, got, tt.want)
			}
			if got.Location() != time.Local {
				t.Fatalf("ParseBusinessDate(%q) location = %v, want time.Local", tt.value, got.Location())
			}
		})
	}
}

func TestParseBusinessDateLayoutIsDateOnly(t *testing.T) {
	// The reference layout must stay "2006-01-02": a date-time string must not
	// silently parse to midnight when callers rely on the error for validation.
	if _, err := ParseBusinessDate("2026-06-21 10:30:00"); err == nil {
		t.Fatal("expected error parsing date-time string with date-only layout")
	}
}
