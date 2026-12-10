package services

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	excelparser "api-server/internal/app/services/excel"
	"api-server/internal/domain"
	"api-server/internal/pkg/clock"
)

func marshalErrors(errs []domain.ImportError) *string {
	if len(errs) == 0 {
		return nil
	}
	b, err := json.Marshal(errs)
	if err != nil {
		return nil
	}
	s := string(b)
	return &s
}

// FirstErrorReason extracts the first error reason from a JSON error detail string.
func FirstErrorReason(detail *string) string {
	if detail == nil {
		return "unknown"
	}
	var errs []domain.ImportError
	if err := json.Unmarshal([]byte(*detail), &errs); err != nil || len(errs) == 0 {
		return *detail
	}
	return errs[0].Reason
}

// parseForMonth wraps clock.ParseMonth with the import pipeline's year-range
// guard. Deliberately NOT shared with excelparser.parseForMonth (weekly
// payment): that variant accepts a different format set with different error
// text. The two look duplicated but are different contracts — do not merge.
func parseForMonth(forMonth string) (int, time.Month, error) {
	t, err := clock.ParseMonth(forMonth)
	if err != nil {
		return 0, 0, fmt.Errorf("định dạng tháng không hợp lệ: %q: %w", forMonth, err)
	}
	if t.Year() < 2000 || t.Year() > 2100 {
		return 0, 0, fmt.Errorf("năm không hợp lệ: %d", t.Year())
	}
	return t.Year(), t.Month(), nil
}

// deducePosition determines the best position for auto-created employees by matching
// BCC shift rates against the project's payrate configuration.
// Payrate paths are "position.dayType.hourType" → rate. We find which position
// has the most matching rates with the BCC shift rates.
func deducePosition(flatRates map[string]int, shiftRates map[string]int64) string {
	if len(flatRates) == 0 || len(shiftRates) == 0 {
		return "phổ thông"
	}

	// Collect unique BCC rate values (the VND amounts from row 10 of BCC sheet).
	bccRates := make(map[int]bool, len(shiftRates))
	for _, r := range shiftRates {
		if r > 0 {
			bccRates[int(r)] = true
		}
	}
	if len(bccRates) == 0 {
		return "phổ thông"
	}

	// For each position, count how many of its payrate values match BCC rates.
	positionHits := make(map[string]int)
	for path, rate := range flatRates {
		if rate == 0 {
			continue
		}
		if !bccRates[rate] {
			continue
		}
		parts := strings.Split(path, ".")
		if len(parts) < 1 || parts[0] == "" {
			continue
		}
		positionHits[parts[0]]++
	}

	if len(positionHits) == 0 {
		return "phổ thông"
	}

	// Pick the position with the most matching rates.
	best := "phổ thông"
	bestCount := 0
	for pos, count := range positionHits {
		if count > bestCount {
			bestCount = count
			best = pos
		}
	}
	return best
}

// shiftLabelHourType maps a rateless BCC shift label to a payrate hour type.
// Rateless templates (e.g. Samsung SDS) carry no VND rate row; their columns
// only distinguish regular hours (CB, CN, HC) from overtime (OT, OT CN).
// Regular labels are matched as whole tokens — substring matching would
// mis-bucket compact codes from other templates (e.g. "TCN" = tăng ca đêm)
// as regular hours and silently underpay them. Returns false for labels
// outside the vocabulary so unknown columns still surface the missing-rate
// error instead of being silently mis-mapped.
func shiftLabelHourType(label string) (string, bool) {
	v := strings.ToUpper(strings.TrimSpace(label))
	if v == "" {
		return "", false
	}
	if strings.Contains(v, "OT") {
		return "tăng ca", true
	}
	for _, tok := range strings.Fields(v) {
		switch tok {
		case "CB", "CN", "HC":
			return "ca ngày", true
		}
	}
	return "", false
}

// flatRatesHaveBucket reports whether any flattened payrate path carries the
// given (dayType, hourType) combination, regardless of position. The rateless
// label fallback uses it so unknown buckets surface the standard missing-rate
// row error instead of a generic bulk-create failure downstream.
func flatRatesHaveBucket(flatRates map[string]int, dayType, hourType string) bool {
	wantDay := canonicalBCCRateKeySegment(dayType)
	wantHour := canonicalBCCRateKeySegment(hourType)
	for path, rate := range flatRates {
		if rate == 0 {
			// A bucket explicitly configured at 0 VND is equivalent to absent
			// (the legacy rate path skips zero rates) — surface the standard
			// missing-rate error instead of passing the import gate.
			continue
		}
		parts := strings.Split(path, ".")
		if len(parts) != 3 {
			continue
		}
		if canonicalBCCRateKeySegment(parts[1]) == wantDay &&
			canonicalBCCRateKeySegment(parts[2]) == wantHour {
			return true
		}
	}
	return false
}

// rateTarget is the (dayType, hourType) payrate bucket a BCC entry resolves to.
type rateTarget struct{ dayType, hourType string }

// dayTypePriority orders payrate day types when several buckets could serve
// the same rate or label: normal days first, then rest days, then holidays.
var dayTypePriority = map[string]int{
	"ngày thường": 0, "thường": 0,
	"ngày nghỉ": 1, "nghỉ": 1,
	"ngày lễ": 2, "lễ": 2,
}

// labelRateTarget resolves a shift label directly against payrate hour-type
// leaves (label-keyed model): the file's column codes must exist in the
// config, and the rate is determined purely by the label. Position is
// intentionally ignored — single-position projects do not key rates by
// assignment position. When several day types carry the same label,
// dayTypePriority picks the winner (ngày thường first); equal-priority ties
// (synonym day types, multi-position configs) resolve to the smallest day
// type string so the result never depends on map iteration order.
func labelRateTarget(flatRates map[string]int, label string) (rateTarget, bool) {
	want := canonicalBCCRateKeySegment(label)
	if want == "" {
		return rateTarget{}, false
	}
	found := false
	best := rateTarget{}
	bestPri := 0
	for path, rate := range flatRates {
		if rate == 0 {
			continue
		}
		parts := strings.Split(path, ".")
		if len(parts) != 3 {
			continue
		}
		if canonicalBCCRateKeySegment(parts[2]) != want {
			continue
		}
		pri, known := dayTypePriority[parts[1]]
		if !known {
			continue
		}
		if !found || pri < bestPri || (pri == bestPri && parts[1] < best.dayType) {
			best = rateTarget{parts[1], parts[2]}
			bestPri = pri
			found = true
		}
	}
	return best, found
}

// dateRowEmployeeToSTKRows converts date-row template employees into STK rows
// so the existing employee auto-creation block (create-if-missing + best-effort
// bank capture + project assignment) runs unchanged for the new template.
func dateRowEmployeeToSTKRows(employees []excelparser.BCCEmployeeData) []excelparser.STKRow {
	rows := make([]excelparser.STKRow, 0, len(employees))
	for _, emp := range employees {
		rows = append(rows, excelparser.STKRow{
			CCCD:        emp.CCCD,
			FullName:    emp.FullName,
			BankAccount: emp.BankAccount,
			BankName:    emp.BankName,
			Mobile:      emp.Mobile,
		})
	}
	return rows
}

// bccNameIndex indexes the project's active assignments by normalized employee
// name. Partner templates occasionally ship a row whose "Mã nhân viên" (CCCD)
// cell is blank for a person added to the template after it was generated; the
// name column still identifies them, so such a row is resolvable when exactly
// one active assignment in the project carries that name.
type bccNameIndex map[string][]*domain.ProjectEmployee

// newBCCNameIndex builds the name index from the project's active assignments.
func newBCCNameIndex(assignments []*domain.ProjectEmployee) bccNameIndex {
	idx := make(bccNameIndex, len(assignments))
	for _, a := range assignments {
		name := bccNormName(a.EmployeeName)
		if name == "" {
			continue
		}
		idx[name] = append(idx[name], a)
	}
	return idx
}

// lookup returns the single assignment whose employee name matches fullName
// (NFC-normalized, case- and whitespace-insensitive). ambiguous reports that
// several assignments share the name: a row carrying no identifier must never
// pick one of two employees, because the assignment decides the stored
// position and therefore the payrate.
func (idx bccNameIndex) lookup(fullName string) (assignment *domain.ProjectEmployee, ambiguous bool) {
	matches := idx[bccNormName(fullName)]
	switch len(matches) {
	case 0:
		return nil, false
	case 1:
		return matches[0], false
	default:
		return nil, true
	}
}

// mergeSTKRows folds rows parsed from a real STK sheet into the BCC-derived
// rows. STK is the bank-dedicated sheet, so for the same CCCD its account,
// bank, and mobile win over the BCC sheet's columns; STK-only rows (hires
// absent from the BCC sheet) are appended so they are created and assigned.
func mergeSTKRows(base, stk []excelparser.STKRow) []excelparser.STKRow {
	idx := make(map[string]int, len(base))
	for i, r := range base {
		if r.CCCD != "" {
			idx[r.CCCD] = i
		}
	}
	for _, r := range stk {
		if r.CCCD == "" {
			continue
		}
		if i, ok := idx[r.CCCD]; ok {
			if r.BankAccount != "" {
				base[i].BankAccount = r.BankAccount
			}
			if r.BankName != "" {
				base[i].BankName = r.BankName
			}
			if r.Mobile != "" {
				base[i].Mobile = r.Mobile
			}
			continue
		}
		idx[r.CCCD] = len(base)
		base = append(base, r)
	}
	return base
}

// earliestInMonthDay returns the smallest day-of-month carrying hours inside
// the import month, or 0 when the file has no in-month entries. Date-row
// files straddle months (e.g. 21/08–24/09): out-of-month days must not feed
// the position-deduction probe, which targets a day of the import month.
// Zero-hour entries (deletion requests) are skipped too. Used only to pick
// the probe date for assignment-position deduction — rate resolution is
// per-entry-date through the shared payrate resolver and does not
// consume this value.
func earliestInMonthDay(employees []excelparser.BCCEmployeeData, year int, month time.Month) int {
	earliest := 0
	for _, emp := range employees {
		for _, e := range emp.Entries {
			if e.DayNum <= 0 || e.Hours <= 0 {
				continue
			}
			if e.FullDate != nil && (e.FullDate.Year() != year || e.FullDate.Month() != month) {
				continue
			}
			if earliest == 0 || e.DayNum < earliest {
				earliest = e.DayNum
			}
		}
	}
	return earliest
}

// resolveBCCEntryTarget maps one imported entry to its payrate bucket. Order:
// the file's own rate row first (rate is king); then label-keyed resolution —
// only for date-row templates, whose column codes name payrate shift leaves;
// then the rateless calendar fallback (label regular/overtime + calendar day
// type). labelKeyed must be false for legacy files: their CN means "ca ngày"
// while a date-row config's CN leaf means Chủ Nhật, so label-first would
// silently re-price old templates. The calendar fallback applies to rateless
// templates only — rate-carrying files must fail loudly on an unknown rate.
// familyLabels is the parsing family's rateless label policy (nil when the
// family has none); a hit there wins over the generic label vocabulary so a
// family's compact codes never leak across templates.
//
// labelDayType is the day type the file's own shift-code row declares for
// the column block (date-row family; "" when the code carries no day
// semantics, e.g. Samsung SDS's CB). Inside the rateless fallback it
// outranks the calendar: Supra's Saturday "NT" blocks price ngày thường
// instead of the calendar's ngày nghỉ, while unlabeled columns keep the
// calendar behavior Saturday-rest templates rely on.
func resolveBCCEntryTarget(
	shiftRates map[string]int64,
	rateToTarget map[int]rateTarget,
	flatRates map[string]int,
	label string,
	labelDayType string,
	date time.Time,
	rateless, labelKeyed bool,
	familyLabels map[string]string,
) (rateTarget, bool) {
	rate := int(shiftRates[label])
	if target, ok := rateToTarget[rate]; ok {
		return target, true
	}
	if labelKeyed {
		if cand, found := labelRateTarget(flatRates, label); found {
			return cand, true
		}
	}
	if rateless {
		hourType, byFamily := familyLabels[label]
		if !byFamily {
			var labelOK bool
			hourType, labelOK = shiftLabelHourType(label)
			if !labelOK {
				return rateTarget{}, false
			}
		}
		dayType := labelDayType
		if dayType == "" {
			dayType = determineDayType(date)
		}
		cand := rateTarget{dayType: dayType, hourType: hourType}
		if flatRatesHaveBucket(flatRates, cand.dayType, cand.hourType) {
			return cand, true
		}
	}
	return rateTarget{}, false
}

// bccCrossMonthError enforces the one-file-per-month import contract
// (owner ruling 2026-11-10): a payroll cycle straddling two months
// (e.g. 29/10–07/11) pasted into one file is an uploader mistake, not a
// software case — it must fail with an actionable split-file error instead of
// silently dropping the foreign days or re-booking them under the wrong
// month. dates are the file's WORKED full-calendar dates (hours > 0, so a
// zero cell never blocks); day-number templates carry no month identity and
// cannot be checked, which is why only full-date flows call this.
func bccCrossMonthError(dates []time.Time, year int, month time.Month, loc *time.Location) string {
	monthStart := time.Date(year, month, 1, 0, 0, 0, 0, loc)
	monthEnd := monthStart.AddDate(0, 1, -1)
	var stray []time.Time
	for _, d := range dates {
		day := time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, loc)
		if day.Before(monthStart) || day.After(monthEnd) {
			stray = append(stray, day)
		}
	}
	if len(stray) == 0 {
		return ""
	}
	sort.Slice(stray, func(i, j int) bool { return stray[i].Before(stray[j]) })
	return fmt.Sprintf("File có ngày công ngoài tháng đang import (tháng %s) — tách file theo từng tháng (29-31/10 một file, 1-7/11 một file). Các ngày bị lẫn: %s",
		monthStart.Format("01/2006"), formatStrayDates(stray))
}

// formatStrayDates renders sorted stray days as compact contiguous runs per
// month: "1-7/11/2026, 29/12/2026".
func formatStrayDates(stray []time.Time) string {
	var parts []string
	for i := 0; i < len(stray); {
		j := i
		for j+1 < len(stray) &&
			stray[j+1].Month() == stray[i].Month() && stray[j+1].Year() == stray[i].Year() &&
			stray[j+1].Day() == stray[j].Day()+1 {
			j++
		}
		if j == i {
			parts = append(parts, stray[i].Format("2/1/2006"))
		} else {
			parts = append(parts, fmt.Sprintf("%d-%s", stray[i].Day(), stray[j].Format("2/1/2006")))
		}
		i = j + 1
	}
	return strings.Join(parts, ", ")
}
