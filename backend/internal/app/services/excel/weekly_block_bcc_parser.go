package excel

import (
	"fmt"
	"log/slog"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"
)

// Weekly block BCC template family: a calendar-period sheet organized in
// week blocks (CN→T7) in which one header row carries the identity headers
// AND one merged anchor cell per day — a full date, or (EPE flavor) a raw
// day-of-month serial 1–31 in a dd-formatted cell whose month is the import
// month; below it a weekday row and a category
// label row; data rows follow. Each day spans a 2-4 sub-column block whose
// label-row cells carry the project's payrate labels ("HC 100%", "OT 150%",
// "Đêm 130%", "Đêm 200%", "CN 200%", "CN 270%", "Lễ 300%", "Lễ 390%"); a
// summary block headed "Tổng hợp" starts right of the day region and must
// never be parsed as days. The sheet name is arbitrary (partners ship it as
// "BCC " with a trailing space), so the content fingerprint below — not the
// sheet name — claims it for FormatWeeklyBCC.
//
// The file is rateless — its labels name payrate leaves priced by the weekly
// BCC pipeline (buildWeeklyBCCEntries: HourType = label, rate key
// (position, ngày thường)). Parsing emits one WeeklyBCCSheetData group per
// distinct label with ≥ 1 entry; ShiftType is the label verbatim and entries
// carry the block anchor date.

// weeklyBlockHeaderScanMaxCol caps the identity-header search width: STT /
// Mã nhân viên / Họ và tên always sit in the leftmost columns of the sheet.
const weeklyBlockHeaderScanMaxCol = 10

// weeklyBlockRosterMaxRows bounds the employee walk below the label row
// (multi-position convention: 500 rows of headroom).
const weeklyBlockRosterMaxRows = 500

// weeklyBlockRosterMaxBlankRows tolerates blank separator rows inside the
// roster before the scan stops (multi-position convention).
const weeklyBlockRosterMaxBlankRows = 4

// weeklyBlockCanonicalLabels is the canonical row-of-labels set
// (normHeader-folded) — the labels partner payrate configs key leaves by.
// The fingerprint requires ≥ 2 of them on one row; parsing itself passes any
// non-empty label through (rate resolution errors downstream if the config
// lacks it).
var weeklyBlockCanonicalLabels = map[string]bool{
	"hc 100%":  true,
	"ot 150%":  true,
	"đêm 130%": true,
	"đêm 200%": true,
	"cn 200%":  true,
	"cn 270%":  true,
	"lễ 300%":  true,
	"lễ 390%":  true,
	// Bare leaf labels some partners ship without a percent suffix (EPE:
	// HC/TCN weekday columns, NN/TCNN on Sundays). Bare "CN" stays out — it
	// is the Sunday abbreviation and would false-positive on weekday rows.
	// A leaf the project's payrate config lacks fails loudly downstream
	// (weeklyBCCConfigError names it), never silently mis-prices.
	"hc":   true,
	"tcn":  true,
	"nn":   true,
	"tcnn": true,
}

// weeklyBlockLayout is the detected geometry of one weekly block sheet,
// shared by the fingerprint (isWeeklyBlockBCCSheet) and the parser so a
// sheet accepted here always parses — the isDateRowBCCSheet →
// findDateRowAndCols pattern.
type weeklyBlockLayout struct {
	sttCol         int
	empCodeCol     int // identity column — the CCCD when the sheet ships that header, else "Mã nhân viên"
	nameCol        int // "Họ và tên"
	labelRow       int
	firstAnchorCol int
	stopCol        int // first "tổng…" header cell right of the day region ("Tổng hợp")
	anchors        map[int]time.Time
	anchorDays     map[int]int // dd-serial anchors: col → day-of-month; the month arrives as forMonth at parse time
}

// findWeeklyBlockLayout scans rows 1..12 for the header row: one row
// carrying STT + Mã nhân viên + Họ và tên (normHeader contains-match) AND
// ≥ 3 date anchors right of the name column. An anchor is a full-date cell
// (raw serial, 2020–2040 guard) or a day-of-month serial 1–31 in a
// dd-formatted cell (EPE week files; the month arrives at parse time as
// forMonth). A legacy day-number grid still never matches: its day numbers
// sit on their own row, not on the identity-header row, and it lacks the
// label row / Tổng hợp block below. The stop column is the first "tổng…"
// cell right of the last date anchor; the label row is the first row below
// the header with ≥ 2 canonical category labels inside the day region.
//
// Scans run to wbccMaxColScan (200), not dateRowBCCScanMax (96): real files
// run the day region out to col EA (131) with the summary block at EB (132).
// isDDFormattedCell reports whether the cell's number format shows only the
// day of month ("d"/"dd", any case). Excel stores such cells as raw day
// serials; anything month-shaped is a full date and parseExcelDate already
// handled it. Built-in date styles carry a NumFmt, not a CustomNumFmt, so
// they never count as dd anchors — a plain day-number grid (payment sheets
// listing 1–31 in general-format cells) must not match this layout family.
func isDDFormattedCell(f *excelize.File, sheet, cell string) bool {
	styleID, err := f.GetCellStyle(sheet, cell)
	if err != nil {
		return false
	}
	style, err := f.GetStyle(styleID)
	if err != nil || style == nil || style.CustomNumFmt == nil {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(*style.CustomNumFmt)) {
	case "d", "dd":
		return true
	default:
		return false
	}
}

func findWeeklyBlockLayout(f *excelize.File, sheet string) (weeklyBlockLayout, error) {
	for headerRow := 1; headerRow <= 12; headerRow++ {
		var sttCol, empCodeCol, cccdCol, nameCol int
		for col := 1; col <= weeklyBlockHeaderScanMaxCol; col++ {
			val := normHeader(bccCell(f, sheet, col, headerRow))
			if val == "" {
				continue
			}
			if sttCol == 0 && strings.Contains(val, "stt") {
				sttCol = col
			}
			if empCodeCol == 0 && strings.Contains(val, "mã nhân viên") {
				empCodeCol = col
			}
			if cccdCol == 0 && strings.Contains(val, "cccd") {
				cccdCol = col
			}
			if nameCol == 0 && strings.Contains(val, "họ và tên") {
				nameCol = col
			}
		}
		// The identity column carries the citizen ID. Templates without a
		// CCCD header ship it under "Mã nhân viên"; when a file has both,
		// the explicit CCCD column wins — the employee code column then
		// holds a real staff code, not the ID.
		if cccdCol != 0 {
			empCodeCol = cccdCol
		}
		if sttCol == 0 || empCodeCol == 0 || nameCol == 0 {
			continue
		}

		anchors := make(map[int]time.Time)
		anchorDays := make(map[int]int)
		for col := nameCol + 1; col <= wbccMaxColScan; col++ {
			cn, err := excelize.CoordinatesToCellName(col, headerRow)
			if err != nil {
				break
			}
			val, err := f.GetCellValue(sheet, cn, excelize.Options{RawCellValue: true})
			if err != nil || val == "" {
				continue
			}
			v := strings.TrimSpace(val)
			if t, ok := parseExcelDate(v); ok {
				anchors[col] = t
			} else if day, err := strconv.Atoi(v); err == nil && day >= 1 && day <= 31 && isDDFormattedCell(f, sheet, cn) {
				anchorDays[col] = day
			}
		}
		// dd-serial anchors are a WEEKLY flavor (EPE week files, CN→T7): a
		// week plus an enhanced-Saturday spare fits 8 distinct days. A sheet
		// carrying more distinct dd-formatted day numbers than that is a
		// monthly day-number grid (weekly-payment templates list 01–31) and
		// must keep routing to its own format family. Merge-tail columns
		// repeat their block anchor's value, so dedupe by day, not by column.
		distinctDays := make(map[int]bool, len(anchorDays))
		for _, day := range anchorDays {
			distinctDays[day] = true
		}
		if len(distinctDays) > 8 {
			continue
		}
		if len(anchors)+len(anchorDays) < 3 {
			continue
		}
		firstAnchor, lastAnchor := wbccMaxColScan, 0
		for col := range anchors {
			if col < firstAnchor {
				firstAnchor = col
			}
			if col > lastAnchor {
				lastAnchor = col
			}
		}
		for col := range anchorDays {
			if col < firstAnchor {
				firstAnchor = col
			}
			if col > lastAnchor {
				lastAnchor = col
			}
		}

		stopCol := 0
		for col := lastAnchor + 1; col <= wbccMaxColScan; col++ {
			if strings.Contains(normHeader(bccCell(f, sheet, col, headerRow)), "tổng") {
				stopCol = col
				break
			}
		}
		if stopCol == 0 {
			continue
		}

		labelRow := 0
		for row := headerRow + 1; row <= headerRow+3; row++ {
			canonical := 0
			for col := firstAnchor; col < stopCol; col++ {
				if weeklyBlockCanonicalLabels[normHeader(bccCell(f, sheet, col, row))] {
					canonical++
					if canonical >= 2 {
						break
					}
				}
			}
			if canonical >= 2 {
				labelRow = row
				break
			}
		}
		if labelRow == 0 {
			continue
		}

		return weeklyBlockLayout{
			sttCol:         sttCol,
			empCodeCol:     empCodeCol,
			nameCol:        nameCol,
			labelRow:       labelRow,
			firstAnchorCol: firstAnchor,
			stopCol:        stopCol,
			anchors:        anchors,
			anchorDays:     anchorDays,
		}, nil
	}
	return weeklyBlockLayout{}, fmt.Errorf("không tìm thấy dòng tiêu đề khối tuần trong sheet")
}

// isWeeklyBlockBCCSheet reports whether a sheet matches the weekly block
// fingerprint. It delegates to findWeeklyBlockLayout so detection and
// parsing share one definition of the layout — a sheet accepted here always
// parses.
func isWeeklyBlockBCCSheet(f *excelize.File, sheet string) bool {
	_, err := findWeeklyBlockLayout(f, sheet)
	return err == nil
}

// parseWeeklyBlockBCCSheet parses one weekly block sheet into
// WeeklyBCCSheetData groups — one per distinct label row cell that carries
// ≥ 1 entry, in first-appearance order. The "Mã nhân viên" column holds the
// citizen ID (WeeklyBCCEmployeeData.EmployeeCode). Entries under unlabeled
// spare sub-columns (enhanced-Saturday blocks leave 1st/3rd cells blank in
// the template) are skipped, with one warning per column holding hours > 0
// so the partner can be told those hours are not imported. dd-serial day
// anchors resolve their month from forMonth ("YYYY-MM"/"MM/YYYY").
func parseWeeklyBlockBCCSheet(f *excelize.File, sheet, forMonth string) ([]WeeklyBCCSheetData, error) {
	lay, err := findWeeklyBlockLayout(f, sheet)
	if err != nil {
		return nil, err
	}

	// Anchor dates by column: full dates as scanned; dd-serial anchors take
	// the month from forMonth — weekly files carry days of the import month
	// only, and a day the month lacks (a 31 cell in a 30-day month) is file
	// corruption worth rejecting. UTC midnight matches what parseExcelDate
	// returns for full-date serials.
	anchorDates := lay.anchors
	if len(lay.anchorDays) > 0 {
		year, month, perr := parseForMonth(forMonth)
		if perr != nil {
			return nil, fmt.Errorf("file ghi ngày bằng số thứ tự ngày (dd) nhưng tháng import không hợp lệ: %w", perr)
		}
		anchorDates = make(map[int]time.Time, len(lay.anchors)+len(lay.anchorDays))
		for col, d := range lay.anchors {
			anchorDates[col] = d
		}
		// Validate in column order so the rejection names the same day every
		// run (map iteration is randomized).
		cols := make([]int, 0, len(lay.anchorDays))
		for col := range lay.anchorDays {
			cols = append(cols, col)
		}
		slices.Sort(cols)
		for _, col := range cols {
			day := lay.anchorDays[col]
			t := time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
			if t.Day() != day {
				return nil, fmt.Errorf("ngày %d không tồn tại trong tháng %02d/%d — vui lòng kiểm tra lại file", day, int(month), year)
			}
			anchorDates[col] = t
		}
	}

	warnedSpareCols := make(map[int]bool)

	// Groups in first-appearance order. Labels are few (the canonical eight
	// plus strays), so a plain slice with a linear lookup beats a map plus a
	// separate ordering slice.
	var groups []WeeklyBCCSheetData

	blankStreak := 0
	for row := lay.labelRow + 1; row <= lay.labelRow+weeklyBlockRosterMaxRows; row++ {
		stt := bccCell(f, sheet, lay.sttCol, row)
		cccd := normalizeCCCD(bccCell(f, sheet, lay.empCodeCol, row))
		name := bccCell(f, sheet, lay.nameCol, row)

		if stt == "" && cccd == "" && name == "" {
			blankStreak++
			if blankStreak > weeklyBlockRosterMaxBlankRows {
				break
			}
			continue
		}
		blankStreak = 0
		if isSummaryRow(name, stt) {
			break
		}
		if cccd == "" && name == "" {
			// A bare STT number with no identity is roster noise.
			continue
		}

		// cur maps label → index of this roster row's employee inside that
		// group, so a row contributing to several labels appends one
		// employee per group. Index-based: safe across slice reallocation.
		cur := make(map[string]int)

		// Walk the day region left to right. A sub-column's date is its
		// block anchor — the nearest merged date cell at or to its left —
		// so a 2-4 sub-column day block inherits its anchor the way the
		// date-row family inherits col-1. Unlabeled columns are skipped
		// before the hour read; explicit 0-hour cells are kept (deletion
		// requests), blank cells skipped.
		currentDate := time.Time{}
		for col := lay.firstAnchorCol; col < lay.stopCol; col++ {
			if d, ok := anchorDates[col]; ok {
				currentDate = d
			}
			if currentDate.IsZero() {
				continue
			}
			label := bccCell(f, sheet, col, lay.labelRow)
			if label == "" {
				if hours, present := dateRowNumericCell(f, sheet, col, row); present && hours > 0 && !warnedSpareCols[col] {
					warnedSpareCols[col] = true
					slog.Warn("weekly_block_bcc: hours under an unlabeled spare sub-column are not imported",
						"sheet", sheet, "col", col, "row", row, "hours", hours)
				}
				continue
			}
			hours, present := dateRowNumericCell(f, sheet, col, row)
			if !present {
				continue
			}
			gi := slices.IndexFunc(groups, func(g WeeklyBCCSheetData) bool { return g.ShiftType == label })
			if gi < 0 {
				groups = append(groups, WeeklyBCCSheetData{ShiftType: label})
				gi = len(groups) - 1
			}
			empIdx, ok := cur[label]
			if !ok {
				groups[gi].Employees = append(groups[gi].Employees, WeeklyBCCEmployeeData{
					EmployeeCode: cccd,
					FullName:     name,
				})
				empIdx = len(groups[gi].Employees) - 1
				cur[label] = empIdx
			}
			groups[gi].Employees[empIdx].Entries = append(groups[gi].Employees[empIdx].Entries, WeeklyBCCEntryData{
				Date:  currentDate,
				Hours: hours,
			})
		}
	}

	if len(groups) == 0 {
		return nil, fmt.Errorf("không tìm thấy dữ liệu nhân viên trong sheet")
	}
	return groups, nil
}
