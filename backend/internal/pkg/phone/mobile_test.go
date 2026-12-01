package phone

import "testing"

func TestNormalizeVietnameseMobile(t *testing.T) {
	tests := []struct {
		name  string
		input string
		want  string
	}{
		{name: "domestic", input: "0901234567", want: "0901234567"},
		// 087 was rejected by the old prefix whitelist while employees carried
		// it; normalization must accept every prefix and never reject.
		{name: "viettel 087 prefix", input: "0879371915", want: "0879371915"},
		{name: "country code", input: "+84 901 234 567", want: "0901234567"},
		{name: "country code without plus", input: "84901234567", want: "0901234567"},
		{name: "formatted", input: "090-123-4567", want: "0901234567"},
		{name: "landline passes through", input: "02812345678", want: "02812345678"},
		{name: "letters pass through", input: "09012abc67", want: "09012abc67"},
		{name: "empty", input: "", want: ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := NormalizeVietnameseMobile(tt.input); got != tt.want {
				t.Fatalf("NormalizeVietnameseMobile(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}

func TestIsCCCDCard(t *testing.T) {
	tests := []struct {
		name  string
		input string
		want  bool
	}{
		{name: "12-digit CCCD", input: "001179010398", want: true},
		{name: "12-digit with spaces", input: " 031204007929 ", want: true},
		{name: "10-digit domestic mobile", input: "0357210887", want: false},
		{name: "11-digit country-code mobile", input: "84357210887", want: false},
		{name: "9-digit legacy CMND is ambiguous", input: "012345678", want: false},
		{name: "letters", input: "frankng", want: false},
		{name: "empty", input: "", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := IsCCCDCard(tt.input); got != tt.want {
				t.Fatalf("IsCCCDCard(%q) = %v, want %v", tt.input, got, tt.want)
			}
		})
	}
}

func TestIsCCCDFormat(t *testing.T) {
	tests := []struct {
		name  string
		input string
		want  bool
	}{
		{name: "12-digit CCCD", input: "038202010075", want: true},
		{name: "9-digit legacy CMND", input: "012345678", want: true},
		{name: "10-digit mobile is not CCCD", input: "0357210887", want: false},
		{name: "11 digits is not CCCD", input: "84357210887", want: false},
		{name: "letters are not CCCD", input: "frankng", want: false},
		{name: "empty", input: "", want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := IsCCCDFormat(tt.input); got != tt.want {
				t.Fatalf("IsCCCDFormat(%q) = %v, want %v", tt.input, got, tt.want)
			}
		})
	}
}
