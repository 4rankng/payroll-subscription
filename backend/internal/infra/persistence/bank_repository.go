package persistence

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"api-server/internal/domain"
)

// BankRepository reads the bank branch reference table. Write operations are
// intentionally absent: the list is a frozen seed snapshot managed outside the
// product until a bank CRUD surface returns.
type BankRepository struct {
	db *Database
}

func NewBankRepository(db *Database) domain.BankRepository {
	return &BankRepository{db: db}
}

func (r *BankRepository) List(ctx context.Context) ([]domain.Bank, error) {
	var banks []domain.Bank
	if err := r.db.WithContext(ctx).Order("branch_name ASC").Find(&banks).Error; err != nil {
		return nil, fmt.Errorf("failed to list banks: %w", err)
	}
	return banks, nil
}

func (r *BankRepository) GetByID(ctx context.Context, id uint) (*domain.Bank, error) {
	var bank domain.Bank
	if err := r.db.WithContext(ctx).First(&bank, id).Error; err != nil {
		return nil, err
	}
	return &bank, nil
}

// bankAliasKeywords maps the brand names partners actually write in Excel
// bank columns ("Vietcombank", "Techcombank") to a distinctive substring of
// the seeded branch_name ("Ngoại thương Việt Nam (VCB)", "Kỹ Thương (TCB)").
// The keyword is only a candidate filter: if no seeded row contains it the
// term falls through and resolves to nothing, so a stale alias can never
// force a wrong match.
var bankAliasKeywords = map[string]string{
	"vietcombank": "ngoại thương",
	"techcombank": "kỹ thương",
	"mbbank":      "quân đội",
	"bidv":        "đầu tư",
	"agribank":    "nông nghiệp",
}

func (r *BankRepository) SearchByBranchName(ctx context.Context, searchTerm string, limit int) ([]domain.Bank, error) {
	if limit <= 0 {
		limit = 50
	}
	terms := []string{searchTerm}
	if alias, ok := bankAliasKeywords[normalizeBankSearchTerm(searchTerm)]; ok {
		terms = append(terms, alias)
	}

	var banks []domain.Bank
	// Fetch a pool larger than the caller's limit, then rank: the best match
	// is rarely the alphabetically first substring hit (e.g. "MB" must resolve
	// to "Quân đội (MB)", not to "(MBV)" whose name merely contains "MB").
	pool := limit * 10
	query := r.db.WithContext(ctx).Where("branch_name LIKE ? ESCAPE '\\\\'", "%"+escapeLike(terms[0])+"%")
	for _, term := range terms[1:] {
		query = query.Or("branch_name LIKE ? ESCAPE '\\\\'", "%"+escapeLike(term)+"%")
	}
	if err := query.Limit(pool).Order("branch_name ASC").Find(&banks).Error; err != nil {
		return nil, fmt.Errorf("failed to search banks: %w", err)
	}

	ranked := rankBanks(searchTerm, banks)
	if len(ranked) > limit {
		ranked = ranked[:limit]
	}
	return ranked, nil
}

// rankBanks orders candidates best-match first for one search term. Tiers,
// highest first: exact branch_name; exact match of a parenthesized short
// name ("(MB)", "(VCB)"); alias keyword; plain substring. Within a tier the
// shorter name wins — seeded canonical rows ("Quân đội (MB)") beat longer
// rows that merely contain the term ("... (MBV)").
func rankBanks(searchTerm string, banks []domain.Bank) []domain.Bank {
	term := normalizeBankSearchTerm(searchTerm)
	if term == "" {
		return banks
	}
	alias := bankAliasKeywords[term]

	ranked := make([]domain.Bank, len(banks))
	copy(ranked, banks)
	sort.SliceStable(ranked, func(i, j int) bool {
		si, sj := bankMatchScore(term, alias, ranked[i].BranchName), bankMatchScore(term, alias, ranked[j].BranchName)
		if si != sj {
			return si > sj
		}
		if len(ranked[i].BranchName) != len(ranked[j].BranchName) {
			return len(ranked[i].BranchName) < len(ranked[j].BranchName)
		}
		return ranked[i].BranchName < ranked[j].BranchName
	})
	// Drop zero-score rows: they entered the pool through an alias keyword,
	// not through the term itself, so they must never resolve.
	for i, b := range ranked {
		if bankMatchScore(term, alias, b.BranchName) == 0 {
			return ranked[:i]
		}
	}
	return ranked
}

func bankMatchScore(term, alias, branchName string) int {
	name := normalizeBankSearchTerm(branchName)
	if name == term {
		return 1000
	}
	for _, token := range bankShortNameTokens(branchName) {
		if normalizeBankSearchTerm(token) == term {
			return 900
		}
	}
	if alias != "" && strings.Contains(name, alias) {
		return 800
	}
	if strings.Contains(name, term) {
		return 700
	}
	return 0
}

// bankShortNameTokens extracts the parenthesized abbreviations from a seeded
// branch_name: "Quân đội (MB)" -> ["MB"], "Ngoại thương Việt Nam (VCB)"
// -> ["VCB"].
func bankShortNameTokens(branchName string) []string {
	open := strings.Index(branchName, "(")
	if open < 0 {
		return nil
	}
	closeIdx := strings.Index(branchName[open:], ")")
	if closeIdx < 0 {
		return nil
	}
	return []string{branchName[open+1 : open+closeIdx]}
}

// normalizeBankSearchTerm lowercases and collapses whitespace so "MB ",
// " mb " and "MB" compare equal. Vietnamese diacritics are kept: both the
// seeded names and the alias keywords carry them.
func normalizeBankSearchTerm(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(s)), " ")
}
