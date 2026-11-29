package domain

import (
	"context"
	"strings"
	"testing"
)

// Regression for the garbled admin-reset audit entry
// "đã đổi mật khẩu%!(EXTRA string=qahadmintest, string=admin_reset)": the
// template must render both parameters and the message must carry no fmt
// artifacts.
func TestNewPasswordChangedEventMessageRendersFully(t *testing.T) {
	event := NewPasswordChangedEvent(context.Background(), 2025, "qahadmintest", "admin_reset", 1, "Frank Nguyen")

	msg := event.GetAuditMessage()
	want := "Frank Nguyen đã đổi mật khẩu cho người dùng qahadmintest"
	if msg != want {
		t.Fatalf("audit message = %q, want %q", msg, want)
	}
	if strings.Contains(msg, "%!(") {
		t.Fatalf("audit message carries fmt artifacts: %q", msg)
	}
	if event.Method != "admin_reset" {
		t.Errorf("Method = %q, want admin_reset (metadata only, not in the message)", event.Method)
	}
}
