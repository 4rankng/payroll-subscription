package excel

import (
	"testing"
)

// TestNormalizeCCCD covers Excel numeric-cell leading-zero loss: a 12-digit
// CCCD typed into a numeric cell comes back with 11 digits. Province codes
// are 01-96, so exactly one '0' is restored. Everything else passes through.
func TestNormalizeCCCD(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"31085003290", "031085003290"},   // leading zero lost in a numeric cell
		{" 31085003290 ", "031085003290"}, // padded value still restored
		{"031085003290", "031085003290"},  // already 12 digits — untouched
		{"3108500329", "3108500329"},      // 10 digits — ambiguous, left alone
		{"2121", "2121"},                  // legacy short code — untouched
		{"", ""},                          // blank
		{"03108500329a", "03108500329a"},  // non-numeric — untouched
	}
	for _, tc := range cases {
		if got := normalizeCCCD(tc.in); got != tc.want {
			t.Errorf("normalizeCCCD(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

// TestParseDateRowBCCFile_NumericCCCDPadded pins the end-to-end behavior on
// the BUMHAN-style fixture: a CCCD stored as an Excel number (leading zero
// stripped) must parse back as the full 12-digit ID so the import matches
// the stored employee instead of auto-creating a duplicate.
func TestParseDateRowBCCFile_NumericCCCDPadded(t *testing.T) {
	f := buildM1StyleWorkbook(t)
	defer func() { _ = f.Close() }()

	// Row 9's CCCD is text "031082006094"; overwrite it as a raw number —
	// what Excel produces when the column is not formatted as text.
	_ = f.SetCellValue("M1", "B9", 31082006094)

	data, err := ParseDateRowBCCFile(f, []string{"M1"})
	if err != nil {
		t.Fatalf("ParseDateRowBCCFile error: %v", err)
	}
	if len(data.Employees) == 0 {
		t.Fatal("no employees parsed")
	}
	if got := data.Employees[0].CCCD; got != "031082006094" {
		t.Fatalf("CCCD = %q, want 031082006094 (leading zero restored)", got)
	}
}
