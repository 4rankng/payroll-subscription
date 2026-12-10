package excel

import (
	"strings"

	"github.com/xuri/excelize/v2"
)

// BCCFormat represents the detected format of a BCC Excel file.
type BCCFormat int

const (
	// FormatLegacy is the old BCC/STK format with a single "BCC" sheet.
	FormatLegacy BCCFormat = iota
	// FormatMultiPosition is the new format with position-named sheets.
	FormatMultiPosition
	// FormatWeeklyBCC is the format with BCC-<shiftType> sheets (e.g. BCC-HC, BCC-OT150).
	FormatWeeklyBCC
	// FormatWeeklyPayment is the format with numeric salary tier sheets (e.g. 520, 700, 750)
	// where row 10 contains per-cell shift codes (HC, TCN, NN, TCNN).
	FormatWeeklyPayment
	// FormatDateRow is the partner layout with a full-date header row (one
	// merged date cell per two-sub-column day) and per-sub-column shift codes
	// below it (e.g. BUMHAN "M1" sheets: NT, OT, T7, OT T7, CN, OT CN).
	FormatDateRow
)

// FormatDetectionResult carries the detected format plus its sheet list.
type FormatDetectionResult struct {
	Format              BCCFormat
	PositionSheets      []string // sheet names that are position sheets (for FormatMultiPosition)
	WeeklyBCCSheets     []string // sheet names like "BCC-HC", "BCC-OT150" (for FormatWeeklyBCC)
	WeeklyPaymentSheets []string // sheet names like "520", "700", "750" (for FormatWeeklyPayment)
	DateRowSheets       []string // sheets with a full-date header row (for FormatDateRow)
}

// DetectFormat determines which BCC format family a workbook belongs to by
// running the ordered registry in bcc_formats.go over a single sheet
// classification pass. Priority: Legacy > WeeklyBCC > WeeklyPayment >
// MultiPosition > DateRow (see bccFormatRegistry).
//
// The registry is the routing truth — strategies and this detector share the
// same fingerprints, and adding a template family means adding a registry
// entry, not editing this loop.
func DetectFormat(f *excelize.File) (*FormatDetectionResult, error) {
	classification := classifyBCCSheets(f)
	for _, entry := range bccFormatRegistry {
		if sheets := entry.sheets(classification); len(sheets) > 0 {
			return formatDetectionResult(entry.format, sheets), nil
		}
	}
	return nil, ErrUnknownBCCFormat
}

// isPositionSheet checks if a sheet carries the multi-position header
// pattern: "STT" + "Mã nhân viên" + "Họ và tên" on one row.
func isPositionSheet(f *excelize.File, sheetName string) bool {
	return findPositionHeaderRow(f, sheetName) > 0
}

// findPositionHeaderRow returns the 1-based row holding the multi-position
// identity headers (STT + Mã nhân viên + Họ và tên), scanning the top of the
// sheet; 0 when no row carries all three.
//
// The row is found by content, not by fixed position: partner templates pad
// the header block with a variable number of junk rows (company name, MST,
// sheet title), so one template family ships with its header at row 3 (SDS
// weekly "Chia chọn"/"Lái xe nâng" sheets) or row 4 (the same family's "Ca
// đêm" sheet adds a title line). A hardcoded row silently drops every variant
// it does not match. Detection (isPositionSheet) and parsing (buildHeaderMap)
// share this one definition, so a sheet accepted for import always parses at
// the same anchor.
func findPositionHeaderRow(f *excelize.File, sheet string) int {
	rows, err := f.GetRows(sheet)
	if err != nil {
		return 0
	}
	limit := min(len(rows), 10)
	for i := range limit {
		hasSTT, hasMaNV, hasHoTen, hasWPSalary := false, false, false, false
		for _, cell := range rows[i] {
			val := strings.TrimSpace(cell)
			if val == "STT" {
				hasSTT = true
			}
			if headerContainsAny(val, "Mã nhân viên", "Ma nhan vien") {
				hasMaNV = true
			}
			if headerContainsAny(val, "Họ và tên", "Ho va ten", "Họ và Tên") {
				hasHoTen = true
			}
			if weeklyPaymentHeaderMatchesFold(val, wpHeaderSalaryVariants...) {
				hasWPSalary = true
			}
		}
		if hasWPSalary {
			// A row carrying the weekly-payment salary label belongs to that
			// family, even when its shift-code row is missing (corrupt
			// upload): re-interpreting it as a multi-position sheet would
			// paper over the malformation instead of rejecting the file.
			continue
		}
		if hasSTT && hasMaNV && hasHoTen {
			return i + 1
		}
	}
	return 0
}

// ExtractShiftType extracts the shift type from a weekly BCC sheet name.
// e.g. "BCC-HC" → "HC", "BCC-OT150" → "OT150", "bcc-HC" → "HC"
// Returns empty string if the sheet name doesn't match the BCC-<shiftType> pattern.
func ExtractShiftType(sheetName string) string {
	upper := strings.ToUpper(sheetName)
	if !strings.HasPrefix(upper, "BCC-") {
		return ""
	}
	// Find the prefix position in the original string to preserve shiftType casing.
	idx := strings.Index(sheetName, "-")
	if idx < 0 {
		return ""
	}
	// Trim stray whitespace: partners routinely leave a trailing space in the
	// sheet name (e.g. "BCC-OT150 "), and the untrimmed value then misses the
	// payrate config match and fails the whole import.
	shiftType := strings.TrimSpace(sheetName[idx+1:])
	if shiftType == "" {
		return ""
	}
	return shiftType
}

// isWeeklyPaymentSheet checks if a sheet matches the weekly payment format:
// - Row 8 has headers: STT, Mã nhân viên, Họ và tên, Bộ phận, Lương 8h
// - Row 10 has shift codes: HC, TCN, NN, or TCNN
// Sheet name can be any value (not restricted to numeric).
func isWeeklyPaymentSheet(f *excelize.File, sheetName string) bool {
	return hasWeeklyPaymentHeader(f, sheetName) && hasWeeklyPaymentShiftRow(f, sheetName)
}

// hasWeeklyPaymentHeader checks if row 8 contains the expected headers:
// STT, Mã nhân viên, Họ và tên, Bộ phận, Lương 8h
func hasWeeklyPaymentHeader(f *excelize.File, sheet string) bool {
	rows, err := f.GetRows(sheet)
	if err != nil || len(rows) < 8 {
		return false
	}

	// Row 8 is index 7
	row := rows[7]
	hasSTT := false
	hasMaNV := false
	hasHoTen := false
	hasBoPhan := false
	hasLuong8h := false

	for _, cell := range row {
		val := strings.TrimSpace(cell)
		if val == "STT" {
			hasSTT = true
		}
		if headerContainsAny(val, "Mã nhân viên", "Ma nhan vien") {
			hasMaNV = true
		}
		if headerContainsAny(val, "Họ và tên", "Ho va ten", "Họ và Tên") {
			hasHoTen = true
		}
		if headerContainsAny(val, "Bộ phận", "Bo phan") {
			hasBoPhan = true
		}
		if weeklyPaymentHeaderMatchesFold(val, wpHeaderSalaryVariants...) {
			hasLuong8h = true
		}
	}

	return hasSTT && hasMaNV && hasHoTen && hasBoPhan && hasLuong8h
}

// hasWeeklyPaymentShiftRow checks if row 10 contains any of the shift codes:
// HC, TC, LE, NN (case-insensitive substring match; TC/LE also cover TCN,
// TCNN, "TC NN", "TC LE").
func hasWeeklyPaymentShiftRow(f *excelize.File, sheet string) bool {
	rows, err := f.GetRows(sheet)
	if err != nil || len(rows) < 10 {
		return false
	}

	// Row 10 is index 9
	row := rows[9]
	shiftCodes := []string{"HC", "TC", "LE", "NN"}

	for _, cell := range row {
		val := strings.ToUpper(strings.TrimSpace(cell))
		for _, code := range shiftCodes {
			if strings.Contains(val, code) {
				return true
			}
		}
	}

	return false
}
