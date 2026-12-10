package billing

import (
	"context"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"time"

	"api-server/internal/app/dto"
	appconfig "api-server/internal/app/services/config"
	"api-server/internal/app/services/notification"
	"api-server/internal/domain"
	"api-server/internal/pkg/clock"
	pkgConstants "api-server/internal/pkg/constants"

	"github.com/xuri/excelize/v2"
)

// BulkTransferService builds the MBank bulk-transfer workbook (Chuyển lô) for
// a payment window: every approved-but-unpaid timesheet in the window grouped
// per employee, one data row per beneficiary, written into the bank's
// eMB_BulkPayment template so the payer can import it straight into the
// app. The filename is MBank_<day><Mon>.xlsx dated today (canonical
// timezone). Employees without a complete bank account are
// excluded and reported back instead of silently dropped.
type BulkTransferService struct {
	timesheets domain.TimesheetRepository
	employees  domain.EmployeeRepository
	settings   *appconfig.SettingsService
	email      *notification.EmailService
	logger     *slog.Logger
}

func NewBulkTransferService(
	timesheets domain.TimesheetRepository,
	employees domain.EmployeeRepository,
	settings *appconfig.SettingsService,
	email *notification.EmailService,
	logger *slog.Logger,
) *BulkTransferService {
	if logger == nil {
		logger = slog.Default()
	}
	return &BulkTransferService{
		timesheets: timesheets,
		employees:  employees,
		settings:   settings,
		email:      email,
		logger:     logger,
	}
}

// BulkTransferRequest is the validated window for one export. FromDate and
// ToDate are calendar days in the canonical timezone; ToDate is inclusive.
type BulkTransferRequest struct {
	FromDate    time.Time
	ToDate      time.Time
	ProjectIDs  []uint
	EmployeeIDs []uint
}

// BulkTransferSkipped is an employee left out of the workbook and why.
type BulkTransferSkipped struct {
	EmployeeID uint   `json:"employee_id"`
	Name       string `json:"name"`
	Reason     string `json:"reason"`
}

// BulkTransferData carries the generated workbook plus what the caller needs
// to audit and report it.
type BulkTransferData struct {
	Filename string                `json:"filename"`
	RowCount int                   `json:"row_count"`
	TotalVnd int64                 `json:"total_vnd"`
	Skipped  []BulkTransferSkipped `json:"skipped"`
	Workbook []byte                `json:"-"`
}

// mbankTransferRow is one beneficiary line of the eMB_BulkPayment sheet.
type mbankTransferRow struct {
	stt           int
	accountNumber string
	accountName   string
	bankBranch    string
	amountVnd     int64
	detail        string
}

// Export builds the MBank workbook for the request window. The window is
// capped at 93 days so a runaway client cannot serialize the whole table.
func (s *BulkTransferService) Export(ctx context.Context, req BulkTransferRequest) (*BulkTransferData, error) {
	loc := clock.DefaultLocation
	from := time.Date(req.FromDate.Year(), req.FromDate.Month(), req.FromDate.Day(), 0, 0, 0, 0, loc)
	to := time.Date(req.ToDate.Year(), req.ToDate.Month(), req.ToDate.Day(), 0, 0, 0, 0, loc)
	if to.Before(from) {
		return nil, fmt.Errorf("khoảng thời gian không hợp lệ: ngày kết thúc trước ngày bắt đầu")
	}
	if to.Sub(from) > 93*24*time.Hour {
		return nil, fmt.Errorf("khoảng thời gian tối đa là 93 ngày")
	}

	filters := domain.NewPendingPaymentTimesheetFilters()
	filters.FromDate = &from
	filters.ToDate = &to
	if len(req.ProjectIDs) > 0 {
		filters.ProjectIDs = req.ProjectIDs
	}
	if len(req.EmployeeIDs) > 0 {
		filters.EmployeeIDs = req.EmployeeIDs
	}
	pending, err := s.timesheets.List(ctx, filters)
	if err != nil {
		return nil, fmt.Errorf("bulk transfer: load timesheets: %w", err)
	}

	amounts := make(map[uint]int64, len(pending))
	empSeen := make(map[uint]struct{}, len(pending))
	empIDs := make([]int64, 0, len(pending))
	for _, ts := range pending {
		if ts.Amount <= 0 {
			continue
		}
		amounts[ts.EmployeeID] += ts.Amount
		if _, seen := empSeen[ts.EmployeeID]; !seen {
			empSeen[ts.EmployeeID] = struct{}{}
			empIDs = append(empIDs, int64(ts.EmployeeID))
		}
	}
	if len(amounts) == 0 {
		return nil, fmt.Errorf("không có dòng công nào chờ thanh toán trong khoảng thời gian đã chọn")
	}

	employees, err := s.employees.GetByIDs(ctx, empIDs)
	if err != nil {
		return nil, fmt.Errorf("bulk transfer: load employees: %w", err)
	}
	empByID := make(map[uint]*domain.Employee, len(employees))
	for _, e := range employees {
		empByID[e.ID] = e
	}

	detail := fmt.Sprintf("CHUYEN LUONG %s-%s", from.Format("02/01"), to.Format("02/01/2006"))
	rows := make([]mbankTransferRow, 0, len(amounts))
	skipped := make([]BulkTransferSkipped, 0)
	for empID, amount := range amounts {
		e := empByID[empID]
		if e == nil {
			skipped = append(skipped, BulkTransferSkipped{EmployeeID: empID, Reason: "missing_employee"})
			continue
		}
		if strings.TrimSpace(e.BankAccountNumber) == "" || e.Bank == nil || strings.TrimSpace(e.Bank.BranchName) == "" {
			skipped = append(skipped, BulkTransferSkipped{EmployeeID: empID, Name: e.Fullname, Reason: "missing_bank_info"})
			continue
		}
		accountName := strings.TrimSpace(e.BankAccountName)
		if accountName == "" {
			accountName = e.Fullname
		}
		rows = append(rows, mbankTransferRow{
			accountNumber: e.BankAccountNumber,
			accountName:   accountName,
			bankBranch:    e.Bank.BranchName,
			amountVnd:     amount,
			detail:        detail,
		})
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].accountName < rows[j].accountName })
	for i := range rows {
		rows[i].stt = i + 1
	}

	if len(rows) == 0 {
		return nil, fmt.Errorf("tất cả %d nhân viên trong khoảng thời gian đều thiếu thông tin ngân hàng", len(skipped))
	}

	workbook, err := buildMBankTransferWorkbook(rows)
	if err != nil {
		return nil, err
	}

	var total int64
	for _, r := range rows {
		total += r.amountVnd
	}
	return &BulkTransferData{
		Filename: bulkTransferFilename(),
		RowCount: len(rows),
		TotalVnd: total,
		Skipped:  skipped,
		Workbook: workbook,
	}, nil
}

// BulkTransferRecipients is the persisted Chuyển lô mailing list: the To
// addresses (used when sending) and the optional CC list.
type BulkTransferRecipients struct {
	Recipients []string `json:"recipients"`
	CC         []string `json:"cc"`
}

// GetRecipients reads the persisted Chuyển lô mailing list. Missing rows
// read as empty lists — recipients are optional until the first save.
func (s *BulkTransferService) GetRecipients(ctx context.Context) (*BulkTransferRecipients, error) {
	recipients, err := readEmailListSetting(ctx, s.settings, s.logger, "chuyen lo", appconfig.SettingKeyChuyenLoEmailRecipients)
	if err != nil {
		return nil, err
	}
	cc, err := readEmailListSetting(ctx, s.settings, s.logger, "chuyen lo", appconfig.SettingKeyChuyenLoEmailCC)
	if err != nil {
		return nil, err
	}
	return &BulkTransferRecipients{Recipients: recipients, CC: cc}, nil
}

// SaveRecipients validates and persists the Chuyển lô mailing list. Both
// lists may be empty (a saved-but-unused list is a legitimate state); every
// supplied entry must be a syntactic email address.
func (s *BulkTransferService) SaveRecipients(ctx context.Context, recipients *BulkTransferRecipients, updatedBy uint) error {
	to := normalizeEmailList(recipients.Recipients)
	cc := normalizeEmailList(recipients.CC)
	for _, address := range append(append([]string{}, to...), cc...) {
		if _, err := domain.ParseEmailAddress(address); err != nil {
			return domain.NewValidationError(fmt.Sprintf("địa chỉ email không hợp lệ: %s", address))
		}
	}
	if err := saveEmailListSetting(ctx, s.settings, "chuyen lo", appconfig.SettingKeyChuyenLoEmailRecipients, to, updatedBy); err != nil {
		return err
	}
	return saveEmailListSetting(ctx, s.settings, "chuyen lo", appconfig.SettingKeyChuyenLoEmailCC, cc, updatedBy)
}

// SendEmail builds the MBank workbook for the payment window and mails it to
// the request's recipients. The body is a two-line summary; the beneficiary
// detail lives only in the attached workbook.
func (s *BulkTransferService) SendEmail(ctx context.Context, req BulkTransferRequest, recipients, cc []string) (string, error) {
	to := normalizeEmailList(recipients)
	if len(to) == 0 {
		return "", domain.NewValidationError("cần ít nhất một địa chỉ người nhận (To)")
	}
	cc = normalizeEmailList(cc)

	data, err := s.Export(ctx, req)
	if err != nil {
		return "", err
	}

	payload := &dto.SendEmailRequest{
		Recipients:  to,
		Cc:          cc,
		Subject:     bulkTransferEmailSubject(req),
		HTMLBody:    renderBulkTransferEmailBody(data, req),
		TextBody:    renderBulkTransferEmailText(data, req),
		Attachments: []dto.AttachmentData{{
			Filename:    data.Filename,
			ContentType: bulkTransferContentType,
			Content:     data.Workbook,
		}},
	}
	return s.email.SendGenericEmail(ctx, payload)
}

// bulkTransferContentType is the MIME type of the MBank workbook, shared by
// the download and the email attachment.
const bulkTransferContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

// bulkTransferFilename names the workbook like the payer labels the bank
// upload: MBank_<day><Mon>.xlsx dated today in the canonical timezone,
// e.g. MBank_10Dec.xlsx.
func bulkTransferFilename() string {
	now := clock.Now()
	return fmt.Sprintf("%s_%d%s.xlsx", pkgConstants.MBankPrefix, now.Day(), now.Format("Jan"))
}

// buildMBankTransferWorkbook opens the bank's static eMB_BulkPayment
// template, replaces its sample rows from row 3 on with the transfer rows and
// fixes the worksheet dimension so readers see exactly the generated range.
func buildMBankTransferWorkbook(rows []mbankTransferRow) ([]byte, error) {
	f, err := excelize.OpenFile(pkgConstants.MBankTemplatePath)
	if err != nil {
		return nil, fmt.Errorf("bulk transfer: open MBank template: %w", err)
	}
	defer func() { _ = f.Close() }()

	sheet := pkgConstants.MBank_SheetName
	// Clear any sample data left in the template from row 3 down.
	for row := 3; ; row++ {
		if v, _ := f.GetCellValue(sheet, fmt.Sprintf("A%d", row)); v == "" {
			break
		}
		for _, col := range []string{"A", "B", "C", "D", "E", "F", "G", "H"} {
			if err := f.SetCellValue(sheet, fmt.Sprintf("%s%d", col, row), ""); err != nil {
				return nil, fmt.Errorf("bulk transfer: clear template row %d: %w", row, err)
			}
		}
	}

	for i, r := range rows {
		row := i + 3
		cells := []struct {
			cell  string
			value any
		}{
			{fmt.Sprintf("A%d", row), r.stt},
			{fmt.Sprintf("B%d", row), r.accountNumber},
			{fmt.Sprintf("C%d", row), r.accountName},
			{fmt.Sprintf("D%d", row), r.bankBranch},
			{fmt.Sprintf("E%d", row), r.amountVnd},
			{fmt.Sprintf("F%d", row), r.detail},
		}
		for _, c := range cells {
			if err := f.SetCellValue(sheet, c.cell, c.value); err != nil {
				return nil, fmt.Errorf("bulk transfer: set %s: %w", c.cell, err)
			}
		}
	}

	// Excelize does not expand the cached <dimension> when writing beyond the
	// template's used range; readers would expose only the template's sample
	// rows without this.
	lastRow := len(rows) + 2
	if lastRow < 2 {
		lastRow = 2
	}
	if err := f.SetSheetDimension(sheet, fmt.Sprintf("A1:F%d", lastRow)); err != nil {
		return nil, fmt.Errorf("bulk transfer: set worksheet dimension: %w", err)
	}

	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("bulk transfer: write workbook: %w", err)
	}
	return buf.Bytes(), nil
}
