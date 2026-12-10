package billing

import (
	"strings"
	"testing"
	"time"

	"api-server/internal/pkg/clock"
)

// The chuyển lô email is the payer's instruction sheet: it must render as a
// full branded document carrying the window/beneficiary/total summary with
// Vietnamese money grouping. Employees the workbook excluded (incomplete
// bank details) must NOT be listed in the email.
func TestRenderBulkTransferEmailBody(t *testing.T) {
	req := BulkTransferRequest{
		FromDate: time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation),
		ToDate:   time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation),
	}
	data := &BulkTransferData{
		Filename: "MBank_10Dec.xlsx",
		RowCount: 3,
		TotalVnd: 12345678,
		Skipped: []BulkTransferSkipped{
			{EmployeeID: 7, Name: "Trần <Văn> A", Reason: "thiếu số tài khoản"},
		},
	}

	html := renderBulkTransferEmailBody(data, req)
	for _, want := range []string{
		"<!DOCTYPE html>",
		"Kính gửi Quý Công ty,",
		"01/12/2026 – 07/12/2026",
		"12.345.678 VND",
		"Số người thụ hưởng",
		"Trân trọng",
	} {
		if !strings.Contains(html, want) {
			t.Errorf("html body missing %q", want)
		}
	}
	// Excluded employees never reach the email — neither raw nor escaped.
	if strings.Contains(html, "Trần") || strings.Contains(html, "thiếu số tài khoản") {
		t.Error("html body lists excluded employees")
	}

	text := renderBulkTransferEmailText(data, req)
	for _, want := range []string{"Kính gửi Quý Công ty,", "01/12/2026 – 07/12/2026", "12.345.678 VND"} {
		if !strings.Contains(text, want) {
			t.Errorf("text body missing %q", want)
		}
	}
	if strings.Contains(text, "Trần") {
		t.Error("text body lists excluded employees")
	}

	if got := formatVnd(12345678); got != "12.345.678" {
		t.Errorf("formatVnd(12345678) = %q, want 12.345.678", got)
	}
	if got := formatVnd(500); got != "500" {
		t.Errorf("formatVnd(500) = %q, want 500", got)
	}
}

// A window over the per-file cap attaches numbered part-files; the email
// never explains the split — the numbered filenames carry the order.
func TestRenderBulkTransferEmailSplitFiles(t *testing.T) {
	req := BulkTransferRequest{
		FromDate: time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation),
		ToDate:   time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation),
	}
	data := &BulkTransferData{
		Filename:      "MBank_10Dec.zip",
		RowCount:      6,
		Beneficiaries: 5,
		TotalVnd:      494608343,
		Files: []BulkTransferFile{
			{Filename: "MBank_10Dec_1.xlsx", RowCount: 4, TotalVnd: 300000000},
			{Filename: "MBank_10Dec_2.xlsx", RowCount: 2, TotalVnd: 194608343},
		},
	}

	for _, banned := range []string{"chia thành", "vượt quá hạn mức", "nhập lần lượt"} {
		if strings.Contains(renderBulkTransferEmailBody(data, req), banned) {
			t.Errorf("split html body explains the file split: contains %q", banned)
		}
		if strings.Contains(renderBulkTransferEmailText(data, req), banned) {
			t.Errorf("split text body explains the file split: contains %q", banned)
		}
	}

	html := renderBulkTransferEmailBody(data, req)
	for _, want := range []string{"Kính gửi Quý Công ty,", "01/12/2026 – 07/12/2026", "494.608.343 VND"} {
		if !strings.Contains(html, want) {
			t.Errorf("split html body missing %q", want)
		}
	}
}
