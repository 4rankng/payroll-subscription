package excel

import (
	"testing"
	"time"

	"github.com/xuri/excelize/v2"
)

// The legacy family ships several header geometries. The classic monthly
// grid puts day anchors in row 8, rates in row 9, labels in row 10 and the
// first employee in row 11. The EVA/EPE weekly grid variants raise or shift
// the whole block: the EVA kỳ-1 file anchors days in row 6 with rates in row
// 8 and labels in row 9; the EPE kỳ-4 file anchors in row 8 with rates in
// row 10 and labels in row 11; the EPE kỳ-1 file anchors in row 6 with
// labels in row 8 and no rate row at all. Until the geometry resolver
// existed, the raised and rateless layouts misparsed: the rate row was read
// as day anchors (46800 decodes as the date 2028-02-17 → "day 17"), the rate
// row fell back to the first employee's hours, and rateless compact labels
// sat outside the scan window. These tests pin every geometry through
// resolveBCCHeaderGeometry and the weekly-grid strategy.

type gridFixture struct {
	sheet       string
	dayRow      int
	rateRow     int // 0 = rateless
	labelRow    int
	dataRow     int
	totalCol    int         // 1-based col of the "Tổng hợp" marker in the day row
	dayAnchors  map[int]int // 1-based col → day-of-month
	helperDates map[int]time.Time
	labels      map[int]string
	rates       map[int]int
	hours       map[int]float64 // first employee row
}

func buildGridWorkbook(t *testing.T, fx gridFixture) *excelize.File {
	t.Helper()
	f := excelize.NewFile()
	if err := f.SetSheetName("Sheet1", fx.sheet); err != nil {
		t.Fatalf("rename sheet: %v", err)
	}
	set := func(col, row int, v any) {
		if err := f.SetCellValue(fx.sheet, cellName(col, row), v); err != nil {
			t.Fatalf("set cell %d,%d: %v", col, row, v)
		}
	}
	// Identity headers on the day row and the row below: real files merge
	// them vertically, and buildBCCHeaderMap scans rows 5-10.
	for row := fx.dayRow; row <= fx.dayRow+1; row++ {
		set(1, row, "STT")
		set(2, row, "CCCD")
		set(3, row, "Họ và tên")
		set(4, row, "Mã nhân viên")
	}
	for col, day := range fx.dayAnchors {
		set(col, fx.dayRow, day)
	}
	for col, d := range fx.helperDates {
		set(col, fx.dayRow-1, d)
	}
	set(fx.totalCol, fx.dayRow, "Tổng hợp") // summary block closes the day region
	for col, label := range fx.labels {
		set(col, fx.labelRow, label)
	}
	for col, rate := range fx.rates {
		set(col, fx.rateRow, rate)
	}
	set(1, fx.dataRow, 1)
	set(2, fx.dataRow, "031176000320")
	set(3, fx.dataRow, "Đinh Thị Tuyến")
	set(4, fx.dataRow, "LV000384")
	for col, hours := range fx.hours {
		set(col, fx.dataRow, hours)
	}
	return f
}

// evaK1Fixture mirrors the failed Bangchotcongluongtuanky1_EVA_2026_12.xlsx
// geometry: raised block, rate row between weekday row and label row.
func evaK1Fixture() gridFixture {
	return gridFixture{
		sheet:      "BCC",
		dayRow:     6,
		rateRow:    8,
		labelRow:   9,
		dataRow:    10,
		totalCol:   21,
		dayAnchors: map[int]int{9: 1, 13: 2, 17: 3},
		labels:     map[int]string{9: "CB N", 10: "OT N", 11: "CB Đ", 12: "OT Đ", 13: "CB N", 14: "OT N", 15: "CB Đ", 16: "OT Đ"},
		rates:      map[int]int{9: 36000, 10: 54000, 11: 46800, 12: 75600, 13: 36000, 14: 54000, 15: 46800, 16: 75600},
		hours:      map[int]float64{9: 8, 10: 3, 15: 8},
	}
}

// epk1Fixture mirrors the rateless Bangchamcongluongtuanky1_EPE_2026_12.xlsx
// geometry: raised block, compact labels, no rate row, 2-column day groups.
func epeK1Fixture() gridFixture {
	return gridFixture{
		sheet:      "BCC ",
		dayRow:     6,
		rateRow:    0,
		labelRow:   8,
		dataRow:    9,
		totalCol:   13,
		dayAnchors: map[int]int{5: 1, 7: 2, 9: 3},
		labels:     map[int]string{5: "HC", 6: "TCN", 7: "HC", 8: "TCN", 9: "HC", 10: "TCN", 11: "NN", 12: "TCNN"},
		hours:      map[int]float64{5: 8, 6: 4, 11: 8},
	}
}

// epK4Fixture mirrors the BCC+LƯƠNG+TUẦN+KỲ+4+DỰ+ÁN+EPE+T11.2026.xlsx
// geometry: shifted block, rates row between weekday row and label row.
func epeK4Fixture() gridFixture {
	return gridFixture{
		sheet:      "BCC ",
		dayRow:     8,
		rateRow:    10,
		labelRow:   11,
		dataRow:    12,
		totalCol:   11,
		dayAnchors: map[int]int{5: 22, 7: 23, 9: 24},
		labels:     map[int]string{5: "HC", 6: "TCN", 7: "HC", 8: "TCN", 9: "HC", 10: "TCN"},
		rates:      map[int]int{5: 33000, 6: 49500, 7: 33000, 8: 49500, 9: 33000, 10: 49500},
		hours:      map[int]float64{5: 8, 6: 3},
	}
}

func TestResolveHeaderGeometry_WeeklyGridVariants(t *testing.T) {
	cases := []struct {
		name string
		fx   gridFixture
		want bccHeaderGeometry
	}{
		{"eva raised", evaK1Fixture(), bccHeaderGeometry{dayRow: 6, labelRow: 9, rateRow: 8, firstRow: 10, startCol: 8, stopCol: 20}},
		{"epe raised rateless", epeK1Fixture(), bccHeaderGeometry{dayRow: 6, labelRow: 8, rateRow: 0, firstRow: 9, startCol: 4, stopCol: 12}},
		{"epe shifted", epeK4Fixture(), bccHeaderGeometry{dayRow: 8, labelRow: 11, rateRow: 10, firstRow: 12, startCol: 4, stopCol: 10}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := buildGridWorkbook(t, tc.fx)
			defer func() { _ = f.Close() }()
			geom, dayCols, err := resolveBCCHeaderGeometry(f, tc.fx.sheet)
			if err != nil {
				t.Fatalf("resolveBCCHeaderGeometry: %v", err)
			}
			if geom != tc.want {
				t.Errorf("geometry = %+v, want %+v", geom, tc.want)
			}
			for colIdx, wantDay := range map[int]int{tc.want.startCol: tc.fx.dayAnchors[tc.want.startCol+1]} {
				if got := dayCols[colIdx]; got != wantDay {
					t.Errorf("day anchor col %d = %d, want %d", colIdx, got, wantDay)
				}
			}
		})
	}
}

func TestParseBCCSheet_EvaRaisedLayout(t *testing.T) {
	fx := evaK1Fixture()
	f := buildGridWorkbook(t, fx)
	defer func() { _ = f.Close() }()
	data, err := parseBCCSheet(f, fx.sheet)
	if err != nil {
		t.Fatalf("parseBCCSheet: %v", err)
	}
	wantRates := map[string]int64{"CB N": 36000, "OT N": 54000, "CB Đ": 46800, "OT Đ": 75600}
	for label, want := range wantRates {
		if got := data.ShiftRates[label]; got != want {
			t.Errorf("rate %q = %d, want %d", label, got, want)
		}
	}
	if len(data.Employees) != 1 {
		t.Fatalf("employees = %d, want 1", len(data.Employees))
	}
	var sawCBĐ bool
	for _, e := range data.Employees[0].Entries {
		if e.ShiftLabel == "CB Đ" {
			sawCBĐ = true
			if e.DayNum != 2 || e.Hours != 8 {
				t.Errorf("CB Đ entry = day %d/%.1fh, want day 2/8h", e.DayNum, e.Hours)
			}
		}
		if e.DayNum == 17 {
			t.Errorf("phantom day 17 entry survived: %+v", e)
		}
	}
	if !sawCBĐ {
		t.Errorf("CB Đ entry missing")
	}
}

// The rateless weekly grid must carry the family label policy so the import
// prices TCN/NN cells through the same buckets the partner's rateful sheets
// reach via VND matching.
func TestWeeklyGridStrategy_RatelessLabelPolicy(t *testing.T) {
	fx := epeK1Fixture()
	f := buildGridWorkbook(t, fx)
	defer func() { _ = f.Close() }()

	data, format, err := ParseBCCData(f)
	if err != nil {
		t.Fatalf("ParseBCCData: %v", err)
	}
	if format != FormatLegacy {
		t.Fatalf("format = %v, want FormatLegacy (weekly grid prices through the legacy pipeline)", format)
	}
	if len(data.ShiftRates) != 0 {
		t.Fatalf("shiftRates = %v, want none (rateless)", data.ShiftRates)
	}
	if data.LabelHourTypes["TCN"] != "tăng ca" || data.LabelHourTypes["NN"] != "ca ngày" {
		t.Fatalf("LabelHourTypes = %v, want TCN→tăng ca and NN→ca ngày", data.LabelHourTypes)
	}
	if len(data.Employees) != 1 || len(data.Employees[0].Entries) != 3 {
		t.Fatalf("employees/entries = %d/%d, want 1/3", len(data.Employees), len(data.Employees[0].Entries))
	}
}

// A rateful weekly grid prices by VND matching, so the label policy stays
// unset — the generic rateless vocabulary must never leak into rateful files.
func TestWeeklyGridStrategy_RatefulKeepsGenericPricing(t *testing.T) {
	fx := evaK1Fixture()
	f := buildGridWorkbook(t, fx)
	defer func() { _ = f.Close() }()
	data, format, err := ParseBCCData(f)
	if err != nil {
		t.Fatalf("ParseBCCData: %v", err)
	}
	if format != FormatLegacy {
		t.Fatalf("format = %v, want FormatLegacy", format)
	}
	if data.LabelHourTypes != nil {
		t.Fatalf("LabelHourTypes = %v, want nil on a rateful file", data.LabelHourTypes)
	}
	if len(data.ShiftRates) != 4 {
		t.Fatalf("shiftRates = %v, want 4", data.ShiftRates)
	}
}

// The weekly-grid strategy must not claim the classic monthly grid: 28 day
// anchors exceed the weekly bound, so the workbook stays with legacy.
func TestWeeklyGridStrategy_RejectsMonthlyGrid(t *testing.T) {
	f := buildGridWorkbook(t, gridFixture{
		sheet:      "BCC",
		dayRow:     8,
		rateRow:    9,
		labelRow:   10,
		dataRow:    11,
		totalCol:   121,
		dayAnchors: daysRange(1, 28),
		labels:     map[int]string{9: "CB", 10: "OT", 13: "CB", 14: "OT"},
		rates:      map[int]int{9: 36000, 10: 45000, 13: 36000, 14: 45000},
		hours:      map[int]float64{9: 8, 10: 1.5},
	})
	defer func() { _ = f.Close() }()

	var weekly weeklyGridBCCStrategy
	if sheets, ok := weekly.Match(f); ok {
		t.Fatalf("weekly-grid claimed a monthly grid: %v", sheets)
	}
	data, format, err := ParseBCCData(f)
	if err != nil {
		t.Fatalf("ParseBCCData: %v", err)
	}
	if format != FormatLegacy {
		t.Fatalf("format = %v, want FormatLegacy", format)
	}
	if data.LabelHourTypes != nil {
		t.Fatalf("LabelHourTypes = %v, want nil (legacy strategy)", data.LabelHourTypes)
	}
	if len(data.Employees) != 1 {
		t.Fatalf("employees = %d, want 1", len(data.Employees))
	}
}

// A full-date helper row above the day row must not steal the day-row role
// from the "dd" serial row below it (EVA kỳ-4 ships one).
func TestResolveHeaderGeometry_HelperDateRowAbove(t *testing.T) {
	f := buildGridWorkbook(t, evaK4StyleFixture())
	defer func() { _ = f.Close() }()
	if got := detectDayRow(f, "BCC"); got != 7 {
		t.Fatalf("detectDayRow = %d, want 7 (helper row must lose the tie)", got)
	}
}

// evaK4StyleFixture mirrors the BCC+LƯƠNG+TUẦN+KỲ+4+DỰ+ÁN+EVA+T11.2026+V1
// layout: real-date helper row 6, day anchors row 7, rates row 9, labels
// row 10, employees row 11.
func evaK4StyleFixture() gridFixture {
	fx := gridFixture{
		sheet:      "BCC",
		dayRow:     7,
		rateRow:    9,
		labelRow:   10,
		dataRow:    11,
		totalCol:   21,
		dayAnchors: map[int]int{9: 22, 13: 23, 17: 24},
		labels:     map[int]string{9: "CB N", 10: "OT N", 11: "CB Đ", 12: "OT Đ", 13: "CB N", 14: "OT N", 15: "CB Đ", 16: "OT Đ"},
		rates:      map[int]int{9: 36000, 10: 54000, 11: 46800, 12: 75600, 13: 36000, 14: 54000, 15: 46800, 16: 75600},
		hours:      map[int]float64{9: 8, 10: 4},
	}
	fx.helperDates = map[int]time.Time{9: time.Date(2026, 11, 22, 0, 0, 0, 0, time.UTC), 13: time.Date(2026, 11, 23, 0, 0, 0, 0, time.UTC)}
	return fx
}

func daysRange(from, to int) map[int]int {
	anchors := make(map[int]int)
	col := 9
	for day := from; day <= to; day++ {
		anchors[col] = day
		col += 4
	}
	return anchors
}
