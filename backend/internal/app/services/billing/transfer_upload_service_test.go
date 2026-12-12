package billing

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"api-server/internal/domain"
	"api-server/internal/pkg/clock"

	"github.com/xuri/excelize/v2"
)
// uploadRepoStub records the mutations ProcessUpload makes so the tests can
// assert what would reach the database.
type uploadRepoStub struct {
	prior   *domain.TransferUpload
	updates []*domain.TransferUpload
	creates []*domain.TransferUpload
	deletes []uint64
}

func (s *uploadRepoStub) GetByFileHash(ctx context.Context, fileHash string) (*domain.TransferUpload, error) {
	return s.prior, nil
}

func (s *uploadRepoStub) GetByID(ctx context.Context, id uint64) (*domain.TransferUpload, error) {
	return s.prior, nil
}

func (s *uploadRepoStub) Create(ctx context.Context, upload *domain.TransferUpload) error {
	s.creates = append(s.creates, upload)
	return nil
}

func (s *uploadRepoStub) Delete(ctx context.Context, id uint64) error {
	s.deletes = append(s.deletes, id)
	return nil
}

func (s *uploadRepoStub) Update(ctx context.Context, upload *domain.TransferUpload) error {
	s.updates = append(s.updates, upload)
	return nil
}

func (s *uploadRepoStub) ListByWorkMonth(ctx context.Context, workMonth string, limit int) ([]domain.TransferUpload, error) {
	return nil, nil
}

// kyPaidStub serves the billing atoms of one work month.
type kyPaidStub struct {
	rows    []domain.EmployeePayCycle
	upserts []*domain.EmployeePayCycle
}

func (s *kyPaidStub) UpsertAmount(ctx context.Context, record *domain.EmployeePayCycle) error {
	s.upserts = append(s.upserts, record)
	return nil
}

func (s *kyPaidStub) ListByWorkMonth(ctx context.Context, workMonth string) ([]domain.EmployeePayCycle, error) {
	return s.rows, nil
}

func (s *kyPaidStub) CountDistinctEmployeesByCycle(ctx context.Context, workMonth string) (map[int]int64, error) {
	return nil, nil
}

func (s *kyPaidStub) CountDistinctEmployeesByCycles(ctx context.Context, fromMonth, toMonth string) ([]domain.CycleMonthCount, error) {
	return nil, nil
}

func (s *kyPaidStub) BankTransferHistory(ctx context.Context, f domain.BankTransferHistoryFilter) ([]domain.BankTransferHistoryRow, domain.BankTransferHistorySummary, error) {
	return nil, domain.BankTransferHistorySummary{}, nil
}

// assetStorerStub records what the service stores for re-download.
type assetStorerStub struct {
	calls []storedResultFile
}

type storedResultFile struct {
	data       []byte
	filename   string
	uploadType string
	uploadedBy uint
}

func (s *assetStorerStub) UploadAssetFromBytes(ctx context.Context, data []byte, filename string, uploadType string, uploadedBy uint) (*domain.Asset, error) {
	s.calls = append(s.calls, storedResultFile{data: data, filename: filename, uploadType: uploadType, uploadedBy: uploadedBy})
	return &domain.Asset{ID: uint(len(s.calls)), Filename: filename, UploadType: uploadType, UploadedBy: uploadedBy}, nil
}

// transferResultBytes builds a one-row transfer result workbook in the
// upload format the parser accepts.
func transferResultBytes(t *testing.T, reference string) []byte {
	t.Helper()
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	rows := [][]interface{}{
		{"Họ tên", "CCCD", "Số tiền", "Mã tham chiếu"},
		{"Nguyễn Văn A", "012345678901", "800000", reference},
	}
	for i, row := range rows {
		if err := f.SetSheetRow(sheet, fmt.Sprintf("A%d", i+1), &row); err != nil {
			t.Fatalf("set row: %v", err)
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write workbook: %v", err)
	}
	return buf.Bytes()
}

// TestProcessUploadDuplicateHealsStaleCounters covers the Sổ cái "Dòng
// khớp" residue path (PAYSUB-23): an identical re-upload of a verified file
// must return the full outcome and repair counters a pre-fix build left at
// zero, without touching the books.
func TestProcessUploadDuplicateHealsStaleCounters(t *testing.T) {
	now := time.Now()
	prior := &domain.TransferUpload{
		ID: 7, Cycle: 4, WorkMonth: "2026-11", FileHash: "prior-hash",
		OriginalFilename: "proof.xlsx", UploadedBy: 1,
		Status: domain.TransferUploadStatusVerified, CreatedAt: now, UpdatedAt: now,
	}
	uploads := &uploadRepoStub{prior: prior}
	ky := &kyPaidStub{rows: []domain.EmployeePayCycle{{
		Cycle: 4, WorkMonth: "2026-11", EmployeeID: 1, ProjectID: 1,
		TimesheetID: 1, SourceUploadID: prior.ID, PaidAmount: 800000, CreatedAt: now,
	}}}
	svc := NewTransferUploadService(uploads, ky, nil, nil, nil, nil, nil, nil, nil)

	result, err := svc.ProcessUpload(context.Background(), 4, "2026-11", "proof.xlsx", transferResultBytes(t, "FT-HEAL"), 1)
	if err != nil {
		t.Fatalf("process upload: %v", err)
	}
	if !result.Duplicate || result.UploadID != prior.ID || result.Status != domain.TransferUploadStatusVerified {
		t.Fatalf("duplicate outcome mismatch: %+v", result)
	}
	if result.RowsTotal != 1 || result.RowsOK != 1 || result.RowsFailed != 0 {
		t.Fatalf("repaired outcome = total %d, ok %d, failed %d; want 1, 1, 0", result.RowsTotal, result.RowsOK, result.RowsFailed)
	}
	if len(uploads.updates) != 1 {
		t.Fatalf("want exactly 1 counter repair update, got %d", len(uploads.updates))
	}
	repaired := uploads.updates[0]
	if repaired.ParsedRows != 1 || repaired.MatchedRows != 1 {
		t.Fatalf("repaired counters = parsed %d, matched %d; want 1, 1", repaired.ParsedRows, repaired.MatchedRows)
	}
	if len(uploads.creates) != 0 || len(uploads.deletes) != 0 || len(ky.upserts) != 0 {
		t.Fatalf("duplicate upload touched the books: creates=%d deletes=%d upserts=%d",
			len(uploads.creates), len(uploads.deletes), len(ky.upserts))
	}
}

// TestProcessUploadDuplicateKeepsCorrectCounters: an identical re-upload of
// a healthy upload returns its outcome without any write.
func TestProcessUploadDuplicateKeepsCorrectCounters(t *testing.T) {
	now := time.Now()
	prior := &domain.TransferUpload{
		ID: 7, Cycle: 4, WorkMonth: "2026-11", FileHash: "prior-hash",
		OriginalFilename: "proof.xlsx", UploadedBy: 1,
		Status: domain.TransferUploadStatusVerified, ParsedRows: 1, MatchedRows: 1,
		CreatedAt: now, UpdatedAt: now,
	}
	uploads := &uploadRepoStub{prior: prior}
	ky := &kyPaidStub{rows: []domain.EmployeePayCycle{{
		Cycle: 4, WorkMonth: "2026-11", EmployeeID: 1, ProjectID: 1,
		TimesheetID: 1, SourceUploadID: prior.ID, PaidAmount: 800000, CreatedAt: now,
	}}}
	svc := NewTransferUploadService(uploads, ky, nil, nil, nil, nil, nil, nil, nil)

	result, err := svc.ProcessUpload(context.Background(), 4, "2026-11", "proof.xlsx", transferResultBytes(t, "FT-HEAL"), 1)
	if err != nil {
		t.Fatalf("process upload: %v", err)
	}
	if !result.Duplicate || result.RowsTotal != 1 || result.RowsOK != 1 || result.RowsFailed != 0 {
		t.Fatalf("outcome mismatch: %+v", result)
	}
	if len(uploads.updates) != 0 {
		t.Fatalf("healthy counters must not be rewritten, got %d updates", len(uploads.updates))
	}
}

// TestProcessUploadDuplicateBackfillsStoredWorkbook (PAYSUB-24): a verified
// upload whose row predates workbook storage must gain its asset on an
// identical re-upload, so the Sổ cái file name becomes downloadable.
func TestProcessUploadDuplicateBackfillsStoredWorkbook(t *testing.T) {
	now := time.Now()
	prior := &domain.TransferUpload{
		ID: 7, Cycle: 4, WorkMonth: "2026-11", FileHash: "prior-hash",
		OriginalFilename: "proof.xlsx", UploadedBy: 1,
		Status: domain.TransferUploadStatusVerified, ParsedRows: 1, MatchedRows: 1,
		CreatedAt: now, UpdatedAt: now,
	}
	uploads := &uploadRepoStub{prior: prior}
	ky := &kyPaidStub{rows: []domain.EmployeePayCycle{{
		Cycle: 4, WorkMonth: "2026-11", EmployeeID: 1, ProjectID: 1,
		TimesheetID: 1, SourceUploadID: prior.ID, PaidAmount: 800000, CreatedAt: now,
	}}}
	assets := &assetStorerStub{}
	svc := NewTransferUploadService(uploads, ky, nil, nil, nil, nil, assets, nil, nil)

	data := transferResultBytes(t, "FT-ASSET")
	result, err := svc.ProcessUpload(context.Background(), 4, "2026-11", "proof.xlsx", data, 1)
	if err != nil {
		t.Fatalf("process upload: %v", err)
	}
	if !result.Duplicate || result.RowsTotal != 1 || result.RowsOK != 1 {
		t.Fatalf("outcome mismatch: %+v", result)
	}
	if len(assets.calls) != 1 {
		t.Fatalf("want exactly 1 stored workbook, got %d", len(assets.calls))
	}
	stored := assets.calls[0]
	if stored.filename != "proof.xlsx" || stored.uploadType != domain.UploadTypeBulkTransferResult || string(stored.data) != string(data) {
		t.Fatalf("stored workbook mismatch: filename=%q type=%q bytes_equal=%v",
			stored.filename, stored.uploadType, string(stored.data) == string(data))
	}
	if len(uploads.updates) != 1 || uploads.updates[0].AssetID == nil || *uploads.updates[0].AssetID != 1 {
		t.Fatalf("asset link must be repaired onto the upload row, got %+v", uploads.updates)
	}
}

// TestProcessUploadDuplicateKeepsStoredWorkbook: an upload that already has
// its asset is never re-stored or rewritten on a duplicate re-upload.
func TestProcessUploadDuplicateKeepsStoredWorkbook(t *testing.T) {
	now := time.Now()
	assetID := uint64(9)
	prior := &domain.TransferUpload{
		ID: 7, Cycle: 4, WorkMonth: "2026-11", FileHash: "prior-hash",
		OriginalFilename: "proof.xlsx", AssetID: &assetID, UploadedBy: 1,
		Status: domain.TransferUploadStatusVerified, ParsedRows: 1, MatchedRows: 1,
		CreatedAt: now, UpdatedAt: now,
	}
	uploads := &uploadRepoStub{prior: prior}
	ky := &kyPaidStub{rows: []domain.EmployeePayCycle{{
		Cycle: 4, WorkMonth: "2026-11", EmployeeID: 1, ProjectID: 1,
		TimesheetID: 1, SourceUploadID: prior.ID, PaidAmount: 800000, CreatedAt: now,
	}}}
	assets := &assetStorerStub{}
	svc := NewTransferUploadService(uploads, ky, nil, nil, nil, nil, assets, nil, nil)

	if _, err := svc.ProcessUpload(context.Background(), 4, "2026-11", "proof.xlsx", transferResultBytes(t, "FT-ASSET"), 1); err != nil {
		t.Fatalf("process upload: %v", err)
	}
	if len(assets.calls) != 0 || len(uploads.updates) != 0 {
		t.Fatalf("healthy upload must not be rewritten: stores=%d updates=%d", len(assets.calls), len(uploads.updates))
	}
}

// TestProcessUploadDuplicateUnparsableFallsBackToStoredOutcome: the identical
// bytes verified before, so a parse failure must fall back to the stored
// outcome instead of guessing.
func TestProcessUploadDuplicateUnparsableFallsBackToStoredOutcome(t *testing.T) {
	now := time.Now()
	prior := &domain.TransferUpload{
		ID: 7, Cycle: 4, WorkMonth: "2026-11", FileHash: "prior-hash",
		OriginalFilename: "proof.xlsx", UploadedBy: 1,
		Status: domain.TransferUploadStatusVerified, ParsedRows: 2, MatchedRows: 1,
		CreatedAt: now, UpdatedAt: now,
	}
	uploads := &uploadRepoStub{prior: prior}
	svc := NewTransferUploadService(uploads, &kyPaidStub{}, nil, nil, nil, nil, nil, nil, nil)

	result, err := svc.ProcessUpload(context.Background(), 4, "2026-11", "proof.xlsx", []byte("not a workbook"), 1)
	if err != nil {
		t.Fatalf("process upload: %v", err)
	}
	if !result.Duplicate || result.RowsTotal != 2 || result.RowsOK != 1 || result.RowsFailed != 1 {
		t.Fatalf("fallback outcome mismatch: %+v", result)
	}
	if len(uploads.updates) != 0 {
		t.Fatalf("fallback must not rewrite counters, got %d updates", len(uploads.updates))
	}
}

// passthroughTxManager runs the transaction callback directly in unit tests.
type passthroughTxManager struct {
	domain.TransactionManager
}

func (passthroughTxManager) WithTransaction(ctx context.Context, fn func(txCtx context.Context) error) error {
	return fn(ctx)
}

// notifierStub records rejection pushes.
type notifierStub struct {
	calls int
}

func (s *notifierStub) NotifyUsersByRole(ctx context.Context, role domain.UserRole, notificationType domain.NotificationType, title, message string) error {
	s.calls++
	return nil
}

// reconEmployeeStub serves ID, CCCD, and bank-account lookups for reconciliation tests.
type reconEmployeeStub struct {
	domain.EmployeeRepository
	byID      map[uint]*domain.Employee
	byAccount map[string]*domain.Employee
}

func (s *reconEmployeeStub) GetByID(ctx context.Context, id uint) (*domain.Employee, error) {
	if e, ok := s.byID[id]; ok {
		return e, nil
	}
	return nil, domain.NewNotFoundError("not found")
}

func (s *reconEmployeeStub) GetByBankAccountNumber(ctx context.Context, account string) (*domain.Employee, error) {
	if e, ok := s.byAccount[account]; ok {
		return e, nil
	}
	return nil, domain.NewNotFoundError("not found")
}

// TestProcessUpload_MBankStatementReconcilesStatusAndAmount verifies:
//   - row 1 (Thành công, account + amount match) -> paid + employee_pay_cycles + Matched
//   - row 2 (Thất bại) -> never marked paid, reported in Failures with bank error
//   - row 3 (Thành công, amount mismatch) -> never marked paid, reported in Failures with ₫
func TestProcessUpload_MBankStatementReconcilesStatusAndAmount(t *testing.T) {
	rows := [][]interface{}{
		{"NGÂN HÀNG TMCP QUÂN ĐỘI"},
		{"THÔNG TIN CHI TIẾT GIAO DỊCH LÔ"},
		{"STT", "Số Tài khoản(A/C No.)", "Tên người thụ hưởng(Beneficiary)", "Ngân hàng thụ hưởng", "Số tiền(Amount)", "Chi tiết thanh toán(Payment Detail)", "Trạng thái giao dịch(Status)", "Bút toán tài khoản phụ"},
		{float64(1), "0111222333", "NGUYEN VAN A", "MB", "1500000.0", "CL0001", "Thành công", "FT001"},
		{float64(2), "0444555666", "TRAN THI B", "MB", "900000.0", "CL0002", "Thất bại", "Sai số tài khoản"},
		{float64(3), "0777888999", "LE VAN C", "MB", "1000000.0", "CL0003", "Thành công", "FT003"},
	}
	data := buildWorkbook(t, rows)

	empA := bulkEmployee(1, "Nguyễn Văn A", "0111222333")
	empB := bulkEmployee(2, "Trần Thị B", "0444555666")
	empC := bulkEmployee(3, "Lê Văn C", "0777888999")
	emps := &reconEmployeeStub{
		byID: map[uint]*domain.Employee{1: empA, 2: empB, 3: empC},
		byAccount: map[string]*domain.Employee{
			"0111222333": empA,
			"0444555666": empB,
			"0777888999": empC,
		},
	}
	ts := &timesheetStub{byEmployee: map[uint][]*domain.Timesheet{
		1: {
			bulkTs(10, 1, 700000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
			bulkTs(11, 1, 800000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		},
		2: {bulkTs(20, 2, 900000, domain.TimesheetStatusApproved, domain.PaymentStatusPending)},
		3: {bulkTs(30, 3, 1200000, domain.TimesheetStatusApproved, domain.PaymentStatusPending)},
	}}
	uploads := &uploadRepoStub{}
	ky := &kyPaidStub{}
	svc := NewTransferUploadService(uploads, ky, ts, emps, nil, passthroughTxManager{}, nil, &notifierStub{}, nil)

	res, err := svc.ProcessUpload(context.Background(), 1, "2026-12", "mbank-kq.xlsx", data, 9)
	if err != nil {
		t.Fatalf("process upload: %v", err)
	}
	if res.Status != domain.TransferUploadStatusVerified || res.RowsTotal != 3 || res.RowsOK != 1 || res.RowsFailed != 2 {
		t.Fatalf("outcome = %+v, want verified total=3 ok=1 failed=2", res)
	}
	if len(res.Matched) != 1 || res.Matched[0].Account != "0111222333" || res.Matched[0].Amount != 1500000 || res.Matched[0].TimesheetsPaid != 2 {
		t.Fatalf("matched = %+v, want 1 row for 0111222333 @ 1500000 (2 ts)", res.Matched)
	}
	if len(ky.upserts) != 2 {
		t.Fatalf("employee_pay_cycles upserts = %d, want 2 (only empA's timesheets)", len(ky.upserts))
	}
	if ts.byEmployee[1][0].PaymentStatus != domain.PaymentStatusPaid || ts.byEmployee[1][1].PaymentStatus != domain.PaymentStatusPaid {
		t.Fatalf("empA timesheets must be paid")
	}
	if ts.byEmployee[2][0].PaymentStatus != domain.PaymentStatusPending {
		t.Fatalf("bank-failed empB timesheet must stay pending")
	}
	if ts.byEmployee[3][0].PaymentStatus != domain.PaymentStatusPending {
		t.Fatalf("amount-mismatched empC timesheet must stay pending")
	}
	if len(res.Failures) != 2 {
		t.Fatalf("failures = %+v, want 2", res.Failures)
	}
	if !strings.Contains(res.Failures[0].Reason, "Thất bại") || !strings.Contains(res.Failures[0].Reason, "Sai số tài khoản") {
		t.Errorf("bank failure reason = %q, want status + bank error", res.Failures[0].Reason)
	}
	if !strings.Contains(res.Failures[1].Reason, "1.000.000₫") || !strings.Contains(res.Failures[1].Reason, "1.200.000₫") {
		t.Errorf("amount mismatch reason = %q, want formatted ₫ amounts", res.Failures[1].Reason)
	}
}

// TestProcessUpload_OnePayVFICTranchesAndAccountCheck verifies that OnePay
// eMB_BulkPayment workbooks reconcile via VFIC transaction codes (including
// two split tranches for the same employee) and reject account mismatches.
func TestProcessUpload_OnePayVFICTranchesAndAccountCheck(t *testing.T) {
	from := time.Date(2026, 12, 1, 0, 0, 0, 0, clock.DefaultLocation)
	to := time.Date(2026, 12, 7, 0, 0, 0, 0, clock.DefaultLocation)
	code1 := "VFIC1111aaaa"
	code2 := "VFIC2222bbbb"
	codeWrongAcc := "VFIC3333cccc"

	mkPayload := func(empID uint, ids []uint, amount int64) []byte {
		b, err := json.Marshal(domain.TransactionCodeData{
			BulkTransfer: &domain.BulkTransferPayData{
				EmployeeID:   empID,
				TimesheetIDs: ids,
				Amount:       amount,
				FromDate:     from,
				ToDate:       to,
			},
		})
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		return b
	}

	rows := [][]interface{}{
		{"DANH SÁCH GIAO DỊCH(LIST OF TRANSACTIONS)"},
		{"STT", "Số tài khoản", "Tên người thụ hưởng", "Ngân hàng thụ hưởng", "Số tiền", "Nội dung chuyển khoản"},
		{float64(1), "0111222333", "NGUYEN VAN A", "MB", float64(500000), code1},
		{float64(2), "0111222333", "NGUYEN VAN A", "MB", float64(300000), code2},
		{float64(3), "9999999999", "TRAN THI B", "MB", float64(400000), codeWrongAcc},
	}
	data := buildWorkbook(t, rows)

	empA := bulkEmployee(1, "Nguyễn Văn A", "0111222333")
	empB := bulkEmployee(2, "Trần Thị B", "0444555666")
	emps := &reconEmployeeStub{byID: map[uint]*domain.Employee{1: empA, 2: empB}}
	ts := &timesheetStub{byEmployee: map[uint][]*domain.Timesheet{
		1: {
			bulkTs(10, 1, 500000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
			bulkTs(11, 1, 300000, domain.TimesheetStatusApproved, domain.PaymentStatusPending),
		},
		2: {bulkTs(20, 2, 400000, domain.TimesheetStatusApproved, domain.PaymentStatusPending)},
	}}
	codes := &txnCodeStub{byCode: map[string]*domain.TransactionCode{
		code1:        {Code: code1, Data: mkPayload(1, []uint{10}, 500000)},
		code2:        {Code: code2, Data: mkPayload(1, []uint{11}, 300000)},
		codeWrongAcc: {Code: codeWrongAcc, Data: mkPayload(2, []uint{20}, 400000)},
	}}
	uploads := &uploadRepoStub{}
	ky := &kyPaidStub{}
	svc := NewTransferUploadService(uploads, ky, ts, emps, codes, passthroughTxManager{}, nil, &notifierStub{}, nil)

	res, err := svc.ProcessUpload(context.Background(), 1, "2026-12", "eMB_BulkPayment.xlsx", data, 9)
	if err != nil {
		t.Fatalf("process upload: %v", err)
	}
	if res.Status != domain.TransferUploadStatusVerified || res.RowsTotal != 3 || res.RowsOK != 2 || res.RowsFailed != 1 {
		t.Fatalf("outcome = %+v, want verified total=3 ok=2 failed=1", res)
	}
	if len(res.Matched) != 2 {
		t.Fatalf("matched = %+v, want 2 tranches", res.Matched)
	}
	if ts.byEmployee[1][0].PaymentStatus != domain.PaymentStatusPaid || ts.byEmployee[1][1].PaymentStatus != domain.PaymentStatusPaid {
		t.Fatalf("both split tranches of empA must be paid")
	}
	if ts.byEmployee[2][0].PaymentStatus != domain.PaymentStatusPending {
		t.Fatalf("account-mismatched empB timesheet must stay pending")
	}
	if !strings.Contains(res.Failures[0].Reason, "số tài khoản không khớp") {
		t.Errorf("account mismatch reason = %q", res.Failures[0].Reason)
	}
}
