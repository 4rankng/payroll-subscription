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
	wednesday := time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC)   // ngày thường
	sunday := time.Date(2026, 12, 6, 0, 0, 0, 0, time.UTC)     // ngày nghỉ
	family := map[string]string{"TCN": "tăng ca", "NN": "ca ngày"}

	target, ok := resolveBCCEntryTarget(nil, rateToTarget, flatRates, "TCN", wednesday, true, false, family)
	if !ok || target.dayType != "ngày thường" || target.hourType != "tăng ca" {
		t.Fatalf("TCN weekday = %v/%v, want ngày thường/tăng ca", ok, target)
	}

	target, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "NN", sunday, true, false, family)
	if !ok || target.dayType != "ngày nghỉ" || target.hourType != "ca ngày" {
		t.Fatalf("NN rest day = %v/%v, want ngày nghỉ/ca ngày", ok, target)
	}

	// Without the family policy the generic vocabulary must still refuse
	// the compact codes.
	if _, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "TCN", wednesday, true, false, nil); ok {
		t.Fatalf("TCN resolved without the family policy — generic vocabulary leaked")
	}
	if _, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "NN", sunday, true, false, nil); ok {
		t.Fatalf("NN resolved without the family policy — generic vocabulary leaked")
	}

	// HC stays in the generic vocabulary and keeps working with a nil policy.
	target, ok = resolveBCCEntryTarget(nil, rateToTarget, flatRates, "HC", wednesday, true, false, nil)
	if !ok || target.dayType != "ngày thường" || target.hourType != "ca ngày" {
		t.Fatalf("HC weekday = %v/%v, want ngày thường/ca ngày", ok, target)
	}
}
