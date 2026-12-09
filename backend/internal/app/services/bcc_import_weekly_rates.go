package services

import (
	"fmt"
	"sort"
	"strings"
	"time"

	excelparser "api-server/internal/app/services/excel"
	"api-server/internal/domain"
	domainservices "api-server/internal/domain/services"
	"api-server/internal/pkg/utils"

	"golang.org/x/text/unicode/norm"
)

// wbccRateKey groups rate lookups by (position, dayType) for weekly BCC imports.
type wbccRateKey struct {
	position string
	dayType  string
}

// weeklyBCCMissingAssignmentError builds the (once-per-employee) row error for a
// weekly sheet row that could not be matched to a project assignment. When the
// row's "Mã nhân viên" (CCCD) cell is blank the reason names the blank cell
// instead of quoting an empty CCCD, because that cell is the actionable defect
// — the name alone only resolves when exactly one active assignment matches it
// (ambiguousName reports that several do, which must stay an error).
//
// reportedKeys dedupes one error per employee: keyed by CCCD when the row has
// one, by normalized name otherwise, so two different name-only rows do not
// collapse into a single reported error.
func weeklyBCCMissingAssignmentError(
	cccd string,
	fullName string,
	ambiguousName bool,
	blockedCCCDs map[string]struct{},
	reportedKeys map[string]struct{},
) *domain.ImportError {
	if isWeeklyBCCEmployeeBlocked(blockedCCCDs, cccd) {
		return nil
	}
	dedupeKey := cccd
	if dedupeKey == "" {
		dedupeKey = "name:" + bccNormName(fullName)
	}
	if _, reported := reportedKeys[dedupeKey]; reported {
		return nil
	}
	reportedKeys[dedupeKey] = struct{}{}

	reason := fmt.Sprintf("không tìm thấy nhân viên với CCCD \"%s\" trong dự án", cccd)
	if cccd == "" {
		switch {
		case strings.TrimSpace(fullName) == "":
			reason = "dòng thiếu cả mã CCCD và tên nhân viên"
		case ambiguousName:
			reason = fmt.Sprintf("dòng thiếu mã CCCD và có nhiều nhân viên tên \"%s\" trong dự án", fullName)
		default:
			reason = fmt.Sprintf("dòng thiếu mã CCCD và không có nhân viên tên \"%s\" trong dự án", fullName)
		}
	}
	return &domain.ImportError{
		Employee: fullName,
		Reason:   reason,
	}
}

func isWeeklyBCCEmployeeBlocked(blockedCCCDs map[string]struct{}, cccd string) bool {
	_, blocked := blockedCCCDs[cccd]
	return blocked
}

// shiftInConfig reports whether shiftType appears as a leaf key in the flattened
// payrate (case-insensitive), regardless of its rate value. Used to validate that
// a BCC sheet's shift exists in the payrate active for a given date.
func shiftInConfig(flatRates map[string]int, shiftType string) bool {
	if len(flatRates) == 0 {
		return false
	}
	target := strings.ToLower(shiftType)
	for path := range flatRates {
		parts := strings.Split(path, ".")
		if len(parts) >= 3 && strings.ToLower(parts[len(parts)-1]) == target {
			return true
		}
	}
	return false
}

// buildShiftRatesForShift collects every non-zero rate path whose leaf matches
// shiftType (case-insensitive), grouped by (position, dayType) for quick lookup.
func buildShiftRatesForShift(flatRates map[string]int, shiftType string) map[wbccRateKey]int {
	shiftRates := make(map[wbccRateKey]int)
	target := strings.ToLower(shiftType)
	for path, rate := range flatRates {
		if rate == 0 {
			continue
		}
		parts := strings.Split(path, ".")
		if len(parts) < 3 {
			continue
		}
		if strings.ToLower(parts[len(parts)-1]) != target {
			continue
		}
		position := parts[0]
		dayType := strings.Join(parts[1:len(parts)-1], ".")
		key := wbccRateKey{position: canonicalBCCRateKeySegment(position), dayType: canonicalBCCRateKeySegment(dayType)}
		shiftRates[key] = rate
	}
	return shiftRates
}

// weeklyBCCStandardLeafAliases maps bare weekly-block shift labels to the
// standard Vietnamese shift leaves ("ca ngày" / "tăng ca" under "ngày
// thường" / "ngày nghỉ"). Partners shipping plain HC/TCN/NN/TCNN labels
// (EPE) price from the project's EXISTING bảng lương — the same effective
// prices their files carried in their own rate row when the legacy path read
// them — instead of demanding new label leaves. Only consulted when no leaf
// matches the shift label; partners whose leaves name their labels
// (BCC-HC sheets, "HC 100%" block labels) are untouched.
var weeklyBCCStandardLeafAliases = map[string]struct{ dayType, leaf string }{
	"HC":   {"ngày thường", "ca ngày"},
	"TCN":  {"ngày thường", "tăng ca"},
	"NN":   {"ngày nghỉ", "ca ngày"},
	"TCNN": {"ngày nghỉ", "tăng ca"},
}

// weeklyBCCAliasShiftRates prices a bare shift label from the standard
// leaves of the flattened payrate. Every matched position's rate lands on
// the "ngày thường" lookup key the weekly pipeline prices by — the shift
// label already encodes the day type, so NN/TCNN still resolve while the
// lookup stays on its fixed day type. Zero source rates mean "not
// configured" and are skipped, matching buildShiftRatesForShift.
func weeklyBCCAliasShiftRates(flatRates map[string]int, shiftType string) map[wbccRateKey]int {
	alias, ok := weeklyBCCStandardLeafAliases[strings.ToUpper(strings.TrimSpace(shiftType))]
	if !ok {
		return nil
	}
	aliasDayType := canonicalBCCRateKeySegment(alias.dayType)
	aliasLeaf := canonicalBCCRateKeySegment(alias.leaf)
	rates := make(map[wbccRateKey]int)
	for path, rate := range flatRates {
		if rate <= 0 {
			continue
		}
		parts := strings.Split(path, ".")
		if len(parts) < 3 {
			continue
		}
		dayType := canonicalBCCRateKeySegment(strings.Join(parts[1:len(parts)-1], "."))
		leaf := canonicalBCCRateKeySegment(parts[len(parts)-1])
		if dayType != aliasDayType || leaf != aliasLeaf {
			continue
		}
		position := canonicalBCCRateKeySegment(parts[0])
		rates[wbccRateKey{position: position, dayType: aliasDayType}] = rate
	}
	return rates
}

// weeklyBCCStoreHourType resolves the HourType/DayType a weekly row must
// STORE so its paytype path prices in the project's bảng lương. Labels the
// config names directly store verbatim; bare EPE-style labels (HC/TCN/NN/
// TCNN) store the standard leaf and its day type — what the legacy path and
// the manual UI write for the same work — so the zero-rate check, payroll
// pricing, and re-upload replacement (employee, date, hour type) all resolve.
// ok=false keeps the sheet label verbatim.
func weeklyBCCStoreHourType(flatRates map[string]int, shiftType string) (hourType, dayType string, ok bool) {
	if shiftInConfig(flatRates, shiftType) {
		return "", "", false
	}
	alias, ok := weeklyBCCStandardLeafAliases[strings.ToUpper(strings.TrimSpace(shiftType))]
	if !ok {
		return "", "", false
	}
	return alias.leaf, alias.dayType, true
}

// weeklyBCCShiftPriceable reports whether a shift can be priced from the
// flattened payrate: either a leaf matches the shift label directly, or the
// label maps onto a configured standard leaf (weeklyBCCStandardLeafAliases).
func weeklyBCCShiftPriceable(flatRates map[string]int, shiftType string) bool {
	return shiftInConfig(flatRates, shiftType) || len(weeklyBCCAliasShiftRates(flatRates, shiftType)) > 0
}

// canonicalBCCRateKeySegment makes human-facing Vietnamese labels comparable
// with flattened payrate path segments. Shift keys are matched separately.
func canonicalBCCRateKeySegment(value string) string {
	return strings.TrimSpace(utils.NormalizeVietnamese(norm.NFC.String(value)))
}

func weeklyBCCWeekendFallbackKey(position string) wbccRateKey {
	return wbccRateKey{
		position: canonicalBCCRateKeySegment(position),
		dayType:  canonicalBCCRateKeySegment("ngày nghỉ"),
	}
}

func weeklyPaymentRateKey(sheetPosition string) wbccRateKey {
	return wbccRateKey{
		position: canonicalBCCRateKeySegment(sheetPosition),
		dayType:  canonicalBCCRateKeySegment("ngày thường"),
	}
}

// buildWeeklyPaymentPositions makes the resolved position the authoritative
// source for each employee's project position. An employee cannot safely
// belong to two different positions because assignment position is later used
// to construct the persisted paytype and resolve the final rate. The conflict
// check compares resolved positions, so the same employee appearing on two
// sheets only blocks when the sheets resolve differently.
func buildWeeklyPaymentPositions(
	sheets []excelparser.WeeklyPaymentSheetData,
	resolvePosition func(sheet excelparser.WeeklyPaymentSheetData, emp excelparser.WeeklyPaymentEmployeeData) string,
) (map[string]string, map[string]struct{}, []domain.ImportError) {
	positions := make(map[string]string)
	blocked := make(map[string]struct{})
	var importErrors []domain.ImportError

	for _, sheet := range sheets {
		for _, employee := range sheet.Employees {
			cccd := strings.TrimSpace(employee.EmployeeCode)
			if cccd == "" {
				continue
			}
			if _, alreadyBlocked := blocked[cccd]; alreadyBlocked {
				continue
			}

			resolved := resolvePosition(sheet, employee)
			existingPosition, exists := positions[cccd]
			if !exists {
				positions[cccd] = resolved
				continue
			}
			if canonicalBCCRateKeySegment(existingPosition) == canonicalBCCRateKeySegment(resolved) {
				continue
			}

			delete(positions, cccd)
			blocked[cccd] = struct{}{}
			importErrors = append(importErrors, domain.ImportError{
				Employee: employee.FullName,
				Reason: fmt.Sprintf("nhân viên %q xuất hiện ở nhiều sheet vị trí (%s, %s)",
					employee.FullName, existingPosition, resolved),
			})
		}
	}

	return positions, blocked, importErrors
}

// weeklyPaymentPositionResolver builds the single position-resolution closure
// both weekly-payment consumers share. Customer-confirmed contract: the raw
// "Lương 8h" integer IS the position when it names one of the positions
// configured for the import month (POURIN renames its positions to the salary
// value, 800000 → "800000"); otherwise the sheet name stays authoritative
// (TBD's "Lương 520" sheets whose tier cells 520000 name nothing configured).
func weeklyPaymentPositionResolver(
	resolver *payrateResolver,
	monthStart, monthEnd time.Time,
) func(sheet excelparser.WeeklyPaymentSheetData, emp excelparser.WeeklyPaymentEmployeeData) string {
	configured := make(map[string]struct{})
	for _, name := range resolver.positionNamesForMonth(monthStart, monthEnd) {
		configured[canonicalBCCRateKeySegment(name)] = struct{}{}
	}
	return func(sheet excelparser.WeeklyPaymentSheetData, emp excelparser.WeeklyPaymentEmployeeData) string {
		if candidate := excelparser.PositionFromSalaryValue(emp.SalaryTierRaw); candidate != "" {
			if _, ok := configured[canonicalBCCRateKeySegment(candidate)]; ok {
				return candidate
			}
		}
		return sheet.Position
	}
}

func planWeeklyPaymentPositionCorrections(
	assignments []*domain.ProjectEmployee,
	positionByCCCD map[string]string,
	includeFlexibleEmployees bool,
) map[uint]posCorrection {
	corrections := make(map[uint]posCorrection)
	for _, assignment := range assignments {
		expectedPosition := positionByCCCD[assignment.EmployeeCCCD]
		if expectedPosition == "" || canonicalBCCRateKeySegment(assignment.Position) == canonicalBCCRateKeySegment(expectedPosition) {
			continue
		}
		corrections[assignment.EmployeeID] = posCorrection{
			assignmentID: assignment.ID,
			employeeID:   assignment.EmployeeID,
			oldPosition:  assignment.Position,
			newPosition:  expectedPosition,
			employeeName: assignment.EmployeeName,
		}
	}
	return corrections
}

func selectWeeklyPaymentPositionCorrections(
	entries []domainservices.BulkCreateTimesheetEntry,
	planned map[uint]posCorrection,
) []posCorrection {
	selectedByAssignment := make(map[uint]posCorrection)
	for _, entry := range entries {
		if correction, ok := planned[entry.EmployeeID]; ok {
			selectedByAssignment[correction.assignmentID] = correction
		}
	}
	assignmentIDs := make([]uint, 0, len(selectedByAssignment))
	for assignmentID := range selectedByAssignment {
		assignmentIDs = append(assignmentIDs, assignmentID)
	}
	sort.Slice(assignmentIDs, func(i, j int) bool { return assignmentIDs[i] < assignmentIDs[j] })

	selected := make([]posCorrection, 0, len(assignmentIDs))
	for _, assignmentID := range assignmentIDs {
		selected = append(selected, selectedByAssignment[assignmentID])
	}
	return selected
}

// getShiftTypes extracts unique leaf-level shift type names from flattened payrate paths.
// For paths like "pho thong.ngay thuong.HC" → returns ["HC"].
func getShiftTypes(flatRates map[string]int) []string {
	seen := make(map[string]bool)
	var shiftTypes []string
	for path := range flatRates {
		parts := strings.Split(path, ".")
		if len(parts) >= 3 {
			leaf := parts[len(parts)-1]
			if !seen[leaf] {
				seen[leaf] = true
				shiftTypes = append(shiftTypes, leaf)
			}
		}
	}
	return shiftTypes
}

// determineDayType returns the Vietnamese day type string based on the calendar date.
// NOTE: Only distinguishes weekday vs weekend; public holidays are NOT detected.
func determineDayType(date time.Time) string {
	if date.Weekday() == time.Saturday || date.Weekday() == time.Sunday {
		return "ngày nghỉ"
	}
	return "ngày thường"
}

// findSTKRow finds an STK row by CCCD for bank info lookup.
func findSTKRow(stkRows []excelparser.STKRow, cccd string) *excelparser.STKRow {
	for i := range stkRows {
		if stkRows[i].CCCD == cccd {
			return &stkRows[i]
		}
	}
	return nil
}
