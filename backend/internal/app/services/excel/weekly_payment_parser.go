package excel

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"
)

const (
	wpMaxColScan     = 200 // Maximum columns to scan for date/shift columns
	wpMaxRowScan     = 500 // Maximum rows to scan for employee data
	wpMaxConsecBlank = 5   // Consecutive blank rows before stopping
)

// WeeklyPaymentImportData holds parsed data from all weekly payment sheets.
type WeeklyPaymentImportData struct {
	Sheets []WeeklyPaymentSheetData
}

// WeeklyPaymentSheetData holds parsed data from a single weekly payment sheet.
type WeeklyPaymentSheetData struct {
	Position  string                // Excel sheet name, e.g. "Lương 520"
	ShiftRows WeeklyPaymentShiftRow // row 10 cells (col index → shift code)
	Employees []WeeklyPaymentEmployeeData
}

// WeeklyPaymentShiftRow maps column indices (1-based) to shift codes.
type WeeklyPaymentShiftRow struct {
	ByCol map[int]string // 1-based col → "HC" | "TCN" | "NN" | "TCNN" | ...
}

// WeeklyPaymentEmployeeData holds parsed data for one employee row.
type WeeklyPaymentEmployeeData struct {
	EmployeeCode  string // header-detected "Mã nhân viên" column = CCCD
	FullName      string // header-detected "Họ và tên" column
	Department    string // header-detected "Bộ phận" column
	SalaryTier    int    // "Lương 8h" raw integer (informational; not used for rate lookup)
	SalaryTierRaw string // the tier cell's raw text; PositionFromSalaryValue source
	Entries       []WeeklyPaymentEntryData
}

// WeeklyPaymentEntryData holds one (day, shift, hours) entry for an employee.
type WeeklyPaymentEntryData struct {
	Day      int    // 1..31, derived from column position
	ShiftKey string // e.g. "HC" or "TCN", taken directly from the row 10 column header
	Hours    float64
}

// weeklyPaymentHeaderMap stores detected column positions for a weekly payment sheet.
type weeklyPaymentHeaderMap struct {
	empCodeCol    int            // 1-based column for "Mã nhân viên"
	fullNameCol   int            // 1-based column for "Họ và tên"
	departmentCol int            // 1-based column for "Bộ phận"
	salaryTierCol int            // 1-based column for "Lương 8h"
	firstShiftCol int            // 1-based first column with shift data
	shiftCols     map[int]string // 1-based col index → shift type
	stopCol       int            // 1-based "Tổng hợp" column (exclusive stop)
	dateColumns   map[int]int    // 1-based col index → day of month (1..31)
}

// ParseWeeklyPaymentFile parses all weekly payment sheets in a weekly payment Excel file.
func ParseWeeklyPaymentFile(f *excelize.File, sheetNames []string, forMonth string) (*WeeklyPaymentImportData, error) {
	result := &WeeklyPaymentImportData{}

	// Parse forMonth to get year and month
	year, month, err := parseForMonth(forMonth)
	if err != nil {
		return nil, fmt.Errorf("lỗi phân tích tháng hiệu lực: %w", err)
	}

	for _, sheetName := range sheetNames {
		sheetData, err := parseWeeklyPaymentSheet(f, sheetName, year, month)
		if err != nil {
			return nil, fmt.Errorf("sheet %q: %w", sheetName, err)
		}
		sheetData.Position = sheetName
		result.Sheets = append(result.Sheets, *sheetData)
	}

	if len(result.Sheets) == 0 {
		return nil, fmt.Errorf("không tìm thấy sheet weekly payment hợp lệ")
	}

	return result, nil
}

// parseWeeklyPaymentSheet parses a single weekly payment sheet.
func parseWeeklyPaymentSheet(f *excelize.File, sheetName string, year int, month time.Month) (*WeeklyPaymentSheetData, error) {
	// Step 1: Build header map from rows 8, 9, 10
	hm, err := buildWeeklyPaymentHeaderMap(f, sheetName, year, month)
	if err != nil {
		return nil, err
	}

	// Step 2: Parse employees from row 11+
	employees := parseWeeklyPaymentEmployees(f, sheetName, hm)

	return &WeeklyPaymentSheetData{
		ShiftRows: WeeklyPaymentShiftRow{ByCol: hm.shiftCols},
		Employees: employees,
	}, nil
}

// buildWeeklyPaymentHeaderMap reads rows 8, 9, 10 to detect column layout.
// Row 8: Headers (STT, Mã nhân viên, Họ tên, Bộ phận, Lương 8h) + day columns
// Row 9: Day types (T4, T5, T6, T7, CN, T2, T3, ...)
// Row 10: Shift codes (HC, TCN, NN, TCNN, ...)
func buildWeeklyPaymentHeaderMap(f *excelize.File, sheet string, year int, month time.Month) (*weeklyPaymentHeaderMap, error) {
	hm := &weeklyPaymentHeaderMap{
		shiftCols:   make(map[int]string),
		dateColumns: make(map[int]int),
	}

	rows, err := f.GetRows(sheet)
	if err != nil || len(rows) < 10 {
		return nil, fmt.Errorf("sheet không có đủ dữ liệu (cần ít nhất 10 hàng)")
	}

	// Detect header columns (row 8) by label. Legacy files carry
	// A=STT, B=Mã nhân viên, C=Họ tên, D=Bộ phận, E=Lương 8h; the POURIN
	// template inserts D=Ngày đi làm, E=Ngày nghỉ việc, shifting Bộ phận→F and
	// the salary column→G. First matching column wins; unknown labels keep the
	// legacy positions (TBD files stay bit-identical).
	hm.empCodeCol = weeklyPaymentHeaderCol(rows[7], wpHeaderEmpCodeVariants, 2)
	hm.fullNameCol = weeklyPaymentHeaderCol(rows[7], wpHeaderFullNameVariants, 3)
	hm.departmentCol = weeklyPaymentHeaderCol(rows[7], wpHeaderDeptVariants, 4)
	hm.salaryTierCol = weeklyPaymentHeaderCol(rows[7], wpHeaderSalaryVariants, 5)

	// Find first shift column (starts right after the salary column)
	// Row 8 has date values, row 9 has weekday labels, row 10 has shift codes
	// We scan row 10 to find the first shift code
	firstShiftCol := 0
	for colIdx := hm.salaryTierCol; colIdx < wpMaxColScan; colIdx++ { // 0-based start: column after salaryTierCol
		cn, err := excelize.CoordinatesToCellName(colIdx+1, 10) // Row 10
		if err != nil {
			break
		}
		val, err := f.GetCellValue(sheet, cn)
		if err != nil {
			continue
		}
		val = strings.ToUpper(strings.TrimSpace(val))
		if isShiftCode(val) {
			firstShiftCol = colIdx + 1 // 1-based
			break
		}
	}

	if firstShiftCol == 0 {
		return nil, fmt.Errorf("không tìm thấy cột mã ca (HC, TC, LE, NN, ...) ở hàng 10")
	}
	hm.firstShiftCol = firstShiftCol

	// The selected month/year is authoritative. Row 8 supplies only the day of
	// month; its merged top-left values apply to following shift columns until
	// the next explicit day header. Row 9 is display-only because legacy files
	// can contain stale weekday labels.
	lastColumnDay := 0
	for colIdx := firstShiftCol - 1; colIdx < wpMaxColScan; colIdx++ {
		colName, err := excelize.ColumnNumberToName(colIdx + 1)
		if err != nil {
			break
		}

		// Summary blocks can repeat real shift codes in row 10 (HC, TCN, NN,
		// TCNN). Check their section label before visibility because the merged
		// anchor column may be hidden while later summary columns remain visible.
		isSummaryColumn := false
		for _, headerRow := range []int{8, 9} {
			headerCell, cellErr := excelize.CoordinatesToCellName(colIdx+1, headerRow)
			if cellErr != nil {
				continue
			}
			headerValue, valueErr := f.GetCellValue(sheet, headerCell)
			if valueErr == nil && isStopColumn(headerValue) {
				isSummaryColumn = true
				break
			}
		}
		if isSummaryColumn {
			hm.stopCol = colIdx + 1
			break
		}

		cn, err := excelize.CoordinatesToCellName(colIdx+1, 10)
		if err != nil {
			break
		}

		// Check for stop columns (Tổng hợp, etc.)
		val, err := f.GetCellValue(sheet, cn)
		if err != nil {
			break
		}
		val = strings.ToUpper(strings.TrimSpace(val))
		if isStopColumn(val) {
			hm.stopCol = colIdx + 1 // 1-based
			break
		}

		// Hidden attendance columns do not contribute entries, but summary
		// boundaries above must still terminate the scan.
		visible, err := f.GetColVisible(sheet, colName)
		if err == nil && !visible {
			continue
		}

		// Read shift code from row 10
		if isShiftCode(val) {
			if day, hasDay, err := weeklyPaymentHeaderDay(f, sheet, colIdx+1); err != nil {
				return nil, fmt.Errorf("không thể đọc ngày ở cột %s: %w", colName, err)
			} else if hasDay {
				lastColumnDay = day
			}
			if lastColumnDay == 0 {
				return nil, fmt.Errorf("không thể xác định ngày cho cột %s: thiếu ngày ở hàng 8", colName)
			}

			if err := validateWeeklyPaymentHeaderDay(year, month, lastColumnDay); err != nil {
				// Partner templates ship the full 1..31 day scaffolding with
				// row-10 codes even for shorter months; an impossible day is
				// only a defect when the column actually carries data.
				if weeklyPaymentColumnHasData(f, sheet, colIdx+1) {
					return nil, fmt.Errorf("cột %s: %w", colName, err)
				}
				continue
			}
			hm.shiftCols[colIdx+1] = val
			hm.dateColumns[colIdx+1] = lastColumnDay
		}
	}

	if len(hm.shiftCols) == 0 {
		return nil, fmt.Errorf("không tìm thấy cột ca làm việc")
	}

	// Default stopCol if "Tổng hợp" not found
	if hm.stopCol == 0 {
		hm.stopCol = wpMaxColScan
	}

	return hm, nil
}

// weeklyPaymentHeaderCol returns the 1-based column of the first row-8 cell
// containing any of the label variants, or fallbackCol when none matches
// (legacy layout). GetRows may omit trailing blank cells, which the left-to-
// right scan simply never sees.
func weeklyPaymentHeaderCol(row []string, variants []string, fallbackCol int) int {
	for idx, cell := range row {
		if weeklyPaymentHeaderMatchesFold(strings.TrimSpace(cell), variants...) {
			return idx + 1
		}
	}
	return fallbackCol
}

// weeklyPaymentHeaderDay returns the explicitly displayed day in row 8. A
// blank result is expected for merged header cells and is carried forward by
// the caller. We accept day numbers, real date cells and date-like text:
// GetCellValue renders date cells in their display format, so a dd/mm-styled
// 01/12/2026 header reads back as "01/12" — the raw serial is authoritative
// and is decoded first, like firstDayColumn does.
func weeklyPaymentHeaderDay(f *excelize.File, sheet string, col int) (int, bool, error) {
	cell, err := excelize.CoordinatesToCellName(col, 8)
	if err != nil {
		return 0, false, err
	}
	if raw, err := f.GetCellValue(sheet, cell, excelize.Options{RawCellValue: true}); err == nil {
		if date, ok := parseExcelDate(strings.TrimSpace(raw)); ok {
			return date.Day(), true, nil
		}
	}
	value, err := f.GetCellValue(sheet, cell)
	if err != nil {
		return 0, false, err
	}
	value = strings.TrimSpace(value)
	if value == "" {
		return 0, false, nil
	}

	if day, err := strconv.Atoi(value); err == nil {
		return day, true, nil
	}
	for _, layout := range []string{"02/01/2006", "2/1/2006", "2006-01-02", "02/01", "2/1"} {
		if date, err := time.Parse(layout, value); err == nil {
			return date.Day(), true, nil
		}
	}
	return 0, false, fmt.Errorf("giá trị %q không phải ngày", value)
}

// weeklyPaymentColumnHasData reports whether any employee-row cell in the
// column carries a value. An impossible day over an empty column is template
// scaffolding (skip); over a populated column it is mis-dated real data
// (loud error).
func weeklyPaymentColumnHasData(f *excelize.File, sheet string, col int) bool {
	for row := 11; row < wpMaxRowScan; row++ {
		cn, err := excelize.CoordinatesToCellName(col, row)
		if err != nil {
			return false
		}
		val, err := f.GetCellValue(sheet, cn)
		if err != nil {
			continue
		}
		if strings.TrimSpace(val) != "" {
			return true
		}
	}
	return false
}

func validateWeeklyPaymentHeaderDay(year int, month time.Month, day int) error {
	date := time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
	if day < 1 || date.Month() != month {
		return fmt.Errorf("ngày %d nằm ngoài kỳ nhập %02d/%d", day, month, year)
	}
	return nil
}

// parseWeeklyPaymentEmployees reads employee rows from row 11+.
func parseWeeklyPaymentEmployees(f *excelize.File, sheet string, hm *weeklyPaymentHeaderMap) []WeeklyPaymentEmployeeData {
	var employees []WeeklyPaymentEmployeeData
	consecutiveBlank := 0

	for row := 11; row < wpMaxRowScan; row++ {
		// Skip hidden rows
		visible, err := f.GetRowVisible(sheet, row)
		if err == nil && !visible {
			continue
		}

		// Read employee code and name
		empCode := bccCell(f, sheet, hm.empCodeCol, row)
		fullName := bccCell(f, sheet, hm.fullNameCol, row)

		// Stop on 5 consecutive blank rows
		if empCode == "" && fullName == "" {
			consecutiveBlank++
			if consecutiveBlank >= wpMaxConsecBlank {
				break
			}
			continue
		}
		consecutiveBlank = 0

		// Skip summary rows
		if isSummaryRow(fullName, empCode) {
			break
		}

		// Read department and salary tier. The tier cell is display-formatted
		// ("800.000" under #,##0), so read the raw value: POURIN renames its
		// payrate positions to exactly this integer, and SalaryTier mirrors
		// it. Integer only — fractional or non-numeric cells yield 0 and no
		// position candidate; never float64.
		department := bccCell(f, sheet, hm.departmentCol, row)
		salaryTier := 0
		salaryTierRaw := ""
		if tierCN, cnErr := excelize.CoordinatesToCellName(hm.salaryTierCol, row); cnErr == nil {
			if raw, rawErr := f.GetCellValue(sheet, tierCN, excelize.Options{RawCellValue: true}); rawErr == nil {
				salaryTierRaw = strings.TrimSpace(raw)
				if n, parseErr := strconv.ParseInt(salaryTierRaw, 10, 64); parseErr == nil {
					salaryTier = int(n)
				}
			}
		}

		emp := WeeklyPaymentEmployeeData{
			EmployeeCode:  empCode,
			FullName:      fullName,
			Department:    department,
			SalaryTier:    salaryTier,
			SalaryTierRaw: salaryTierRaw,
		}

		// Parse hour entries from shift columns
		for col1Based := hm.firstShiftCol; col1Based < hm.stopCol; col1Based++ {
			shiftCode, hasShift := hm.shiftCols[col1Based]
			if !hasShift {
				continue
			}

			dayNum, hasDay := hm.dateColumns[col1Based]
			if !hasDay || dayNum < 1 || dayNum > 31 {
				continue
			}

			cn, err := excelize.CoordinatesToCellName(col1Based, row)
			if err != nil {
				continue
			}

			val, err := f.GetCellValue(sheet, cn, excelize.Options{RawCellValue: true})
			if err != nil || val == "" {
				continue
			}

			hours, err := strconv.ParseFloat(strings.TrimSpace(val), 64)
			if err != nil {
				continue
			}

			// hours == 0 is an explicit zero: keep the entry so the import
			// deletes the matching chờ duyệt timesheet; blank cells above
			// stay skipped.
			emp.Entries = append(emp.Entries, WeeklyPaymentEntryData{
				Day:      dayNum,
				ShiftKey: shiftCode,
				Hours:    hours,
			})
		}

		// Skip rows with empty code AND no positive hours (zero-hour entries do
		// not count — an all-zero row is a bulk deletion request, not a draft).
		if empCode == "" && !weeklyPaymentRowHasPositiveHours(emp.Entries) {
			continue
		}

		employees = append(employees, emp)
	}

	return employees
}

// Weekly-payment row-8 identity label variants. Matching folds case but keeps
// diacritics, like the rest of the family's label idiom: the POURIN template
// writes the salary column as "Vị trí lương/8h" (lower-case l), the 189 file
// writes "Lương 8h" — both must match the same variant list.
var (
	wpHeaderEmpCodeVariants  = []string{"mã nhân viên", "ma nhan vien"}
	wpHeaderFullNameVariants = []string{"họ và tên", "ho va ten"}
	wpHeaderDeptVariants     = []string{"bộ phận", "bo phan"}
	wpHeaderSalaryVariants   = []string{"lương 8h", "luong 8h", "lương/8h", "luong/8h"}
)

// weeklyPaymentHeaderMatchesFold reports whether a row-8 header cell contains
// any of the given variants, case-folded. Deliberately not headerContainsAny:
// that idiom is case-sensitive and would miss "lương/8h" inside
// "Vị trí lương/8h".
func weeklyPaymentHeaderMatchesFold(val string, variants ...string) bool {
	lower := strings.ToLower(val)
	for _, v := range variants {
		if strings.Contains(lower, v) {
			return true
		}
	}
	return false
}

// isShiftCode checks if a value is a known shift code. TC/LE cover the
// compound spellings too: TCN, TCNN, "TC NN", "TC LE".
func isShiftCode(val string) bool {
	val = strings.ToUpper(strings.TrimSpace(val))
	shiftCodes := []string{"HC", "TC", "LE", "NN"}
	for _, code := range shiftCodes {
		if strings.Contains(val, code) {
			return true
		}
	}
	return false
}

// PositionFromSalaryValue renders the raw "Lương 8h" integer as the position
// name: 800000 → "800000". Returns "" when the cell is absent or not a whole
// integer (no float rounding ever applies).
func PositionFromSalaryValue(rawCell string) string {
	n, err := strconv.ParseInt(strings.TrimSpace(rawCell), 10, 64)
	if err != nil {
		return ""
	}
	return strconv.FormatInt(n, 10)
}

// isStopColumn checks if a column value indicates a stop column (summary, etc.)
func isStopColumn(val string) bool {
	stopIndicators := []string{"TỔNG HỢP", "TONG HOP", "TỔNG CỘNG", "TONG CONG", "SUẤT ĂN"}
	valUpper := strings.ToUpper(strings.TrimSpace(val))
	for _, indicator := range stopIndicators {
		if strings.Contains(valUpper, indicator) {
			return true
		}
	}
	return false
}

// parseForMonth parses a month string in "YYYY-MM" or "MM/YYYY" format.
//
// Deliberately NOT shared with services.parseForMonth (bcc_import_helpers.go):
// that variant wraps clock.ParseMonth with a year-range guard and different
// error text that flows into user-visible import metadata. The two look
// duplicated but are different contracts — do not merge them.
func parseForMonth(forMonth string) (year int, month time.Month, err error) {
	forMonth = strings.TrimSpace(forMonth)

	// Try YYYY-MM format first
	parts := strings.Split(forMonth, "-")
	if len(parts) == 2 {
		year, err1 := strconv.Atoi(parts[0])
		monthVal, err2 := strconv.Atoi(parts[1])
		if err1 == nil && err2 == nil && monthVal >= 1 && monthVal <= 12 {
			return year, time.Month(monthVal), nil
		}
	}

	// Try MM/YYYY format
	parts = strings.Split(forMonth, "/")
	if len(parts) == 2 {
		monthVal, err1 := strconv.Atoi(parts[0])
		year, err2 := strconv.Atoi(parts[1])
		if err1 == nil && err2 == nil && monthVal >= 1 && monthVal <= 12 {
			return year, time.Month(monthVal), nil
		}
	}

	// Try parsing as full date
	t, err := time.Parse("2006-01", forMonth)
	if err == nil {
		return t.Year(), t.Month(), nil
	}

	return 0, 0, fmt.Errorf("định dạng tháng không hợp lệ: %s (expected YYYY-MM or MM/YYYY)", forMonth)
}

// weeklyPaymentRowHasPositiveHours reports whether any entry carries positive
// hours, so a placeholder row (blank code, no positive hours) stays filtered
// while an all-zero row for a real employee survives as a deletion request.
func weeklyPaymentRowHasPositiveHours(entries []WeeklyPaymentEntryData) bool {
	for _, e := range entries {
		if e.Hours > 0 {
			return true
		}
	}
	return false
}
