package services

import "testing"

func TestShiftInConfig(t *testing.T) {
	fr := map[string]int{
		"phổ thông.ngày thường.Com": 31000,
		"phổ thông.ngày thường.HC":  55000,
		"phổ thông.ngày lễ.HC":      0, // zero rate but still a configured shift
	}
	cases := []struct {
		shift string
		want  bool
	}{
		{"Com", true},
		{"com", true}, // case-insensitive
		{"HC", true},  // exists even where rate is 0
		{"hc", true},
		{"OT150", false},
	}
	for _, c := range cases {
		if got := shiftInConfig(fr, c.shift); got != c.want {
			t.Errorf("shiftInConfig(%q) = %v, want %v", c.shift, got, c.want)
		}
	}
	if shiftInConfig(nil, "HC") {
		t.Error("shiftInConfig(nil,...) should be false")
	}
}

func TestBuildShiftRatesForShift(t *testing.T) {
	fr := map[string]int{
		"phổ thông.ngày thường.Com": 31000,
		"phổ thông.ngày nghỉ.Com":   31000,
		"phổ thông.ngày thường.HC":  55000,
		"phổ thông.ngày lễ.HC":      0, // skipped (rate 0)
	}
	rates := buildShiftRatesForShift(fr, "com")
	if len(rates) != 2 {
		t.Fatalf("expected 2 Com rate keys, got %d: %v", len(rates), rates)
	}
	want := map[wbccRateKey]int{
		{position: canonicalBCCRateKeySegment("phổ thông"), dayType: canonicalBCCRateKeySegment("ngày thường")}: 31000,
		{position: canonicalBCCRateKeySegment("phổ thông"), dayType: canonicalBCCRateKeySegment("ngày nghỉ")}:   31000,
	}
	for k, v := range want {
		if got, ok := rates[k]; !ok || got != v {
			t.Errorf("rates[%v] = (%d, %v), want %d", k, got, ok, v)
		}
	}
}

func TestCanonicalBCCRateKeySegment(t *testing.T) {
	tests := map[string]string{
		"phổ thông":   "pho thong",
		"ngày thường": "ngay thuong",
		"ngày nghỉ":   "ngay nghi",
	}

	for input, want := range tests {
		if got := canonicalBCCRateKeySegment(input); got != want {
			t.Errorf("canonicalBCCRateKeySegment(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestWeeklyBCCWeekendFallbackKey(t *testing.T) {
	want := wbccRateKey{
		position: "pho thong",
		dayType:  "ngay nghi",
	}
	if got := weeklyBCCWeekendFallbackKey("phổ thông"); got != want {
		t.Errorf("weeklyBCCWeekendFallbackKey() = %#v, want %#v", got, want)
	}
}

// EPE-shaped config: the project prices shifts under the standard Vietnamese
// leaves (ca ngày / tăng ca) while its files carry bare HC/TCN/NN/TCNN
// labels. The alias fallback must price those labels from the existing
// leaves at the same effective rates the legacy path used when EPE's files
// still shipped their own rate row — no new bảng lương leaves required.
func TestWeeklyBCCAliasShiftRates(t *testing.T) {
	fr := map[string]int{
		"phổ thông.ngày lễ.ca ngày":     99000,
		"phổ thông.ngày nghỉ.ca ngày":   66000,
		"phổ thông.ngày nghỉ.tăng ca":   0,
		"phổ thông.ngày thường.ca ngày": 33000,
		"phổ thông.ngày thường.tăng ca": 49500,
	}
	pos := canonicalBCCRateKeySegment("phổ thông")
	ngayThuong := canonicalBCCRateKeySegment("ngày thường")
	key := wbccRateKey{position: pos, dayType: ngayThuong}

	if got := weeklyBCCAliasShiftRates(fr, "HC"); got[key] != 33000 {
		t.Errorf("HC alias = %v, want 33000 on %v", got, key)
	}
	if got := weeklyBCCAliasShiftRates(fr, "TCN"); got[key] != 49500 {
		t.Errorf("TCN alias = %v, want 49500 on %v", got, key)
	}
	if got := weeklyBCCAliasShiftRates(fr, "NN"); got[wbccRateKey{position: pos, dayType: canonicalBCCRateKeySegment("ngày nghỉ")}] != 66000 {
		t.Errorf("NN alias = %v, want 66000 keyed by ngày nghỉ (the row's stored day type)", got)
	}
	if got := weeklyBCCAliasShiftRates(fr, "TCNN"); len(got) != 0 {
		t.Errorf("TCNN alias = %v, want empty (source tăng ca under ngày nghỉ is 0 = not configured)", got)
	}
	if got := weeklyBCCAliasShiftRates(fr, "OT150"); got != nil {
		t.Errorf("unknown label must not alias, got %v", got)
	}

	// A label the config already names by leaf keeps its own rate through the
	// direct leaf path; the alias table never overrides it.
	if !shiftInConfig(fr, "ca ngày") {
		t.Error("shiftInConfig should find ca ngày leaf")
	}
	direct := buildShiftRatesForShift(fr, "ca ngày")
	if direct[key] != 33000 {
		t.Errorf("direct leaf path for ca ngày = %v, want 33000 on %v", direct, key)
	}
}

func TestWeeklyBCCShiftPriceable(t *testing.T) {
	epeConfig := map[string]int{
		"phổ thông.ngày thường.ca ngày": 33000,
		"phổ thông.ngày thường.tăng ca": 49500,
		"phổ thông.ngày nghỉ.ca ngày":   66000,
	}
	for _, shift := range []string{"HC", "TCN", "NN"} {
		if !weeklyBCCShiftPriceable(epeConfig, shift) {
			t.Errorf("weeklyBCCShiftPriceable(%q) = false, want true via standard-leaf alias", shift)
		}
	}
	if weeklyBCCShiftPriceable(epeConfig, "TCNN") {
		t.Error("TCNN with zero source rate must stay unpriceable")
	}
	if weeklyBCCShiftPriceable(epeConfig, "OT300") {
		t.Error("unknown shift must stay unpriceable")
	}
	if weeklyBCCShiftPriceable(nil, "HC") {
		t.Error("empty config must stay unpriceable")
	}
}

// Bare EPE-style labels must store the standard leaf + day type so the row's
// paytype path resolves in the project's bảng lương (zero-rate check, payroll
// pricing, and replacement by employee+date+hour type). Labels the config
// names directly keep storing verbatim.
func TestWeeklyBCCStoreHourType(t *testing.T) {
	epeConfig := map[string]int{
		"phổ thông.ngày lễ.ca ngày":     99000,
		"phổ thông.ngày nghỉ.ca ngày":   66000,
		"phổ thông.ngày nghỉ.tăng ca":   0,
		"phổ thông.ngày thường.ca ngày": 33000,
		"phổ thông.ngày thường.tăng ca": 49500,
	}
	cases := []struct {
		shift              string
		wantHour, wantDay  string
		wantOK             bool
	}{
		{"HC", "ca ngày", "ngày thường", true},
		{"TCN", "tăng ca", "ngày thường", true},
		{"NN", "ca ngày", "ngày nghỉ", true},
		{"TCNN", "tăng ca", "ngày nghỉ", true},
		{"ca ngày", "", "", false}, // real leaf — stores verbatim
		{"OT150", "", "", false},   // unknown label — no translation to hide behind
	}
	for _, c := range cases {
		hour, day, ok := weeklyBCCStoreHourType(epeConfig, c.shift)
		if ok != c.wantOK || hour != c.wantHour || day != c.wantDay {
			t.Errorf("weeklyBCCStoreHourType(%q) = (%q, %q, %v), want (%q, %q, %v)",
				c.shift, hour, day, ok, c.wantHour, c.wantDay, c.wantOK)
		}
	}

	// A config that names the label leaf directly (EVA-style) keeps it.
	evaConfig := map[string]int{"phổ thông.ngày thường.CB N": 36000}
	if hour, day, ok := weeklyBCCStoreHourType(evaConfig, "CB N"); ok {
		t.Errorf("labeled leaf must store verbatim, got (%q, %q, %v)", hour, day, ok)
	}
}
