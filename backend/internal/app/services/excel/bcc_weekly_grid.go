package excel

import (
	"fmt"
	"unicode"

	"github.com/xuri/excelize/v2"
)

// weeklyGridBCCStrategy parses the EVA/EPE weekly grid family: a calendar
// week (≤ 14 day anchors) laid out as 2-4 sub-column blocks per day, a
// weekday row, per-column shift labels, an optional VND rate row, and a
// "Tổng hợp" summary block closing the day region. Partners ship it as
// "BCC" or "BCC " (trailing space) with an STK bank sheet.
//
// It is a legacy-family layout: pricing flows through the legacy pipeline —
// VND rate-is-king when the sheet carries a rate row, the rateless fallback
// otherwise — so the strategy reports FormatLegacy and the import dispatch
// is unchanged. The four known header geometries (classic weekly, raised
// EVA kỳ-1 block, shifted EPE kỳ-4 block, rateless EPE kỳ-1 block) are all
// resolved by resolveBCCHeaderGeometry; this strategy adds only the family
// fingerprint and the family label policy.
type weeklyGridBCCStrategy struct{}

// weeklyGridRatelessLabels is the family's rateless label policy: file label
// → payrate hour type. It mirrors how the partner's rateful sheets reach the
// same buckets through VND matching (HC 33.000 → ca ngày, TCN 49.500 → tăng
// ca, NN 66.000 → ca ngày on a rest day). TCNN books tăng ca: when the
// project config lacks a rest-day overtime leaf the import fails loudly
// instead of silently paying overtime as regular hours.
//
// The map is deliberately NOT merged into the generic rateless vocabulary
// (shiftLabelHourType): there TCN means "tăng ca đêm" in a different
// template, and mapping it globally would silently re-price that template.
var weeklyGridRatelessLabels = map[string]string{
	"HC":   "ca ngày",
	"TCN":  "tăng ca",
	"TCNN": "tăng ca",
	"NN":   "ca ngày",
}

// weeklyGridMaxDayAnchors bounds the family: a weekly period never spans
// more than two calendar weeks of day anchors, while a classic monthly grid
// carries 28-31. This is the trait that keeps monthly workbooks in the
// legacy strategy.
const weeklyGridMaxDayAnchors = 14

func (weeklyGridBCCStrategy) Name() string  { return "weekly-grid" }
func (weeklyGridBCCStrategy) Format() BCCFormat { return FormatLegacy }

// Match claims "BCC"-named sheets whose content is the weekly grid shape:
// resolvable header geometry, at most weeklyGridMaxDayAnchors distinct day
// anchors, and a bounded day region — the "Tổng hợp" marker must terminate
// the day scan, which every family file carries right of the last day block.
// A rateless sheet carrying the date-row fingerprint belongs to the date-row
// family instead (partner T09/BUMHAN): its full-date header row and
// per-column shift codes satisfy every weekly-grid trait, but only the
// date-row parser sets the exact FullDate entries those files need. A rate
// row rules the date-row family out (its pricing is label-keyed), so rateful
// weekly sheets stay here regardless of the fingerprint.
func (weeklyGridBCCStrategy) Match(f *excelize.File) ([]string, bool) {
	var sheets []string
	for _, sheet := range f.GetSheetList() {
		if !isBCCSheetName(sheet) {
			continue
		}
		geom, dayCols, err := resolveBCCHeaderGeometry(f, sheet)
		if err != nil {
			continue
		}
		if !isWeeklyGridGeometry(geom, dayCols) {
			continue
		}
		if isDateRowBCCSheet(f, sheet) && geom.rateRow == 0 {
			continue
		}
		sheets = append(sheets, sheet)
	}
	return sheets, len(sheets) > 0
}

func (weeklyGridBCCStrategy) Parse(f *excelize.File, sheets []string) (*BCCImportData, error) {
	var merged *BCCImportData
	for _, sheet := range sheets {
		parsed, err := parseBCCSheet(f, sheet)
		if err != nil {
			return nil, err
		}
		if merged == nil {
			merged = parsed
			continue
		}
		merged.Employees = append(merged.Employees, parsed.Employees...)
		for label, rate := range parsed.ShiftRates {
			if _, exists := merged.ShiftRates[label]; !exists {
				merged.ShiftRates[label] = rate
			}
		}
	}
	if merged == nil {
		return nil, fmt.Errorf("weekly-grid: no sheets to parse")
	}
	// Rateless family sheets price by the family label vocabulary; rateful
	// sheets price by VND matching and leave the policy unset.
	if len(merged.ShiftRates) == 0 {
		merged.LabelHourTypes = weeklyGridRatelessLabels
	}
	return merged, nil
}

// Accept applies the legacy shape test: at least one alphabetic shift label
// among the rates or entries. Pure-digit "labels" come from any numeric
// sheet, never from a legacy-family template.
func (weeklyGridBCCStrategy) Accept(data *BCCImportData) bool {
	return hasAlphabeticShiftLabel(data)
}

// isWeeklyGridGeometry reports whether resolved geometry matches the weekly
// grid family: a weekly count of distinct day anchors and a bounded day
// region (the "Tổng hợp" stop marker was found). The anchor count is what
// keeps classic monthly grids (28-31 anchors) in the legacy strategy.
func isWeeklyGridGeometry(geom bccHeaderGeometry, dayCols map[int]int) bool {
	if geom.stopCol >= 200 {
		return false // day scan never hit the "Tổng hợp" marker
	}
	distinct := make(map[int]struct{}, len(dayCols))
	for _, day := range dayCols {
		distinct[day] = struct{}{}
	}
	return len(distinct) > 0 && len(distinct) <= weeklyGridMaxDayAnchors
}

// hasAlphabeticShiftLabel reports whether any rate or entry label contains a
// letter. Shared by the legacy and weekly-grid strategies: the label-row
// fallback can manufacture labels from employee hour cells — pure-digit
// "labels" that no legacy-family template produces.
func hasAlphabeticShiftLabel(data *BCCImportData) bool {
	if data == nil {
		return false
	}
	labels := make(map[string]bool)
	for label := range data.ShiftRates {
		labels[label] = true
	}
	for _, emp := range data.Employees {
		for _, entry := range emp.Entries {
			labels[entry.ShiftLabel] = true
		}
	}
	for label := range labels {
		for _, r := range label {
			if unicode.IsLetter(r) {
				return true
			}
		}
	}
	return false
}
