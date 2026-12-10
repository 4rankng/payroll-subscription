package persistence

import (
	"testing"

	"api-server/internal/domain"
)

// seed mirrors the frozen bank reference list shape: canonical short names
// with the abbreviations partners use in parentheses.
func bankSeed() []domain.Bank {
	names := []string{
		"Quân đội (MB)",
		"Ngân hàng TNHH MTV Việt Nam Hiện Đại (MBV)",
		"Sacombank (STB)",
		"Kỹ Thương (TCB)",
		"Ngoại thương Việt Nam (VCB)",
		"Công Thương Việt Nam (VIETINBANK)",
		"Sài Gòn Công thương (SGB)",
		"Việt Nam Thương tín (VIETBANK)",
	}
	banks := make([]domain.Bank, 0, len(names))
	for i, n := range names {
		banks = append(banks, domain.Bank{ID: uint(i + 1), BranchName: n})
	}
	return banks
}

func TestRankBanksResolvesExcelBrandNames(t *testing.T) {
	seed := bankSeed()

	// "MB" must resolve to the Military Bank, never to the MBV row whose
	// name merely contains "MB" — that substring match misassigned 7 Supra
	// Masan employees in production (2026-12 import).
	tests := []struct {
		term string
		want string
	}{
		{"MB", "Quân đội (MB)"},
		{" mb ", "Quân đội (MB)"},
		{"MBV", "Ngân hàng TNHH MTV Việt Nam Hiện Đại (MBV)"},
		{"Vietcombank", "Ngoại thương Việt Nam (VCB)"},
		{"vcb", "Ngoại thương Việt Nam (VCB)"},
		{"Techcombank", "Kỹ Thương (TCB)"},
		{"Sacombank", "Sacombank (STB)"},
		{"Vietinbank", "Công Thương Việt Nam (VIETINBANK)"},
		{"Quân đội (MB)", "Quân đội (MB)"},
	}
	for _, tc := range tests {
		ranked := rankBanks(tc.term, seed)
		if len(ranked) == 0 {
			t.Errorf("rankBanks(%q) returned no candidates", tc.term)
			continue
		}
		if got := ranked[0].BranchName; got != tc.want {
			t.Errorf("rankBanks(%q) top hit = %q, want %q", tc.term, got, tc.want)
		}
	}
}

func TestRankBanksDropsAliasPoolRowsThatNeverMatch(t *testing.T) {
	// "Techcombank" pulls "kỹ thương" rows into the candidate pool. When no
	// seeded row actually contains the keyword, the search must resolve to
	// nothing rather than to an unrelated row.
	seed := []domain.Bank{
		{ID: 1, BranchName: "Quân đội (MB)"},
		{ID: 2, BranchName: "Sacombank (STB)"},
	}
	if got := rankBanks("Techcombank", seed); len(got) != 0 {
		t.Errorf("rankBanks(Techcombank) = %v, want empty", got)
	}
}

func TestRankBanksKeepsUnrankedResultsForEmptyTerm(t *testing.T) {
	seed := bankSeed()
	got := rankBanks("", seed)
	if len(got) != len(seed) {
		t.Fatalf("rankBanks(\"\") = %d rows, want all %d", len(got), len(seed))
	}
	for i := range seed {
		if got[i].ID != seed[i].ID {
			t.Errorf("rankBanks(\"\") reordered row %d", seed[i].ID)
		}
	}
}
