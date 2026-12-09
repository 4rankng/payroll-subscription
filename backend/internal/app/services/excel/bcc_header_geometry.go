package excel

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"
)

// bccHeaderGeometry is the resolved geometry of one legacy-family sheet: the
// rows holding the day-of-month anchors, the shift labels and the optional
// VND rate row, plus the column span of the day region.
//
// Every legacy-family variant observed so far is fully described by these
// fields — the classic monthly grid (days row 8, rates row 9, labels row 10,
// employees row 11), the weekly-cycle swap (days row 7), the EVA weekly
// raised block (days row 6, rates row 8, labels row 9, employees row 10), the
// EPE weekly shifted block (days row 8, rates row 10, labels row 11) and the
// EPE weekly rateless block (days row 6, labels row 8, employees row 9, no
// rate row). The resolver derives each field from cell content, never from a
// hardcoded row number, so a partner template that shifts the header block
// again parses without a code change.
type bccHeaderGeometry struct {
	dayRow   int // 1-based row holding the day-of-month anchors
	labelRow int // 1-based row holding the shift labels
	rateRow  int // 1-based row holding the VND rates; 0 = the sheet is rateless
	firstRow int // 1-based first employee data row
	startCol int // 0-based column index where the day region starts
	stopCol  int // 0-based column index where the day region ends (first "Tổng" cell)
}

// bccLabelRowMaxOffset bounds the label-row search: shift labels sit within
// three rows of the day anchors (weekday row and optional rate row in
// between) in every known layout.
const bccLabelRowMaxOffset = 3

// resolveBCCHeaderGeometry resolves one sheet's header geometry from content.
// The day row is the row whose first day-of-month value starts the leftmost
// day region (see detectDayRow); the label row is the first row below it
// carrying at least two shift labels; the rate row is whichever adjacent row
// of the label row holds VND-scale amounts (none → rateless); the first
// employee row follows the lower of the two. It also returns the resolved
// day-anchor column map so callers scan the day region exactly once.
func resolveBCCHeaderGeometry(f *excelize.File, sheet string) (bccHeaderGeometry, map[int]int, error) {
	dayRow := detectDayRow(f, sheet)
	startCol, colToDayNum, stopCol, err := buildDayColMap(f, sheet, dayRow)
	if err != nil {
		return bccHeaderGeometry{}, nil, fmt.Errorf("resolve header geometry: %w", err)
	}
	labelRow := detectLabelRow(f, sheet, dayRow, startCol, stopCol)
	if labelRow == 0 {
		return bccHeaderGeometry{}, nil, fmt.Errorf("resolve header geometry: no shift-label row below day row %d in %q", dayRow, sheet)
	}
	rateRow := detectRateRow(f, sheet, labelRow, startCol, stopCol)
	firstRow := labelRow + 1
	if rateRow > firstRow {
		firstRow = rateRow + 1
	}
	geom := bccHeaderGeometry{
		dayRow:   dayRow,
		labelRow: labelRow,
		rateRow:  rateRow,
		firstRow: firstRow,
		startCol: startCol,
		stopCol:  stopCol,
	}
	return geom, colToDayNum, nil
}

// detectLabelRow returns the first row below the day row whose day-region
// cells carry at least two shift labels — alphabetic cells that are not
// weekday abbreviations — or 0 when no such row exists.
func detectLabelRow(f *excelize.File, sheet string, dayRow, startCol, stopCol int) int {
	for row := dayRow + 1; row <= dayRow+bccLabelRowMaxOffset; row++ {
		shiftCount := 0
		for colIdx := startCol; colIdx < stopCol; colIdx++ {
			cn, err := excelize.CoordinatesToCellName(colIdx+1, row)
			if err != nil {
				continue
			}
			val, err := f.GetCellValue(sheet, cn)
			if err != nil || val == "" {
				continue
			}
			val = strings.TrimSpace(val)
			// Treat as a shift label if it contains letters AND is not a weekday abbreviation.
			// Handles both space-containing labels ("CB N", "OT Đ") and compact ones ("HC", "TCN", "NN").
			if strings.ContainsAny(val, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzĐđ") {
				if !weekdayAbbrs[strings.ToUpper(val)] {
					shiftCount++
				}
			}
		}
		if shiftCount >= 2 {
			return row
		}
	}
	return 0
}

// detectRateRow returns the label row's adjacent row that holds VND-scale
// rate amounts — above first (labels 10/rates 9 classic, labels 9/rates 8
// EVA weekly), then below (labels 9/rates 10 variant) — or 0 when neither
// neighbor qualifies, meaning the sheet is rateless. Day-of-month neighbors
// never qualify (values 1-31 < 32), so a rate row is never confused with a
// day row, and employee hour rows never qualify either.
func detectRateRow(f *excelize.File, sheet string, labelRow, startCol, stopCol int) int {
	if rateRowAdjacent(f, sheet, labelRow-1, startCol, stopCol) {
		return labelRow - 1
	}
	if rateRowAdjacent(f, sheet, labelRow+1, startCol, stopCol) {
		return labelRow + 1
	}
	return 0
}

// rateRowAdjacent reports whether row holds VND-scale rate amounts in the day
// region: at least two cells that parse as numbers ≥ 32. Day-of-month rows
// (values 1-31) and weekday text never qualify, so a labels-in-row-9 file
// whose row 8 holds day numbers still falls through to the rate row below
// the labels.
func rateRowAdjacent(f *excelize.File, sheet string, row, startCol, stopCol int) bool {
	numeric := 0
	for colIdx := startCol; colIdx < stopCol && numeric < 2; colIdx++ {
		cn, err := excelize.CoordinatesToCellName(colIdx+1, row)
		if err != nil {
			continue
		}
		val, err := f.GetCellValue(sheet, cn)
		if err != nil || val == "" {
			continue
		}
		// Rates may be formatted with commas and spaces (e.g. " 36,000 ").
		clean := strings.ReplaceAll(strings.TrimSpace(val), ",", "")
		if r, err := strconv.ParseFloat(clean, 64); err == nil && r >= 32 {
			numeric++
		}
	}
	return numeric >= 2
}
