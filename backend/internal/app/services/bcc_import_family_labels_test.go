package services

import (
	"testing"
	"time"
)

// The weekly-grid family's rateless label policy prices compact codes
// (TCN/NN/TCNN) through the same payrate buckets the partner's rateful
// sheets reach via VND matching. The generic rateless vocabulary must stay
// untouched: TCN means "tăng ca đêm" in a different template and stays
// unmapped there, surfacing a loud missing-rate error instead of silently
// re-pricing night overtime.
func TestResolveBCCEntryTarget_FamilyLabels(t *testing.T) {
	flatRates := map[string]int{
		"phổ thông.ngày thường.ca ngày": 33000,
		"phổ thông.ngày thường.tăng ca": 49500,
		"phổ thông.ngày nghỉ.ca ngày":   66000,
	}
	rateToTarget := buildRateToTarget(flatRates, "")
	wednesday := time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC) // ngày thường
	sunday := time.Date(2026, 12, 6, 0, 0, 0, 0, time.UTC)    // ngày nghỉ
	family := map[string]string{"TCN": "tăng ca", "NN": "ca ngày"}

	target, ok := resolveBCCEntryTarget(nil, rateToTarget, flatRates, "TCN", "", wednesday, true, false, family)
	if !ok || target.dayType != "ngày thường" || target.hourType != "tăng ca" {
		t.Fatalf("TCN weekday = %v/%v, want ngày thường/tăng ca", ok, target)
	}

	target, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "NN", "", sunday, true, false, family)
	if !ok || target.dayType != "ngày nghỉ" || target.hourType != "ca ngày" {
		t.Fatalf("NN rest day = %v/%v, want ngày nghỉ/ca ngày", ok, target)
	}

	// Without the family policy the generic vocabulary must still refuse
	// the compact codes.
	if _, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "TCN", "", wednesday, true, false, nil); ok {
		t.Fatalf("TCN resolved without the family policy — generic vocabulary leaked")
	}
	if _, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "NN", "", sunday, true, false, nil); ok {
		t.Fatalf("NN resolved without the family policy — generic vocabulary leaked")
	}

	// HC stays in the generic vocabulary and keeps working with a nil policy.
	target, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "HC", "", wednesday, true, false, nil)
	if !ok || target.dayType != "ngày thường" || target.hourType != "ca ngày" {
		t.Fatalf("HC weekday = %v/%v, want ngày thường/ca ngày", ok, target)
	}
}

// TestResolveBCCEntryTarget_DateRowNTLabels locks the Supra Masan failure:
// the date-row family ships rateless sheets whose regular columns are NT and
// overtime columns are OT. The generic vocabulary has no NT, so before the
// date-row family policy every NT cell failed the missing-rate error while
// OT priced fine (70 errors / 26 created on the 12.2026 file). labelKeyed is
// true for this family: a config leaf named NT still wins over the policy.
func TestResolveBCCEntryTarget_DateRowNTLabels(t *testing.T) {
	supraRates := map[string]int{
		"phổ thông.ngày thường.ca ngày": 38750,
		"phổ thông.ngày thường.tăng ca": 43000,
		"phổ thông.ngày nghỉ.ca ngày":   53250,
		"phổ thông.ngày nghỉ.tăng ca":   53260,
		"phổ thông.ngày lễ.ca ngày":     78250,
		"phổ thông.ngày lễ.tăng ca":     78250,
	}
	rateToTarget := buildRateToTarget(supraRates, "")
	wednesday := time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC) // ngày thường
	family := map[string]string{"NT": "ca ngày", "OT": "tăng ca"}

	target, ok := resolveBCCEntryTarget(nil, rateToTarget, supraRates, "NT", "", wednesday, true, true, family)
	if !ok || target.dayType != "ngày thường" || target.hourType != "ca ngày" {
		t.Fatalf("NT weekday = %v/%v, want ngày thường/ca ngày", ok, target)
	}
	target, ok = resolveBCCEntryTarget(nil, rateToTarget, supraRates, "OT", "", wednesday, true, true, family)
	if !ok || target.dayType != "ngày thường" || target.hourType != "tăng ca" {
		t.Fatalf("OT weekday = %v/%v, want ngày thường/tăng ca", ok, target)
	}

	// A Supra Saturday ships as NT|OT — the file's own way of saying Saturday
	// is a worked, normal-rate day (12.2026: only Sundays are CN|OT CN). The
	// label's day type must outrank the calendar, which calls it ngày nghỉ.
	saturday := time.Date(2026, 12, 5, 0, 0, 0, 0, time.UTC)
	target, ok = resolveBCCEntryTarget(nil, rateToTarget, supraRates, "NT", "ngày thường", saturday, true, true, family)
	if !ok || target.dayType != "ngày thường" || target.hourType != "ca ngày" {
		t.Fatalf("NT saturday = %v/%v, want ngày thường/ca ngày", ok, target)
	}
	target, ok = resolveBCCEntryTarget(nil, rateToTarget, supraRates, "OT", "ngày thường", saturday, true, true, family)
	if !ok || target.dayType != "ngày thường" || target.hourType != "tăng ca" {
		t.Fatalf("OT saturday = %v/%v, want ngày thường/tăng ca", ok, target)
	}
	// Without the file's label day type the calendar fallback is unchanged:
	// callers that pass "" get the old Saturday-rest behavior.
	target, ok = resolveBCCEntryTarget(nil, rateToTarget, supraRates, "NT", "", saturday, true, true, family)
	if !ok || target.dayType != "ngày nghỉ" || target.hourType != "ca ngày" {
		t.Fatalf("NT saturday calendar fallback = %v/%v, want ngày nghỉ/ca ngày", ok, target)
	}

	// The pre-fix behavior: without the family policy NT must still be
	// refused so unknown labels keep surfacing the loud missing-rate error.
	if _, ok = resolveBCCEntryTarget(nil, rateToTarget, supraRates, "NT", "", wednesday, true, true, nil); ok {
		t.Fatalf("NT resolved without the family policy — generic vocabulary leaked")
	}

	// A config leaf named NT outranks the family policy: the config's own
	// day type prices the entry even when it differs from the calendar.
	leafRates := map[string]int{
		"phổ thông.ngày nghỉ.NT":   100000,
		"phổ thông.ngày thường.NT": 66666,
	}
	leafToTarget := buildRateToTarget(leafRates, "")
	target, ok = resolveBCCEntryTarget(nil, leafToTarget, leafRates, "NT", "", wednesday, true, true, family)
	if !ok || target.dayType != "ngày thường" || target.hourType != "NT" {
		t.Fatalf("NT leaf = %v/%v, want config leaf ngày thường/NT", ok, target)
	}
}
