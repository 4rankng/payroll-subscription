package billing

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"api-server/internal/domain"
	"api-server/internal/pkg/clock"

	"github.com/xuri/excelize/v2"
)

// chdirBackendRoot moves the test process to the backend root so the MBank
// template (templates/MBank-bulk-transfer-template.xlsx) resolves the way it
// does when the server runs. Restored via t.Cleanup.
func chdirBackendRoot(t *testing.T) {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate test file")
	}
	// file = <backend>/internal/app/services/billing/<this file>
	backendRoot := filepath.Dir(file)
	for range 4 {
		backendRoot = filepath.Dir(backendRoot)
	}
	if err := os.Chdir(backendRoot); err != nil {
		t.Fatalf("chdir to backend root: %v", err)
	}
	t.Cleanup(func() { _ = os.Chdir(backendRoot) })
}

// txnCodeStub records minted batches and serves code lookups.
type txnCodeStub struct {
	batches [][]*domain.TransactionCode
	err     error
	byCode  map[string]*domain.TransactionCode
}

func (s *txnCodeStub) CreateBatch(ctx context.Context, codes []*domain.TransactionCode) error {
	if s.err != nil {
		return s.err
	}
	s.batches = append(s.batches, codes)
	return nil
}

func (s *txnCodeStub) GetByCodes(ctx context.Context, codes []string) ([]*domain.TransactionCode, error) {
	var out []*domain.TransactionCode
	for _, c := range codes {
		if tc, ok := s.byCode[c]; ok {
			out = append(out, tc)
		}
	}
	return out, nil
}

// timesheetStub serves the window list and per-employee reads, and mirrors
// the repository's paid-status flip so idempotency is exercised end to end.
type timesheetStub struct {
	domain.TimesheetRepository
	listRows   []*domain.Timesheet
	byEmployee map[uint][]*domain.Timesheet
	updates    [][]domain.PaymentStatusUpdate
}

func (s *timesheetStub) List(ctx context.Context, filters domain.TimesheetFilters) ([]*domain.Timesheet, error) {
	var out []*domain.Timesheet
	for _, ts := range s.listRows {
		if !matchesFilter(filters.TimesheetStatus, ts.Status) || !matchesFilter(filters.PaymentStatus, ts.PaymentStatus) {
			continue
		}
		out = append(out, ts)
	}
	return out, nil
}

// matchesFilter mirrors the repository's list semantics: an empty filter
// allows everything, otherwise the value must be among the allowed set.
func matchesFilter[T ~string](allowed []T, value T) bool {
	if len(allowed) == 0 {
		return true
	}
	for _, a := range allowed {
		if a == value {
			return true
		}
	}
	return false
}

func (s *timesheetStub) GetByEmployee(ctx context.Context, employeeID uint, fromDate, toDate time.Time) ([]*domain.Timesheet, error) {
	return s.byEmployee[employeeID], nil
}

func (s *timesheetStub) BulkUpdatePaymentStatus(ctx context.Context, updates []domain.PaymentStatusUpdate) error {
	s.updates = append(s.updates, updates)
	for _, u := range updates {
		for _, rows := range s.byEmployee {
			for _, ts := range rows {
				if ts.ID == u.TimesheetID {
					ts.PaymentStatus = u.PaymentStatus
				}
			}
		}
	}
	return nil
}

// employeeStub serves the GetByIDs read of the export.
type employeeStub struct {
	domain.EmployeeRepository
	byIDs map[uint]*domain.Employee
}

func (s *employeeStub) GetByIDs(ctx context.Context, ids []int64) ([]*domain.Employee, error) {
	var out []*domain.Employee
	for _, id := range ids {
		if e, ok := s.byIDs[uint(id)]; ok {
			out = append(out, e)
		}
	}
	return out, nil
}

func bulkEmployee(id uint, name, account string) *domain.Employee {
	return &domain.Employee{
		ID:                id,
		Fullname:          name,
		BankAccountNumber: account,
		BankAccountName:   name,
		Bank:              &domain.Bank{BranchName: "MBank - Chi nhánh TP.HCM"},
	}
}

func bulkTs(id, employeeID uint, amount int64, status domain.TimesheetStatus, payment domain.PaymentStatus) *domain.Timesheet {
	return &domain.Timesheet{
		ID:            id,
		EmployeeID:    employeeID,
		Amount:        amount,
		Status:        status,
		PaymentStatus: payment,
	}
}

// TestExportMintsAndPersistsVFICCodes pins the trace-back contract of the
// workbook export: one code per beneficiary row, persisted BEFORE the
// workbook is built, with the row's Nội dung chuyển khoản carrying the bare
// code and the stored payload naming the employee's approved-unpaid
// timesheets in the window, ids ascending.
func TestExportMintsAndPersistsVFICCodes(t *testing.T) {
	chdirBackendRoot(t)
	from := time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation)
	to := time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation)

	ts := &timesheetStub{listRows: []*domain.Timesheet{
		bulkTs(12, 7, 500000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		bulkTs(3, 7, 200000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		bulkTs(30, 8, 900000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		// Outside the contract: already paid and rejected rows are never
		// selected by the pending-payment filters.
		bulkTs(99, 7, 100000, domain.TimesheetStatusApproved, domain.PaymentStatusPaid),
		bulkTs(98, 7, 100000, domain.TimesheetStatusRejected, domain.PaymentStatusPending),
	}}
	emp := &employeeStub{byIDs: map[uint]*domain.Employee{
		7: bulkEmployee(7, "Nguyễn Văn A", "0700111222"),
		8: bulkEmployee(8, "Trần Văn B", "0700333444"),
	}}
	codes := &txnCodeStub{}
	svc := NewBulkTransferService(ts, emp, codes, nil, nil, nil)

	data, err := svc.Export(context.Background(), BulkTransferRequest{FromDate: from, ToDate: to})
	if err != nil {
		t.Fatalf("export: %v", err)
	}
	if len(data.Files) != 1 || strings.HasSuffix(data.Filename, ".zip") {
		t.Fatalf("single-window export = %d files named %q, want one xlsx", len(data.Files), data.Filename)
	}
	if data.Beneficiaries != 2 {
		t.Errorf("beneficiaries = %d, want 2", data.Beneficiaries)
	}
	if len(codes.batches) != 1 || len(codes.batches[0]) != 2 {
		t.Fatalf("CreateBatch calls=%d, first batch len=%d, want 1 batch of 2 codes", len(codes.batches), len(codes.batches[0]))
	}

	codeFormat := regexp.MustCompile(`^VFIC[0-9a-f]{8}$`)
	seen := make(map[uint]*domain.BulkTransferPayData, 2)
	for _, tc := range codes.batches[0] {
		if !codeFormat.MatchString(tc.Code) {
			t.Errorf("code %q does not match ^VFIC[0-9a-f]{8}$", tc.Code)
		}
		var payload domain.TransactionCodeData
		if err := json.Unmarshal(tc.Data, &payload); err != nil {
			t.Fatalf("stored payload does not decode: %v", err)
		}
		if payload.BulkTransfer == nil {
			t.Fatal("stored payload carries no bulk_transfer data")
		}
		seen[payload.BulkTransfer.EmployeeID] = payload.BulkTransfer
	}

	pay7 := seen[7]
	if pay7 == nil {
		t.Fatal("no code stored for employee 7")
	}
	if len(pay7.TimesheetIDs) != 2 || pay7.TimesheetIDs[0] != 3 || pay7.TimesheetIDs[1] != 12 {
		t.Errorf("employee 7 timesheet ids = %v, want [3 12] ascending", pay7.TimesheetIDs)
	}
	if pay7.Amount != 700000 {
		t.Errorf("employee 7 amount = %d, want 700000", pay7.Amount)
	}
	if !pay7.FromDate.Equal(from) || !pay7.ToDate.Equal(to) {
		t.Errorf("employee 7 window = %v..%v, want %v..%v", pay7.FromDate, pay7.ToDate, from, to)
	}
	pay8 := seen[8]
	if pay8 == nil || len(pay8.TimesheetIDs) != 1 || pay8.TimesheetIDs[0] != 30 || pay8.Amount != 900000 {
		t.Errorf("employee 8 payload = %+v, want timesheets [30] amount 900000", pay8)
	}

	// The workbook round-trips: beneficiary rows carry the bare codes.
	f, err := excelize.OpenReader(bytes.NewReader(data.Files[0].Workbook))
	if err != nil {
		t.Fatalf("workbook does not parse: %v", err)
	}
	defer func() { _ = f.Close() }()
	sheet := "eMB_BulkPayment"
	rowsSeen := 0
	for row := 3; ; row++ {
		detail, _ := f.GetCellValue(sheet, "F"+strconv.Itoa(row))
		if detail == "" {
			break
		}
		rowsSeen++
		if !codeFormat.MatchString(detail) {
			t.Errorf("nội dung chuyển khoản cell F%d = %q, want a bare VFIC code", row, detail)
		}
	}
	if rowsSeen != 2 {
		t.Errorf("workbook carries %d beneficiary rows, want 2", rowsSeen)
	}
}

// TestExportSplitsWindowAbovePerFileCap pins the 400-million-VND rule: rows
// pack into part-files of at most the cap, an employee whose window total
// exceeds the cap pays in several tranches (one code per tranche), and a
// split export numbers its parts and downloads as a ZIP.
func TestExportSplitsWindowAbovePerFileCap(t *testing.T) {
	chdirBackendRoot(t)
	from := time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation)
	to := time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation)
	m := int64(1_000_000)

	ts := &timesheetStub{listRows: []*domain.Timesheet{
		// Employee 7 sorts first by name: 150M × 3 = 450M over the cap →
		// two tranches [ts1+ts2 = 300M] and [ts3 = 150M].
		bulkTs(1, 7, 150*m, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		bulkTs(2, 7, 150*m, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		bulkTs(3, 7, 150*m, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		// Employee 8: one 390M row.
		bulkTs(4, 8, 390*m, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		// Employee 9: 50M + 320M fits one row of 370M.
		bulkTs(5, 9, 50*m, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		bulkTs(6, 9, 320*m, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
	}}
	emp := &employeeStub{byIDs: map[uint]*domain.Employee{
		7: bulkEmployee(7, "Nguyễn A", "0700111222"),
		8: bulkEmployee(8, "Trần B", "0700333444"),
		9: bulkEmployee(9, "Văn C", "0700555666"),
	}}
	codes := &txnCodeStub{}
	svc := NewBulkTransferService(ts, emp, codes, nil, nil, nil)

	data, err := svc.Export(context.Background(), BulkTransferRequest{FromDate: from, ToDate: to})
	if err != nil {
		t.Fatalf("export: %v", err)
	}

	// Rows in name order: A(300M) A(150M) B(390M) C(370M). First-fit packing:
	// A300+A150=450>400 → each big row lands in its own file.
	if len(data.Files) != 4 {
		t.Fatalf("split export produced %d files, want 4", len(data.Files))
	}
	wantTotals := []int64{300 * m, 150 * m, 390 * m, 370 * m}
	for i, f := range data.Files {
		if f.TotalVnd != wantTotals[i] {
			t.Errorf("file %d total = %d, want %d", i+1, f.TotalVnd, wantTotals[i])
		}
		if f.TotalVnd > bulkTransferMaxFileVnd {
			t.Errorf("file %d total %d exceeds the %d cap", i+1, f.TotalVnd, bulkTransferMaxFileVnd)
		}
		if f.Filename == "" || !strings.HasSuffix(f.Filename, ".xlsx") {
			t.Errorf("file %d named %q, want a numbered part .xlsx", i+1, f.Filename)
		}
	}
	if !strings.HasSuffix(data.Filename, ".zip") {
		t.Errorf("split export download name = %q, want .zip", data.Filename)
	}
	if data.Beneficiaries != 3 || data.RowCount != 4 {
		t.Errorf("beneficiaries/rows = %d/%d, want 3/4", data.Beneficiaries, data.RowCount)
	}
	if data.TotalVnd != 1210*m {
		t.Errorf("total = %d, want %d", data.TotalVnd, 1210*m)
	}

	// The employee over the cap carries one code per tranche: [ts1, ts2] and
	// [ts3], amounts 300M and 150M.
	perEmp := make(map[uint][]domain.BulkTransferPayData)
	if len(codes.batches) != 1 || len(codes.batches[0]) != 4 {
		t.Fatalf("CreateBatch calls=%d len=%d, want one batch of 4 codes", len(codes.batches), len(codes.batches[0]))
	}
	for _, tc := range codes.batches[0] {
		var payload domain.TransactionCodeData
		if err := json.Unmarshal(tc.Data, &payload); err != nil || payload.BulkTransfer == nil {
			t.Fatalf("stored payload does not decode: %v", err)
		}
		perEmp[payload.BulkTransfer.EmployeeID] = append(perEmp[payload.BulkTransfer.EmployeeID], *payload.BulkTransfer)
	}
	if len(perEmp[7]) != 2 {
		t.Fatalf("employee 7 has %d tranches, want 2", len(perEmp[7]))
	}
	if len(perEmp[7][0].TimesheetIDs) != 2 || perEmp[7][0].Amount != 300*m {
		t.Errorf("employee 7 tranche 1 = %v @ %d, want [1 2] @ 300000000", perEmp[7][0].TimesheetIDs, perEmp[7][0].Amount)
	}
	if len(perEmp[7][1].TimesheetIDs) != 1 || perEmp[7][1].TimesheetIDs[0] != 3 || perEmp[7][1].Amount != 150*m {
		t.Errorf("employee 7 tranche 2 = %v @ %d, want [3] @ 150000000", perEmp[7][1].TimesheetIDs, perEmp[7][1].Amount)
	}

	// Every part workbook carries only bare VFIC codes, STT restarting at 1.
	codeFormat := regexp.MustCompile(`^VFIC[0-9a-f]{8}$`)
	for i, f := range data.Files {
		pf, err := excelize.OpenReader(bytes.NewReader(f.Workbook))
		if err != nil {
			t.Fatalf("part %d does not parse: %v", i+1, err)
		}
		stt, _ := pf.GetCellValue("eMB_BulkPayment", "A3")
		if stt != "1" {
			t.Errorf("part %d first STT = %q, want 1", i+1, stt)
		}
		detail, _ := pf.GetCellValue("eMB_BulkPayment", "F3")
		if !codeFormat.MatchString(detail) {
			t.Errorf("part %d content F3 = %q, want a bare VFIC code", i+1, detail)
		}
		_ = pf.Close()
	}
}

// TestImportResultMarksTimesheetsPaidThenIdempotent covers the full
// trace-back: a result row keyed by the minted code marks exactly the
// approved-unpaid timesheets of the stored window paid with the code as
// payment_reference; re-uploading the same file reports already-paid counts
// and issues no further updates.
func TestImportResultMarksTimesheetsPaidThenIdempotent(t *testing.T) {
	from := time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation)
	to := time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation)
	code := "VFICa1b2c3d4"

	payload, err := json.Marshal(domain.TransactionCodeData{
		BulkTransfer: &domain.BulkTransferPayData{
			EmployeeID:   7,
			TimesheetIDs: []uint{3, 12},
			Amount:       700000,
			FromDate:     from,
			ToDate:       to,
		},
	})
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}

	rows := []*domain.Timesheet{
		bulkTs(12, 7, 500000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		bulkTs(3, 7, 200000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		bulkTs(30, 7, 900000, domain.TimesheetStatusApproved, domain.PaymentStatusPaid),
		bulkTs(31, 7, 100000, domain.TimesheetStatusPendingApproval, domain.PaymentStatusPending),
	}
	ts := &timesheetStub{byEmployee: map[uint][]*domain.Timesheet{7: rows}}
	codes := &txnCodeStub{byCode: map[string]*domain.TransactionCode{
		code: {Code: code, Data: payload},
	}}
	svc := NewBulkTransferService(ts, &employeeStub{}, codes, nil, nil, nil)

	result, err := svc.ImportResult(context.Background(), transferResultBytes(t, code))
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if result.RowsTotal != 1 || result.RowsMatched != 1 {
		t.Errorf("rows total/matched = %d/%d, want 1/1", result.RowsTotal, result.RowsMatched)
	}
	if result.TimesheetsPaid != 2 {
		t.Errorf("timesheets paid = %d, want 2", result.TimesheetsPaid)
	}
	if result.AlreadyPaid != 1 {
		t.Errorf("already paid = %d, want 1", result.AlreadyPaid)
	}
	if len(result.Failures) != 0 {
		t.Errorf("failures = %+v, want none", result.Failures)
	}
	if len(ts.updates) != 1 {
		t.Fatalf("BulkUpdatePaymentStatus calls = %d, want 1", len(ts.updates))
	}
	marked := make(map[uint]domain.PaymentStatusUpdate, 2)
	for _, u := range ts.updates[0] {
		marked[u.TimesheetID] = u
		if u.PaymentStatus != domain.PaymentStatusPaid {
			t.Errorf("timesheet %d payment status = %v, want paid", u.TimesheetID, u.PaymentStatus)
		}
		if u.PaymentReference == nil || *u.PaymentReference != code {
			t.Errorf("timesheet %d payment reference = %v, want %q", u.TimesheetID, u.PaymentReference, code)
		}
		if u.PaidAmount == nil {
			t.Errorf("timesheet %d paid amount not set", u.TimesheetID)
		}
	}
	if len(marked) != 2 || marked[12].TimesheetID == 0 || marked[3].TimesheetID == 0 {
		t.Errorf("marked ids = %v, want {3 12}", keysOf(marked))
	}

	// Second import of the same file: everything is already paid — the books
	// are never touched twice.
	result2, err := svc.ImportResult(context.Background(), transferResultBytes(t, code))
	if err != nil {
		t.Fatalf("re-import: %v", err)
	}
	if result2.TimesheetsPaid != 0 || result2.AlreadyPaid != 3 {
		t.Errorf("re-import paid/already = %d/%d, want 0/3", result2.TimesheetsPaid, result2.AlreadyPaid)
	}
	if len(ts.updates) != 1 {
		t.Errorf("re-import issued %d further update batches, want none", len(ts.updates)-1)
	}
}

// TestImportResultPerRowFailures pins the per-row doctrine: rows without a
// code and rows with an unknown code are reported and never block other rows.
func TestImportResultPerRowFailures(t *testing.T) {
	code := "VFIC0aa0bb0c"
	payload, err := json.Marshal(domain.TransactionCodeData{
		BulkTransfer: &domain.BulkTransferPayData{
			EmployeeID:   7,
			TimesheetIDs: []uint{12},
			Amount:       500000,
			FromDate:     time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation),
			ToDate:       time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation),
		},
	})
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}

	ts := &timesheetStub{byEmployee: map[uint][]*domain.Timesheet{7: {
		bulkTs(12, 7, 500000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
	}}}
	codes := &txnCodeStub{byCode: map[string]*domain.TransactionCode{
		code: {Code: code, Data: payload},
	}}
	svc := NewBulkTransferService(ts, &employeeStub{}, codes, nil, nil, nil)
	ctx := context.Background()

	// A row whose content carries no code fails alone.
	result, err := svc.ImportResult(ctx, transferResultBytes(t, "chuyen luong thang 12"))
	if err != nil {
		t.Fatalf("import garbage content: %v", err)
	}
	if result.RowsMatched != 0 || len(result.Failures) != 1 || result.Failures[0].Reason != "nội dung chuyển khoản không chứa mã giao dịch" {
		t.Errorf("garbage content outcome = matched %d failures %+v, want 1 no-code failure", result.RowsMatched, result.Failures)
	}

	// An unknown code (never minted here) fails alone.
	result, err = svc.ImportResult(ctx, transferResultBytes(t, "VFICdeadbeef"))
	if err != nil {
		t.Fatalf("import unknown code: %v", err)
	}
	if result.RowsMatched != 0 || len(result.Failures) != 1 || result.Failures[0].Reason != "mã giao dịch không tồn tại trong hệ thống" {
		t.Errorf("unknown code outcome = matched %d failures %+v, want 1 unknown-code failure", result.RowsMatched, result.Failures)
	}
	if len(ts.updates) != 0 {
		t.Errorf("failed imports issued %d update batches, want none", len(ts.updates))
	}

	// The known code still settles its timesheet afterwards.
	result, err = svc.ImportResult(ctx, transferResultBytes(t, code))
	if err != nil {
		t.Fatalf("import known code: %v", err)
	}
	if result.TimesheetsPaid != 1 || len(result.Failures) != 0 {
		t.Errorf("known code outcome = paid %d failures %+v, want 1 paid", result.TimesheetsPaid, result.Failures)
	}
}

// TestImportResultRejectsUnreadableFile pins the whole-file rejection: bytes
// that are not a workbook come back as a validation error, not a 500.
func TestImportResultRejectsUnreadableFile(t *testing.T) {
	svc := NewBulkTransferService(&timesheetStub{}, &employeeStub{}, &txnCodeStub{}, nil, nil, nil)
	_, err := svc.ImportResult(context.Background(), []byte("this is not an excel file"))
	if err == nil {
		t.Fatal("unreadable bytes imported without error")
	}
	var domainErr *domain.DomainError
	if !errors.As(err, &domainErr) || domainErr.Type != "VALIDATION_ERROR" {
		t.Errorf("error = %v, want a wrapped validation error", err)
	}
}

// TestImportResultSkipsBankFailedMBankRow ensures a failed bank transfer in
// an MBank "Kết quả giao dịch" statement never marks timesheets paid even
// when the row echoes a valid minted VFIC code.
func TestImportResultSkipsBankFailedMBankRow(t *testing.T) {
	code := "VFICdead1234"
	payload, err := json.Marshal(domain.TransactionCodeData{
		BulkTransfer: &domain.BulkTransferPayData{
			EmployeeID:   7,
			TimesheetIDs: []uint{12},
			Amount:       500000,
			FromDate:     time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation),
			ToDate:       time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation),
		},
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	rows := [][]interface{}{
		{"THÔNG TIN CHI TIẾT GIAO DỊCH LÔ"},
		{"STT", "Số Tài khoản", "Tên người thụ hưởng", "Ngân hàng thụ hưởng", "Số tiền", "Chi tiết thanh toán", "Trạng thái giao dịch", "Bút toán tài khoản phụ"},
		{float64(1), "0700111222", "NGUYEN VAN A", "MB", "500000.0", code, "Thất bại", "TK bị khóa"},
	}
	ts := &timesheetStub{byEmployee: map[uint][]*domain.Timesheet{7: {
		bulkTs(12, 7, 500000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
	}}}
	codes := &txnCodeStub{byCode: map[string]*domain.TransactionCode{code: {Code: code, Data: payload}}}
	svc := NewBulkTransferService(ts, &employeeStub{}, codes, nil, nil, nil)

	res, err := svc.ImportResult(context.Background(), buildWorkbook(t, rows))
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if res.TimesheetsPaid != 0 || res.RowsMatched != 0 || len(res.Failures) != 1 {
		t.Fatalf("failed bank row must not mark paid: %+v", res)
	}
	if !strings.Contains(res.Failures[0].Reason, "Thất bại") {
		t.Errorf("failure reason = %q, want bank failure detail", res.Failures[0].Reason)
	}
}

// --- small helpers -------------------------------------------------------

func keysOf(m map[uint]domain.PaymentStatusUpdate) []uint {
	out := make([]uint, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}
