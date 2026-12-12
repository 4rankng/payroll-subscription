package billing

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"api-server/internal/domain"
	"api-server/internal/pkg/clock"
)

// BillingNotifier pushes notifications to a whole role — the D10 all-admin
// fan-out (wallet-balance-alert mechanism, generic notifier).
type BillingNotifier interface {
	NotifyUsersByRole(ctx context.Context, role domain.UserRole, notificationType domain.NotificationType, title, message string) error
}

// RowFailure is one processable-but-failed row of an upload, reported per
// row (founder decision: process whatever the file contains — failed rows
// never block other rows).
type RowFailure struct {
	Row     int    `json:"row"`
	CCCD    string `json:"cccd,omitempty"`
	Account string `json:"account_number,omitempty"`
	Reason  string `json:"reason"`
}

// RowMatch is one reconciled row of an upload — its approved timesheets were
// marked customer-paid and recorded in employee_pay_cycles.
type RowMatch struct {
	Row            int    `json:"row"`
	CCCD           string `json:"cccd,omitempty"`
	Account        string `json:"account_number,omitempty"`
	FullName       string `json:"full_name,omitempty"`
	Amount         int64  `json:"amount"`
	Reference      string `json:"reference,omitempty"`
	TimesheetsPaid int    `json:"timesheets_paid"`
}

// UploadResult is the outcome of processing one transfer result upload.
type UploadResult struct {
	UploadID   uint64                      `json:"upload_id"`
	Status     domain.TransferUploadStatus `json:"status"`
	Duplicate  bool                        `json:"duplicate"`
	RowsTotal  int                         `json:"rows_total"`
	RowsOK     int                         `json:"rows_ok"`
	RowsFailed int                         `json:"rows_failed"`
	Matched    []RowMatch                  `json:"matched"`
	Failures   []RowFailure                `json:"failures"`
}

// TransferUploadService ingests and verifies uploaded bank-transfer results
// (FR-2). Per-row processing (current donor behaviour): matched rows mark
// their approved timesheets customer-paid and accumulate the per-employee-
// per-Kỳ billing atom; failed rows are reported; timesheets not in the file
// stay pending. A whole upload is rejected — with the D10 all-admin push —
// only when it has no processable rows at all.
type TransferUploadService struct {
	uploads    domain.TransferUploadRepository
	kyPaid     domain.EmployeePayCycleRepository
	timesheets domain.TimesheetRepository
	employees  domain.EmployeeRepository
	txnCodes   domain.TransactionCodeRepository
	txManager  domain.TransactionManager
	assets     assetStorer
	notifier   BillingNotifier
	logger     *slog.Logger
}

func NewTransferUploadService(
	uploads domain.TransferUploadRepository,
	kyPaid domain.EmployeePayCycleRepository,
	timesheets domain.TimesheetRepository,
	employees domain.EmployeeRepository,
	txnCodes domain.TransactionCodeRepository,
	txManager domain.TransactionManager,
	assets assetStorer,
	notifier BillingNotifier,
	logger *slog.Logger,
) *TransferUploadService {
	if logger == nil {
		logger = slog.Default()
	}
	return &TransferUploadService{
		uploads:    uploads,
		kyPaid:     kyPaid,
		timesheets: timesheets,
		employees:  employees,
		txnCodes:   txnCodes,
		txManager:  txManager,
		assets:     assets,
		notifier:   notifier,
		logger:     logger,
	}
}

// ProcessUpload ingests one uploaded transfer result for (cycle, workMonth).
// Idempotent on the file content: an identical re-upload returns the prior
// outcome without touching the books.
func (s *TransferUploadService) ProcessUpload(ctx context.Context, cycle int, workMonth string, filename string, data []byte, uploadedBy uint) (*UploadResult, error) {
	sum := sha256.Sum256(data)
	fileHash := hex.EncodeToString(sum[:])

	prior, err := s.uploads.GetByFileHash(ctx, fileHash)
	if err != nil {
		return nil, fmt.Errorf("billing: idempotency lookup: %w", err)
	}
	if prior != nil {
		// Verified priors are genuine outcomes and stay idempotent: an
		// identical re-upload returns the prior result without touching the
		// books. Pending/rejected priors are re-processable — "pending" is
		// residue from an errored attempt, and a rejected upload must re-run
		// verification once the blocker clears (A2: corrected re-upload
		// re-runs verification) — so drop the stale row and process fresh.
		if prior.Status == domain.TransferUploadStatusVerified {
			return s.priorOutcome(ctx, prior, data)
		}
		if delErr := s.uploads.Delete(ctx, prior.ID); delErr != nil {
			return nil, fmt.Errorf("billing: clear stale %s upload: %w", prior.Status, delErr)
		}
	}

	rows, parseErr := ParseTransferResultExcel(bytes.NewReader(data))
	// Keep the customer's original result workbook (FR-2): the upload row
	// links it through asset_id so the Sổ cái can hand the exact file back
	// for re-checking, verified and rejected alike.
	var assetID *uint64
	if s.assets != nil {
		stored, err := s.assets.UploadAssetFromBytes(ctx, data, filename, domain.UploadTypeBulkTransferResult, uploadedBy)
		if err != nil {
			return nil, fmt.Errorf("billing: store result file: %w", err)
		}
		id := uint64(stored.ID)
		assetID = &id
	}
	upload := &domain.TransferUpload{
		Cycle:            cycle,
		WorkMonth:        workMonth,
		FileHash:         fileHash,
		OriginalFilename: filename,
		AssetID:          assetID,
		UploadedBy:       uploadedBy,
		Status:           domain.TransferUploadStatusPending,
		CreatedAt:        clock.Now(),
		UpdatedAt:        clock.Now(),
	}
	if err := s.uploads.Create(ctx, upload); err != nil {
		return nil, fmt.Errorf("billing: create upload: %w", err)
	}

	if parseErr != nil {
		reason := truncate(parseErr.Error(), 500)
		upload.Status = domain.TransferUploadStatusRejected
		upload.RejectReason = &reason
		if err := s.uploads.Update(ctx, upload); err != nil {
			return nil, fmt.Errorf("billing: mark rejected: %w", err)
		}
		s.notifyRejected(ctx, upload, reason)
		return &UploadResult{UploadID: upload.ID, Status: upload.Status, Matched: []RowMatch{}, Failures: []RowFailure{{Reason: reason}}}, nil
	}

	result := &UploadResult{UploadID: upload.ID, RowsTotal: len(rows), Matched: []RowMatch{}, Failures: []RowFailure{}}
	err = s.txManager.WithTransaction(ctx, func(txCtx context.Context) error {
		return s.processRows(txCtx, upload, rows, result)
	})
	if err != nil {
		return nil, fmt.Errorf("billing: process rows: %w", err)
	}

	now := clock.Now()
	if result.RowsOK > 0 {
		upload.Status = domain.TransferUploadStatusVerified
		upload.VerifiedAt = &now
		by := uploadedBy
		upload.VerifiedBy = &by
	} else {
		reason := fmt.Sprintf("no processable rows: %d rows all failed", result.RowsTotal)
		upload.Status = domain.TransferUploadStatusRejected
		upload.RejectReason = &reason
	}
	// Persist the row counters the dashboard recon block reports (PRD
	// PayrollSubscriptionPRD §5.1): parsed = rows in the file, matched = rows
	// that resolved to approved timesheets.
	upload.ParsedRows = result.RowsTotal
	upload.MatchedRows = result.RowsOK
	upload.UpdatedAt = now
	if err := s.uploads.Update(ctx, upload); err != nil {
		return nil, fmt.Errorf("billing: finalize upload: %w", err)
	}
	result.Status = upload.Status

	if upload.Status == domain.TransferUploadStatusRejected {
		s.notifyRejected(ctx, upload, deref(upload.RejectReason))
	}
	s.logger.Info("transfer upload processed",
		"upload_id", upload.ID, "cycle", cycle, "work_month", workMonth,
		"rows_total", result.RowsTotal, "rows_ok", result.RowsOK, "rows_failed", result.RowsFailed,
		"status", upload.Status,
	)
	return result, nil
}

// priorOutcome returns the recorded outcome of a verified prior upload when
// the identical file is re-uploaded — the books are never touched twice.
// Builds that finalized an upload without persisting its row counters or
// storing the workbook left residue, so the outcome is reconstructed exactly:
// the identical bytes re-parse to the file's row count, the billing atoms the
// upload owns are its matched rows, and the same bytes are stored as the
// asset the row links. When the reconstruction differs from what is stored,
// it is repaired in one update, so re-uploading a file converges its Sổ cái
// row instead of echoing stale zeros or a dead filename.
func (s *TransferUploadService) priorOutcome(ctx context.Context, prior *domain.TransferUpload, data []byte) (*UploadResult, error) {
	result := &UploadResult{
		UploadID:   prior.ID,
		Status:     prior.Status,
		Duplicate:  true,
		RowsTotal:  prior.ParsedRows,
		RowsOK:     prior.MatchedRows,
		RowsFailed: prior.ParsedRows - prior.MatchedRows,
		Matched:    []RowMatch{},
		Failures:   []RowFailure{},
	}
	repaired := false
	if prior.AssetID == nil && s.assets != nil {
		stored, err := s.assets.UploadAssetFromBytes(ctx, data, prior.OriginalFilename, domain.UploadTypeBulkTransferResult, prior.UploadedBy)
		if err != nil {
			return nil, fmt.Errorf("billing: store result file: %w", err)
		}
		id := uint64(stored.ID)
		prior.AssetID = &id
		repaired = true
	}
	if rows, parseErr := ParseTransferResultExcel(bytes.NewReader(data)); parseErr == nil {
		matched, err := s.countUploadMatches(ctx, prior.ID, prior.WorkMonth)
		if err != nil {
			return nil, err
		}
		result.RowsTotal = len(rows)
		result.RowsOK = matched
		result.RowsFailed = len(rows) - matched
		if prior.ParsedRows != result.RowsTotal || prior.MatchedRows != matched {
			prior.ParsedRows = result.RowsTotal
			prior.MatchedRows = matched
			repaired = true
		}
	}
	// A parse failure is not reachable under the app's own rules (the same
	// bytes verified before), so that branch keeps the stored outcome.
	if repaired {
		prior.UpdatedAt = clock.Now()
		if err := s.uploads.Update(ctx, prior); err != nil {
			return nil, fmt.Errorf("billing: repair upload residue: %w", err)
		}
	}
	return result, nil
}

// countUploadMatches counts the billing atoms one upload produced — exactly
// one per matched row (rows are deduped by CCCD and one atom is kept per
// employee per Kỳ), so this is the upload's historical matched-row count.
func (s *TransferUploadService) countUploadMatches(ctx context.Context, uploadID uint64, workMonth string) (int, error) {
	paid, err := s.kyPaid.ListByWorkMonth(ctx, workMonth)
	if err != nil {
		return 0, fmt.Errorf("billing: load pay cycles: %w", err)
	}
	n := 0
	for _, row := range paid {
		if row.SourceUploadID == uploadID {
			n++
		}
	}
	return n, nil
}

// processRows walks the parsed rows inside the caller's transaction. A row
// succeeds only when: (1) its bank transfer status is not failed, (2) it
// resolves to an employee (via minted VFIC transaction code, CCCD, or
// beneficiary bank account number), (3) that employee has ≥1 pending approved
// timesheet in the matched scope, and (4) the transferred amount matches the
// pending approved total. Matched timesheets are marked customer-paid (D11)
// and the billing atom is accumulated in employee_pay_cycles.
func (s *TransferUploadService) processRows(ctx context.Context, upload *domain.TransferUpload, rows []ParsedTransferRow, result *UploadResult) error {
	from, to := window(upload.Cycle, upload.WorkMonth)
	now := clock.Now()
	nowDate := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())

	// Batch-load any minted VFIC transaction codes referenced in the file so
	// each Chuyển lô row traces back to its exact (employee, timesheet_ids)
	// tranche — even when a >400M employee was split across multiple rows.
	codeByRow := make(map[int]string, len(rows))
	byCode := make(map[string]*domain.TransactionCode)
	if s.txnCodes != nil {
		codeSet := make(map[string]struct{}, len(rows))
		uniqueCodes := make([]string, 0, len(rows))
		for _, row := range rows {
			if row.BankFailed {
				continue
			}
			if code := vficCodePattern.FindString(row.Reference); code != "" {
				codeByRow[row.RowNumber] = code
				if _, seen := codeSet[code]; !seen {
					codeSet[code] = struct{}{}
					uniqueCodes = append(uniqueCodes, code)
				}
			}
		}
		if len(uniqueCodes) > 0 {
			found, err := s.txnCodes.GetByCodes(ctx, uniqueCodes)
			if err != nil {
				return fmt.Errorf("load transaction codes: %w", err)
			}
			for _, tc := range found {
				byCode[tc.Code] = tc
			}
		}
	}

	// Filter bank-failed rows first (never mark failed bank transfers paid)
	// and dedupe repeated identities inside the same file. Rows carrying
	// distinct VFIC codes key by code so split tranches for the same
	// employee both reconcile cleanly.
	seenIdentity := make(map[string]struct{}, len(rows))
	uniqueRows := make([]ParsedTransferRow, 0, len(rows))
	for _, row := range rows {
		if row.BankFailed {
			result.Failures = append(result.Failures, RowFailure{
				Row:     row.RowNumber,
				CCCD:    row.CCCD,
				Account: row.AccountNumber,
				Reason:  bankFailureReason(row),
			})
			result.RowsFailed++
			continue
		}
		var key string
		if code, hasCode := codeByRow[row.RowNumber]; hasCode {
			key = "code:" + code
		} else if row.CCCD != "" {
			key = "cccd:" + strings.TrimSpace(row.CCCD)
		} else {
			key = "tk:" + normalizeAccountNumber(row.AccountNumber)
		}
		if _, dup := seenIdentity[key]; dup {
			result.Failures = append(result.Failures, RowFailure{
				Row:     row.RowNumber,
				CCCD:    row.CCCD,
				Account: row.AccountNumber,
				Reason:  "dòng trùng người thụ hưởng trong file — nhân viên này đã được đối soát ở dòng trước",
			})
			result.RowsFailed++
			continue
		}
		seenIdentity[key] = struct{}{}
		uniqueRows = append(uniqueRows, row)
	}
	rows = uniqueRows

	for _, row := range rows {
		var (
			employee   *domain.Employee
			timesheets []*domain.Timesheet
			allowedIDs map[uint]struct{}
			ref        = row.Reference
			err        error
		)

		if code, hasCode := codeByRow[row.RowNumber]; hasCode {
			tc := byCode[code]
			if tc == nil {
				result.Failures = append(result.Failures, RowFailure{
					Row:     row.RowNumber,
					CCCD:    row.CCCD,
					Account: row.AccountNumber,
					Reason:  "mã giao dịch không tồn tại trong hệ thống",
				})
				result.RowsFailed++
				continue
			}
			var payload domain.TransactionCodeData
			if unmarshalErr := json.Unmarshal(tc.Data, &payload); unmarshalErr != nil || payload.BulkTransfer == nil {
				result.Failures = append(result.Failures, RowFailure{
					Row:     row.RowNumber,
					CCCD:    row.CCCD,
					Account: row.AccountNumber,
					Reason:  "mã giao dịch không tồn tại trong hệ thống",
				})
				result.RowsFailed++
				continue
			}
			pay := payload.BulkTransfer
			employee, err = s.employees.GetByID(ctx, pay.EmployeeID)
			if err != nil || employee == nil {
				result.Failures = append(result.Failures, RowFailure{
					Row:     row.RowNumber,
					CCCD:    row.CCCD,
					Account: row.AccountNumber,
					Reason:  "không tìm thấy nhân viên theo mã giao dịch",
				})
				result.RowsFailed++
				continue
			}
			if row.AccountNumber != "" && employee.BankAccountNumber != "" &&
				normalizeAccountNumber(row.AccountNumber) != normalizeAccountNumber(employee.BankAccountNumber) {
				result.Failures = append(result.Failures, RowFailure{
					Row:     row.RowNumber,
					CCCD:    row.CCCD,
					Account: row.AccountNumber,
					Reason:  "số tài khoản không khớp với mã giao dịch",
				})
				result.RowsFailed++
				continue
			}
			timesheets, err = s.timesheets.GetByEmployee(ctx, employee.ID, pay.FromDate, pay.ToDate)
			if err != nil {
				return fmt.Errorf("load timesheets for employee %d: %w", employee.ID, err)
			}
			if len(pay.TimesheetIDs) > 0 {
				allowedIDs = make(map[uint]struct{}, len(pay.TimesheetIDs))
				for _, id := range pay.TimesheetIDs {
					allowedIDs[id] = struct{}{}
				}
			}
			ref = code
		} else {
			if row.CCCD != "" {
				employee, err = s.employees.GetByCCCD(ctx, row.CCCD)
			} else {
				employee, err = s.employees.GetByBankAccountNumber(ctx, row.AccountNumber)
				if (err != nil || employee == nil) && normalizeAccountNumber(row.AccountNumber) != row.AccountNumber {
					employee, err = s.employees.GetByBankAccountNumber(ctx, normalizeAccountNumber(row.AccountNumber))
				}
			}
			if err != nil || employee == nil {
				reason := "không tìm thấy nhân viên theo số tài khoản"
				if row.CCCD != "" {
					reason = "không tìm thấy nhân viên theo CCCD"
				}
				result.Failures = append(result.Failures, RowFailure{Row: row.RowNumber, CCCD: row.CCCD, Account: row.AccountNumber, Reason: reason})
				result.RowsFailed++
				continue
			}

			timesheets, err = s.timesheets.GetByEmployee(ctx, employee.ID, from, to)
			if err != nil {
				return fmt.Errorf("load timesheets for employee %d: %w", employee.ID, err)
			}
		}

		var matched []domain.Timesheet
		var matchedAmount int64
		for _, ts := range timesheets {
			if allowedIDs != nil {
				if _, ok := allowedIDs[ts.ID]; !ok {
					continue
				}
			}
			if ts.Status == domain.TimesheetStatusApproved && ts.PaymentStatus == domain.PaymentStatusPending {
				matched = append(matched, *ts)
				matchedAmount += ts.Amount
			}
		}
		if len(matched) == 0 {
			result.Failures = append(result.Failures, RowFailure{Row: row.RowNumber, CCCD: row.CCCD, Account: row.AccountNumber, Reason: "không có timesheet đã duyệt chờ thanh toán trong kỳ"})
			result.RowsFailed++
			continue
		}
		if row.Amount != matchedAmount {
			result.Failures = append(result.Failures, RowFailure{
				Row:     row.RowNumber,
				CCCD:    row.CCCD,
				Account: row.AccountNumber,
				Reason:  fmt.Sprintf("lệch số tiền: file %s ≠ chờ thanh toán %s", formatVND(row.Amount), formatVND(matchedAmount)),
			})
			result.RowsFailed++
			continue
		}

		updates := make([]domain.PaymentStatusUpdate, 0, len(matched))
		for i := range matched {
			ts := &matched[i]
			tsRef := ref
			amount := ts.Amount
			updates = append(updates, domain.PaymentStatusUpdate{
				TimesheetID:      ts.ID,
				PaymentStatus:    domain.PaymentStatusPaid,
				PaymentReference: &tsRef,
				PaymentDate:      &nowDate,
				PaidAmount:       &amount,
				PaidAt:           &now,
			})
			if err := s.kyPaid.UpsertAmount(ctx, &domain.EmployeePayCycle{
				Cycle:          upload.Cycle,
				WorkMonth:      upload.WorkMonth,
				EmployeeID:     employee.ID,
				ProjectID:      ts.ProjectID,
				TimesheetID:    ts.ID,
				SourceUploadID: upload.ID,
				PaidAmount:     amount,
				CreatedAt:      now,
			}); err != nil {
				return fmt.Errorf("accumulate ky paid record (employee %d, ky %d): %w", employee.ID, upload.Cycle, err)
			}
		}
		if err := s.timesheets.BulkUpdatePaymentStatus(ctx, updates); err != nil {
			ids := make([]uint, 0, len(updates))
			for _, u := range updates {
				ids = append(ids, u.TimesheetID)
			}
			s.logger.Error("billing upload mark-paid conflict", "employee", employee.ID, "timesheet_ids", ids, "error", err)
			return fmt.Errorf("mark %d timesheets paid (employee %d): %w", len(updates), employee.ID, err)
		}
		fullName := row.FullName
		if fullName == "" {
			fullName = employee.Fullname
		}
		result.Matched = append(result.Matched, RowMatch{
			Row:            row.RowNumber,
			CCCD:           row.CCCD,
			Account:        row.AccountNumber,
			FullName:       fullName,
			Amount:         matchedAmount,
			Reference:      ref,
			TimesheetsPaid: len(matched),
		})
		result.RowsOK++
	}
	return nil
}

// bankFailureReason builds the per-row error message for an MBank statement
// row whose bank transaction status is not completed.
func bankFailureReason(row ParsedTransferRow) string {
	reason := "giao dịch ngân hàng thất bại"
	if row.BankStatus != "" {
		reason = fmt.Sprintf("giao dịch ngân hàng thất bại (%s)", row.BankStatus)
	}
	if row.BankError != "" {
		reason = fmt.Sprintf("%s: %s", reason, row.BankError)
	}
	return reason
}

// normalizeAccountNumber removes spaces and hyphens for bank-account matching.
func normalizeAccountNumber(s string) string {
	return strings.Map(func(r rune) rune {
		if r == ' ' || r == '-' || r == '\t' {
			return -1
		}
		return r
	}, strings.TrimSpace(s))
}

// formatVND formats an integer VND amount with dot thousand separators and ₫.
func formatVND(amount int64) string {
	neg := amount < 0
	if neg {
		amount = -amount
	}
	digits := strconv.FormatInt(amount, 10)
	var b strings.Builder
	if neg {
		b.WriteByte('-')
	}
	rem := len(digits) % 3
	if rem > 0 {
		b.WriteString(digits[:rem])
		if len(digits) > rem {
			b.WriteByte('.')
		}
	}
	for i := rem; i < len(digits); i += 3 {
		if i > rem {
			b.WriteByte('.')
		}
		b.WriteString(digits[i : i+3])
	}
	b.WriteRune('₫')
	return b.String()
}

// notifyRejected fires the D10 all-admin push for a rejected upload. A failed
// notification is logged, never fatal — the upload outcome is already saved.
func (s *TransferUploadService) notifyRejected(ctx context.Context, upload *domain.TransferUpload, reason string) {
	title := "Kết quả chuyển khoản bị từ chối"
	message := fmt.Sprintf(
		"File kết quả chuyển khoản kỳ %d tháng %s (%s) bị từ chối: %s. Số đếm của kỳ bị đóng băng cho đến khi có file sửa đúng.",
		upload.Cycle, upload.WorkMonth, upload.OriginalFilename, reason,
	)
	if err := s.notifier.NotifyUsersByRole(ctx, domain.RoleAdmin, domain.NotificationTypeTransferUploadRejected, title, message); err != nil {
		s.logger.Error("transfer upload rejection push failed", "upload_id", upload.ID, "error", err)
	}
}

// window resolves the Kỳ work window (clock is the canonical calendar).
func window(cycle int, workMonth string) (time.Time, time.Time) {
	monthTime, err := time.ParseInLocation("2006-01", workMonth, clock.DefaultLocation)
	if err != nil {
		now := clock.Now()
		monthTime = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, clock.DefaultLocation)
	}
	return (clock.TimesheetPayCycle{Ky: cycle, WorkMonth: monthTime}).CycleWindow()
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max]
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// UploadWithAmount is one upload-history row (Sổ cái, PRD §5.8) enriched
// with the customer-paid total its verification accumulated into
// employee_pay_cycles.
type UploadWithAmount struct {
	domain.TransferUpload
	MatchedAmount int64 `json:"matched_amount"`
}

// ListUploads returns the upload history of one work month, newest first,
// each row carrying matched_amount — the SUM of its
// employee_pay_cycles.paid_amount rows (Sổ cái "Tổng tiền" column).
func (s *TransferUploadService) ListUploads(ctx context.Context, workMonth string, limit int) ([]UploadWithAmount, error) {
	uploads, err := s.uploads.ListByWorkMonth(ctx, workMonth, limit)
	if err != nil {
		return nil, err
	}
	amounts, err := s.uploadMatchedAmounts(ctx, workMonth)
	if err != nil {
		return nil, err
	}
	rows := make([]UploadWithAmount, len(uploads))
	for i, upload := range uploads {
		rows[i] = UploadWithAmount{TransferUpload: upload, MatchedAmount: amounts[upload.ID]}
	}
	return rows, nil
}

// uploadMatchedAmounts sums employee_pay_cycles.paid_amount per
// source_upload_id for one work month. Rows are read via the existing
// ListByWorkMonth port — the per-month read model is bounded (employees ×
// Kỳ), so in-memory aggregation beats a second query path.
func (s *TransferUploadService) uploadMatchedAmounts(ctx context.Context, workMonth string) (map[uint64]int64, error) {
	paid, err := s.kyPaid.ListByWorkMonth(ctx, workMonth)
	if err != nil {
		return nil, fmt.Errorf("billing: load pay cycles: %w", err)
	}
	amounts := make(map[uint64]int64, len(paid))
	for _, row := range paid {
		amounts[row.SourceUploadID] += row.PaidAmount
	}
	return amounts, nil
}

// KyReconStatus is one Kỳ's reconciliation snapshot for the dashboard
// insights block (PRD §5.1): how many result files landed, how many rows they
// carried, how many matched approved timesheets, and the derived state.
type KyReconStatus struct {
	Cycle       int   `json:"cycle"`
	Uploads     int   `json:"uploads"`
	ParsedRows  int64 `json:"parsed_rows"`
	MatchedRows int64 `json:"matched_rows"`
	// State: waiting_file (no outcome-producing upload yet), mismatch (a
	// rejected upload, or verified uploads whose parsed rows exceed matched
	// rows), reconciled (≥1 verified upload, none rejected, matched == parsed).
	State string `json:"state"`
}

// ReconStatus aggregates the work month's uploads per Kỳ for the Tổng quan
// reconciliation block. States derive purely from upload outcomes: a Kỳ with
// only residue pending rows counts as waiting_file (pending is an errored
// attempt, not a data mismatch).
func (s *TransferUploadService) ReconStatus(ctx context.Context, workMonth string) ([]KyReconStatus, error) {
	uploads, err := s.uploads.ListByWorkMonth(ctx, workMonth, 1000)
	if err != nil {
		return nil, fmt.Errorf("billing: recon status %s: %w", workMonth, err)
	}

	byCycle := make(map[int][]domain.TransferUpload, clock.TimesheetKyCount)
	for _, up := range uploads {
		byCycle[up.Cycle] = append(byCycle[up.Cycle], up)
	}

	out := make([]KyReconStatus, 0, clock.TimesheetKyCount)
	for cycle := 1; cycle <= clock.TimesheetKyCount; cycle++ {
		rows := byCycle[cycle]
		st := KyReconStatus{Cycle: cycle, State: "waiting_file"}
		verified, rejected := 0, 0
		for _, up := range rows {
			st.Uploads++
			st.ParsedRows += int64(up.ParsedRows)
			st.MatchedRows += int64(up.MatchedRows)
			switch up.Status {
			case domain.TransferUploadStatusVerified:
				verified++
			case domain.TransferUploadStatusRejected:
				rejected++
			}
		}
		switch {
		case rejected > 0:
			st.State = "mismatch"
		case verified > 0 && st.ParsedRows > st.MatchedRows:
			st.State = "mismatch"
		case verified > 0:
			st.State = "reconciled"
		default:
			st.State = "waiting_file"
		}
		out = append(out, st)
	}
	return out, nil
}

// ListEmployeePayCycles returns the per-employee-per-Kỳ billing rows of one work
// month — the FR-1 read model behind the FR-3 billing report.
func (s *TransferUploadService) ListEmployeePayCycles(ctx context.Context, workMonth string) ([]domain.EmployeePayCycle, error) {
	return s.kyPaid.ListByWorkMonth(ctx, workMonth)
}

// MonthlySummary returns distinct-employee counts per Kỳ for one work month.
func (s *TransferUploadService) MonthlySummary(ctx context.Context, workMonth string) (map[int]int64, error) {
	return s.kyPaid.CountDistinctEmployeesByCycle(ctx, workMonth)
}
