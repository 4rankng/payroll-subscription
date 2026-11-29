package billing

import (
	"bytes"
	"fmt"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestParseTransferResultExcel(t *testing.T) {
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	rows := [][]interface{}{
		{"Người nộp", "", "Ghi chú"},
		{"Họ tên", "CCCD", "Số tiền", "Mã tham chiếu"},
		{"Nguyễn Văn A", "012345678901", "1.234.567", "FT2611191234"},
		{"", "", "", ""},
		{"Trần Thị B", "098765432109", "2 000 000 đ", ""},
	}
	for i, row := range rows {
		if err := f.SetSheetRow(sheet, fmt.Sprintf("A%d", i+1), &row); err != nil {
			t.Fatalf("set row: %v", err)
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write: %v", err)
	}

	got, err := ParseTransferResultExcel(bytes.NewReader(buf.Bytes()))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("want 2 rows (blank separator skipped), got %d: %+v", len(got), got)
	}
	if got[0].CCCD != "012345678901" || got[0].Amount != 1234567 || got[0].Reference != "FT2611191234" || got[0].FullName != "Nguyễn Văn A" {
		t.Fatalf("row 0 mismatch: %+v", got[0])
	}
	if got[1].CCCD != "098765432109" || got[1].Amount != 2000000 || got[1].Reference != "" {
		t.Fatalf("row 1 mismatch: %+v", got[1])
	}
	if got[0].RowNumber != 3 || got[1].RowNumber != 5 {
		t.Fatalf("row numbers want [3 5], got [%d %d]", got[0].RowNumber, got[1].RowNumber)
	}
}

func TestParseTransferResultExcelNoCCCDColumn(t *testing.T) {
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	if err := f.SetSheetRow(sheet, "A1", &[]interface{}{"Name", "Amount"}); err != nil {
		t.Fatalf("set row: %v", err)
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := ParseTransferResultExcel(bytes.NewReader(buf.Bytes())); err == nil {
		t.Fatal("want error when CCCD column missing")
	}
}

func TestParseTransferResultEnglishHeaders(t *testing.T) {
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	if err := f.SetSheetRow(sheet, "A1", &[]interface{}{"Full Name", "CCCD", "Amount", "Reference"}); err != nil {
		t.Fatalf("set row: %v", err)
	}
	if err := f.SetSheetRow(sheet, "A2", &[]interface{}{"C", "012345678901", "1234567", "REF1"}); err != nil {
		t.Fatalf("set row: %v", err)
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write: %v", err)
	}
	got, err := ParseTransferResultExcel(bytes.NewReader(buf.Bytes()))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(got) != 1 || got[0].Amount != 1234567 || got[0].Reference != "REF1" {
		t.Fatalf("mismatch: %+v", got)
	}
}

// buildWorkbook writes rows (each []interface{} or []string) to a new xlsx
// buffer — the shared fixture shape for the bank-format parser tests.
func buildWorkbook(t *testing.T, rows [][]interface{}) []byte {
	t.Helper()
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	for i, row := range rows {
		if err := f.SetSheetRow(sheet, fmt.Sprintf("A%d", i+1), &row); err != nil {
			t.Fatalf("set row: %v", err)
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write: %v", err)
	}
	return buf.Bytes()
}

func TestParseTransferResultExcel_MBankStatement(t *testing.T) {
	// MBank "Kết quả giao dịch": banner rows above a header row whose
	// columns are located by text — STT/Số tài khoản/Tên người thụ hưởng/
	// Ngân hàng thụ hưởng/Số tiền/Chi tiết thanh toán/Trạng thái giao dịch/
	// Bút toán tài khoản phụ.
	rows := [][]interface{}{
		{"NGÂN HÀNG TMCP QUÂN ĐỘI", "", "", "", "", "", "", ""},
		{"THÔNG TIN CHI TIẾT GIAO DỊCH LÔ", "", "", "", "", "", "", ""},
		{"(Detailed Statement of Bulk Transfer)", "", "", "", "", "", "", ""},
		{"STT", "Số Tài khoản(A/C No.)", "Tên người thụ hưởng(Beneficiary)", "Ngân hàng thụ hưởng/Chi nhánh(Beneficiary Bank)", "Số tiền(Amount)", "Chi tiết thanh toán(Payment Detail)", "Trạng thái giao dịch(Status)", "Bút toán tài khoản phụ"},
		{float64(1), "0123456789", "NGUYEN VAN A", "MB", float64(1500000), "CL0001", "Thành công", "49911"},
		{"", "", "", "", "", "", "", ""},
		{float64(2), "0987654321", "TRAN THI B", "MB", float64(2000000), "CL0002", "Thành công", "49912"},
	}
	got, err := ParseTransferResultExcel(bytes.NewReader(buildWorkbook(t, rows)))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("want 2 rows (banner + blank skipped), got %d: %+v", len(got), got)
	}
	if got[0].AccountNumber != "0123456789" || got[0].Amount != 1500000 || got[0].Reference != "CL0001" {
		t.Fatalf("row 0 mismatch: %+v", got[0])
	}
	if got[0].CCCD != "" {
		t.Fatalf("bank statement rows carry no CCCD: %+v", got[0])
	}
	if got[1].AccountNumber != "0987654321" || got[1].Amount != 2000000 {
		t.Fatalf("row 1 mismatch: %+v", got[1])
	}
}

func TestParseTransferResultExcel_OnePayBulkPayment(t *testing.T) {
	// OnePay eMB_BulkPayment — the layout the Chuyển lô export itself
	// produces; its output must round-trip through the importer.
	rows := [][]interface{}{
		{"DANH SÁCH GIAO DỊCH(LIST OF TRANSACTIONS)", "", "", "", "", ""},
		{"STT(Ord. No.)(1)", "Số tài khoản(Account No.)(2)", "Tên người thụ hưởng(Beneficiary)(3)", "Ngân hàng thụ hưởng/Chi nhánh(Beneficiary Bank)(4)", "Số tiền(Amount)(5)", "Nội dung chuyển khoản(Payment Detail)(6)"},
		{float64(1), "0123456789", "NGUYEN VAN A", "MB", float64(1500000), "CHUYEN LUONG 15/11-21/11/2026"},
		{float64(2), "0987654321", "TRAN THI B", "MB", float64(2000000), "CHUYEN LUONG 15/11-21/11/2026"},
	}
	got, err := ParseTransferResultExcel(bytes.NewReader(buildWorkbook(t, rows)))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("want 2 rows, got %d: %+v", len(got), got)
	}
	if got[0].AccountNumber != "0123456789" || got[0].Amount != 1500000 {
		t.Fatalf("row 0 mismatch: %+v", got[0])
	}
	if got[1].Reference != "CHUYEN LUONG 15/11-21/11/2026" {
		t.Fatalf("row 1 reference mismatch: %+v", got[1])
	}
}

func TestParseTransferResultExcel_UnrecognisedFormat(t *testing.T) {
	rows := [][]interface{}{
		{"Random", "Columns"},
		{"No", "Bank layout"},
	}
	if _, err := ParseTransferResultExcel(bytes.NewReader(buildWorkbook(t, rows))); err == nil {
		t.Fatal("unrecognised workbook must be rejected")
	}
}
