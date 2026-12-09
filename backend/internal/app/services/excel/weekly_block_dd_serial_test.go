package excel

import (
	"strings"
	"testing"
	"time"

	excelize "github.com/xuri/excelize/v2"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// buildDDSerialWeeklyBlock builds an EPE-style weekly block sheet: identity
// headers and one merged day anchor per 2-sub-column block share row 6, the
// anchors being raw day-of-month serials in dd-formatted cells (no full
// dates). Below it a weekday row, a bare-label row (HC/TCN, NN/TCNN on the
// Sunday block) and a "Tổng hợp" summary block right of the day region.
// days carries one day number per block, starting at column E.
func buildDDSerialWeeklyBlock(t *testing.T, days []int) *excelize.File {
	t.Helper()
	const sheet = "BCC "
	f := excelize.NewFile()
	require.NoError(t, f.SetSheetName("Sheet1", sheet))

	set := func(col, row int, v any) {
		cn, err := excelize.CoordinatesToCellName(col, row)
		require.NoError(t, err)
		require.NoError(t, f.SetCellValue(sheet, cn, v))
	}

	set(1, 5, "BẢNG CHẤM CÔNG EPE THÁNG11/2026")
	set(1, 6, "STT")
	set(2, 6, "CCCD")
	set(3, 6, "Họ và tên")
	set(4, 6, "Mã nhân viên")

	dd := "dd"
	ddStyle, err := f.NewStyle(&excelize.Style{CustomNumFmt: &dd})
	require.NoError(t, err)
	weekdays := []string{"T3", "T4", "T5", "T6", "T7", "CN", "T7"}
	for i, day := range days {
		anchorCol := 5 + i*2
		hCell, err := excelize.CoordinatesToCellName(anchorCol, 6)
		require.NoError(t, err)
		tailCell, err := excelize.CoordinatesToCellName(anchorCol+1, 6)
		require.NoError(t, err)
		set(anchorCol, 6, day)
		require.NoError(t, f.MergeCell(sheet, hCell, tailCell))
		require.NoError(t, f.SetCellStyle(sheet, hCell, tailCell, ddStyle))
		set(anchorCol, 7, weekdays[i%len(weekdays)])
		// HC/TCN sub-columns; the Sunday block (CN) carries NN/TCNN like EPE.
		if weekdays[i%len(weekdays)] == "CN" {
			set(anchorCol, 8, "NN")
			set(anchorCol+1, 8, "TCNN")
		} else {
			set(anchorCol, 8, "HC")
			set(anchorCol+1, 8, "TCN")
		}
	}

	// Summary block right of the day region — must never parse as days.
	set(19, 6, "Tổng hợp")
	require.NoError(t, f.MergeCell(sheet, "S6", "V7"))
	set(19, 8, "HC")
	set(20, 8, "TCN")

	// Employee rows.
	set(1, 9, "01")
	set(2, 9, "031091004528")
	set(3, 9, "Nhân Viên Một")
	set(4, 9, "HTV2110")
	set(5, 9, 8.0) // day 1 HC
	set(6, 9, 3.0) // day 1 TCN (merge-tail column)
	set(9, 9, 8.0) // day 3 HC
	set(1, 10, "02")
	set(2, 10, "031206013836")
	set(3, 10, "Nhân Viên Hai")
	set(4, 10, "HTV2081")
	set(7, 10, 8.0)  // day 2 HC
	set(11, 10, 8.0) // day 4 HC
	set(15, 10, 8.0) // day 6 NN
	return f
}

// The dd-serial EPE flavor must be claimed by the weekly block fingerprint
// (not fall through to the legacy sheet-name rule that cannot read it).
func TestDetectFormat_WeeklyBlockDDSerialAnchors(t *testing.T) {
	f := buildDDSerialWeeklyBlock(t, []int{1, 2, 3, 4, 5, 6, 7})
	defer func() { _ = f.Close() }()

	det, err := DetectFormat(f)
	require.NoError(t, err)
	assert.Equal(t, FormatWeeklyBCC, det.Format)
	assert.Equal(t, []string{"BCC "}, det.WeeklyBCCSheets)
}

// dd-serial anchors take the month from forMonth; every sub-column inherits
// its block anchor (the TCN merge-tail column must land on day 1) and the
// bare HC/TCN/NN labels become groups priced downstream.
func TestParseWeeklyBlockBCC_DDSerialAnchorsUseForMonth(t *testing.T) {
	f := buildDDSerialWeeklyBlock(t, []int{1, 2, 3, 4, 5, 6, 7})
	defer func() { _ = f.Close() }()

	data, err := ParseWeeklyBCCFile(f, []string{"BCC "}, "2026-12")
	require.NoError(t, err)

	byShift := make(map[string]WeeklyBCCSheetData, len(data.Sheets))
	for _, s := range data.Sheets {
		byShift[s.ShiftType] = s
	}
	require.Contains(t, byShift, "HC")
	require.Contains(t, byShift, "TCN")
	require.Contains(t, byShift, "NN")
	assert.NotContains(t, byShift, "TCNN", "no hours under TCNN — no group")

	dec := func(day int) time.Time { return time.Date(2026, 12, day, 0, 0, 0, 0, time.UTC) }
	hc := byShift["HC"]
	require.Len(t, hc.Employees, 2)
	assert.Equal(t, "031091004528", hc.Employees[0].EmployeeCode)
	require.Len(t, hc.Employees[0].Entries, 2)
	assert.Equal(t, dec(1), hc.Employees[0].Entries[0].Date)
	assert.InDelta(t, 8.0, hc.Employees[0].Entries[0].Hours, 1e-9)
	assert.Equal(t, dec(3), hc.Employees[0].Entries[1].Date)
	assert.Equal(t, "031206013836", hc.Employees[1].EmployeeCode)
	require.Len(t, hc.Employees[1].Entries, 2)
	assert.Equal(t, dec(2), hc.Employees[1].Entries[0].Date)
	assert.Equal(t, dec(4), hc.Employees[1].Entries[1].Date)

	tcn := byShift["TCN"]
	require.Len(t, tcn.Employees, 1)
	require.Len(t, tcn.Employees[0].Entries, 1)
	assert.Equal(t, dec(1), tcn.Employees[0].Entries[0].Date, "TCN merge-tail column inherits day 1")
	assert.InDelta(t, 3.0, tcn.Employees[0].Entries[0].Hours, 1e-9)

	nn := byShift["NN"]
	require.Len(t, nn.Employees, 1)
	require.Len(t, nn.Employees[0].Entries, 1)
	assert.Equal(t, dec(6), nn.Employees[0].Entries[0].Date)
}

// dd-serial anchors without a usable import month cannot be dated.
func TestParseWeeklyBlockBCC_DDSerialAnchorsRequireForMonth(t *testing.T) {
	f := buildDDSerialWeeklyBlock(t, []int{1, 2, 3})
	defer func() { _ = f.Close() }()

	_, err := ParseWeeklyBCCFile(f, []string{"BCC "}, "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "không hợp lệ")
}

// A day the anchor month lacks (a 29/31 cell in a 28-day February) is file
// corruption — reject with an actionable reason, never normalize silently.
// The rejection names the first invalid day in column order.
func TestParseWeeklyBlockBCC_DDSerialDayBeyondMonthEnd(t *testing.T) {
	f := buildDDSerialWeeklyBlock(t, []int{28, 29, 31})
	defer func() { _ = f.Close() }()

	_, err := ParseWeeklyBCCFile(f, []string{"BCC "}, "2026-02")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "không tồn tại")
	assert.True(t, strings.Contains(err.Error(), "ngày 29"), "error names the bad day: %v", err)
}
