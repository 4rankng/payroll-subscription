package billing

import (
	"context"
	"encoding/json"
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
)

// SaoKeService builds the per-Kỳ customer-payment statement (sao kê, PRD
// §5.8/§6.2): the Excel export, the statement email with the workbook
// attached, and the persisted recipient list. A statement covers one work
// month; each project contributes the paid timesheets inside its own
// configured kỳ lương window (salary_period_from/to; calendar month when
// unconfigured).
type SaoKeService struct {
	timesheets domain.TimesheetRepository
	employees  domain.EmployeeRepository
	projects   domain.ProjectRepository
	settings   *appconfig.SettingsService
	email      *notification.EmailService
	logger     *slog.Logger
}

func NewSaoKeService(
	timesheets domain.TimesheetRepository,
	employees domain.EmployeeRepository,
	projects domain.ProjectRepository,
	settings *appconfig.SettingsService,
	email *notification.EmailService,
	logger *slog.Logger,
) *SaoKeService {
	if logger == nil {
		logger = slog.Default()
	}
	return &SaoKeService{
		timesheets: timesheets,
		employees:  employees,
		projects:   projects,
		settings:   settings,
		email:      email,
		logger:     logger,
	}
}

// ParseSaoKeWorkMonth parses the YYYY-MM work_month request parameter,
// defaulting to the current month in the canonical timezone when empty.
func ParseSaoKeWorkMonth(raw string) (time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		now := clock.Now()
		return time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, clock.DefaultLocation), nil
	}
	parsed, err := time.ParseInLocation("2006-01", trimmed, clock.DefaultLocation)
	if err != nil {
		return time.Time{}, fmt.Errorf("work_month phải có dạng YYYY-MM")
	}
	return parsed, nil
}

// saoKeCalendarWindow is the calendar-month window of monthStart's month:
// day 1 through the month's last day end-of-day, HCM timezone.
func saoKeCalendarWindow(monthStart time.Time) (time.Time, time.Time) {
	monthEnd := monthStart.AddDate(0, 1, -1)
	return monthStart, time.Date(monthEnd.Year(), monthEnd.Month(), monthEnd.Day(), 23, 59, 59, 999999999, clock.DefaultLocation)
}

// clampSaoKeDay resolves day inside monthStart's month, clamped to the
// month's length (day 31 lands on the 30th in April).
func clampSaoKeDay(monthStart time.Time, day int) int {
	last := monthStart.AddDate(0, 1, -1).Day()
	if day > last {
		return last
	}
	if day < 1 {
		return 1
	}
	return day
}

// ProjectSalaryWindow resolves p's kỳ lương window inside the month of
// workMonthStart (any instant inside the month works). The configured
// salary_period_to picks the end day of the month (clamped to the month's
// length, end-of-day); salary_period_from picks the start day — of the
// previous month when from > to crosses the month boundary (21 → 20 reads
// as the 21st of the previous month through the 20th). Unconfigured
// projects get the calendar month.
func ProjectSalaryWindow(p *domain.Project, workMonthStart time.Time) (time.Time, time.Time) {
	monthStart := time.Date(workMonthStart.Year(), workMonthStart.Month(), 1, 0, 0, 0, 0, clock.DefaultLocation)

	toDay := monthStart.AddDate(0, 1, -1).Day()
	if p != nil && p.SalaryPeriodTo != nil {
		toDay = clampSaoKeDay(monthStart, *p.SalaryPeriodTo)
	}
	to := time.Date(monthStart.Year(), monthStart.Month(), toDay, 23, 59, 59, 999999999, clock.DefaultLocation)

	fromMonth, fromDay := monthStart, 1
	if p != nil && p.SalaryPeriodFrom != nil {
		if p.SalaryPeriodTo != nil && *p.SalaryPeriodFrom > *p.SalaryPeriodTo {
			fromMonth = monthStart.AddDate(0, -1, 0)
		}
		fromDay = clampSaoKeDay(fromMonth, *p.SalaryPeriodFrom)
	}
	from := time.Date(fromMonth.Year(), fromMonth.Month(), fromDay, 0, 0, 0, 0, clock.DefaultLocation)
	return from, to
}

// SaoKeRow is one customer-paid timesheet rendered on the statement.
type SaoKeRow struct {
	TimesheetID  uint
	EmployeeID   uint
	EmployeeName string
	CCCD         string
	ProjectID    uint
	ProjectName  string
	Amount       int64
	PaymentDate  string // dd/mm/yyyy, empty when only paid_at carried the date
}

// SaoKeProjectGroup is one project's slice of the statement: its rows plus
// the derived employee count, total, and the kỳ lương window the project's
// own configuration resolved for the statement month.
type SaoKeProjectGroup struct {
	ProjectID     uint
	ProjectName   string
	WindowFrom    string // dd/mm/yyyy, inclusive
	WindowTo      string // dd/mm/yyyy, inclusive
	EmployeeCount int
	Total         int64
	Rows          []SaoKeRow
	// Payments collapses Rows into one row per (employee, payment date), the
	// layout the approved statement template uses for CHI TIẾT GIAO DỊCH.
	Payments []SaoKePaymentRow
	// TimesheetRows is the per-timesheet detail behind those payments, the
	// CHI TIẾT CHẤM CÔNG section of the template.
	TimesheetRows []SaoKeTimesheetRow
}

// KyLabel renders the project's kỳ lương window the way the workbook
// heading and email body repeat it, e.g. "Kỳ lương 21/10/2026 – 20/11/2026".
func (g SaoKeProjectGroup) KyLabel() string {
	return fmt.Sprintf("Kỳ lương %s – %s", g.WindowFrom, g.WindowTo)
}

// SaoKePaymentRow is one aggregated payment line: all of one employee's
// timesheets paid on the same date render as a single row.
type SaoKePaymentRow struct {
	EmployeeID   uint
	EmployeeName string
	CCCD         string
	ProjectName  string
	Amount       int64
	PaymentDate  string // dd/mm/yyyy; empty when only paid_at carried the date
}

// SaoKeTimesheetRow is one paid timesheet backing the statement.
type SaoKeTimesheetRow struct {
	TimesheetID  uint
	EmployeeName string
	WorkDate     string // dd/mm/yyyy
	Position     string // project assignment position; default "phổ thông"
	DayType      string // day type the row's paytype was priced under; calendar fallback for legacy rows
	Shift        string // timesheet paytype label (e.g. shift window, "tăng ca")
	Hours        float64
	Amount       int64
}

// SaoKeData is the full statement payload for one work month; every group
// carries the project's own kỳ lương window inside that month.
type SaoKeData struct {
	WorkMonth    string // YYYY-MM; the month whose kỳ lương the statement names
	Rows         []SaoKeRow
	Groups       []SaoKeProjectGroup
	Total        int64
	TimesheetIDs []uint
}

// saoKeMonthLabel renders the "YYYY-MM" work month as "MM/YYYY" for
// subjects and headings.
func saoKeMonthLabel(workMonth string) string {
	parts := strings.Split(workMonth, "-")
	if len(parts) != 2 {
		return workMonth
	}
	return parts[1] + "/" + parts[0]
}

// saoKeDayType reports the day type the timesheet was actually priced under:
// the paytype path's own day segment ({position}.{dayType}.{hourType}).
// Imported rows carry the bucket the BCC file's shift-code row declared, so
// a Supra Saturday worked under an "NT" column prints "ngày thường" instead
// of the calendar's "ngày nghỉ". Rows whose paytype has no day segment
// (freeform shift labels on manually created rows) keep the calendar rule.
func saoKeDayType(ts *domain.Timesheet) string {
	parts := strings.Split(ts.PayType, ".")
	if len(parts) >= 2 {
		if dt := strings.TrimSpace(parts[len(parts)-2]); dt != "" {
			return dt
		}
	}
	if wd := ts.Date.In(clock.DefaultLocation).Weekday(); wd == time.Saturday || wd == time.Sunday {
		return "ngày nghỉ"
	}
	return "ngày thường"
}

// saoKePaidDate is the date a paid timesheet settled on: payment_date,
// falling back to paid_at — the same precedence the paid-range query and the
// paid-series aggregation use. Nil when neither date is set.
func saoKePaidDate(ts *domain.Timesheet) *time.Time {
	source := ts.PaymentDate
	if source == nil || source.IsZero() {
		source = ts.PaidAt
	}
	if source == nil || source.IsZero() {
		return nil
	}
	day := time.Date(source.Year(), source.Month(), source.Day(), 0, 0, 0, 0, clock.DefaultLocation)
	return &day
}

// Collect loads every project's paid timesheets inside that project's own
// kỳ lương window for workMonth and groups them per project for the
// statement sheets. A timesheet joins the statement through its paid date
// (payment_date, falling back to paid_at); paid dates outside the project's
// window belong to another month's statement.
func (s *SaoKeService) Collect(ctx context.Context, workMonth time.Time) (*SaoKeData, error) {
	monthStart := time.Date(workMonth.Year(), workMonth.Month(), 1, 0, 0, 0, 0, clock.DefaultLocation)
	data := &SaoKeData{WorkMonth: monthStart.Format("2006-01")}

	projects, err := s.projects.List(ctx, domain.ProjectFilters{})
	if err != nil {
		return nil, fmt.Errorf("sao ke: load projects: %w", err)
	}
	type saoKeWindow struct {
		from, to time.Time
	}
	windows := make(map[uint]saoKeWindow, len(projects))
	projectNames := make(map[uint]string, len(projects))
	var unionFrom, unionTo time.Time
	for _, p := range projects {
		if p == nil {
			continue
		}
		from, to := ProjectSalaryWindow(p, monthStart)
		windows[p.ID] = saoKeWindow{from: from, to: to}
		switch {
		case p.Name != "":
			projectNames[p.ID] = p.Name
		case p.Code != "":
			projectNames[p.ID] = p.Code
		}
		if unionFrom.IsZero() || from.Before(unionFrom) {
			unionFrom = from
		}
		if unionTo.IsZero() || to.After(unionTo) {
			unionTo = to
		}
	}
	// Deleted projects keep the calendar-month default so their rows stay on
	// the statement (rendered as "(dự án đã xoá)").
	saoKeProjectWindow := func(id uint) saoKeWindow {
		if w, ok := windows[id]; ok {
			return w
		}
		calFrom, calTo := saoKeCalendarWindow(monthStart)
		return saoKeWindow{from: calFrom, to: calTo}
	}

	// One range query over the union of every project's window; the filter
	// below trims each timesheet to its own project's window.
	var paid []*domain.Timesheet
	if !unionFrom.IsZero() {
		if err := s.timesheets.GetPaidTimesheetsInDateRange(ctx, unionFrom, unionTo, &paid); err != nil {
			return nil, fmt.Errorf("sao ke: load paid timesheets: %w", err)
		}
	}
	paidInWindow := make([]*domain.Timesheet, 0, len(paid))
	for _, ts := range paid {
		paidDate := saoKePaidDate(ts)
		if paidDate == nil {
			continue
		}
		w := saoKeProjectWindow(ts.ProjectID)
		if paidDate.Before(w.from) || paidDate.After(w.to) {
			continue
		}
		paidInWindow = append(paidInWindow, ts)
	}
	if len(paidInWindow) == 0 {
		return data, nil
	}

	// Employee identities (name, CCCD) for the per-project sheets.
	employeeIDs := make([]int64, 0, len(paidInWindow))
	seenEmployees := make(map[uint]struct{}, len(paidInWindow))
	for _, ts := range paidInWindow {
		if _, ok := seenEmployees[ts.EmployeeID]; ok {
			continue
		}
		seenEmployees[ts.EmployeeID] = struct{}{}
		employeeIDs = append(employeeIDs, int64(ts.EmployeeID))
	}
	names := make(map[uint]string, len(employeeIDs))
	cccds := make(map[uint]string, len(employeeIDs))
	if len(employeeIDs) > 0 {
		employees, err := s.employees.GetByIDs(ctx, employeeIDs)
		if err != nil {
			return nil, fmt.Errorf("sao ke: load employees: %w", err)
		}
		for _, e := range employees {
			names[e.ID] = e.Fullname
			cccds[e.ID] = e.CCCD
		}
	}

	// Positions per (project, employee) assignment for the timesheet detail
	// section; missing assignments fall back to the schema default.
	pairs := make([]domain.ProjectEmployeePair, 0, len(paidInWindow))
	seenPairs := make(map[domain.ProjectEmployeePair]struct{}, len(paidInWindow))
	for _, ts := range paidInWindow {
		pair := domain.ProjectEmployeePair{ProjectID: ts.ProjectID, EmployeeID: ts.EmployeeID}
		if _, ok := seenPairs[pair]; ok {
			continue
		}
		seenPairs[pair] = struct{}{}
		pairs = append(pairs, pair)
	}
	positions, err := s.employees.GetPositionsByProjectEmployee(ctx, pairs)
	if err != nil {
		return nil, fmt.Errorf("sao ke: load positions: %w", err)
	}

	data.Rows = make([]SaoKeRow, 0, len(paidInWindow))
	groups := make(map[uint]*SaoKeProjectGroup, len(windows))
	projectIDs := make([]uint, 0, len(windows))
	for _, ts := range paidInWindow {
		paymentDate := ""
		if ts.PaymentDate != nil && !ts.PaymentDate.IsZero() {
			paymentDate = ts.PaymentDate.Format("02/01/2006")
		}
		projectName := projectNames[ts.ProjectID]
		if projectName == "" {
			projectName = "(dự án đã xoá)"
		}
		row := SaoKeRow{
			TimesheetID:  ts.ID,
			EmployeeID:   ts.EmployeeID,
			EmployeeName: names[ts.EmployeeID],
			CCCD:         cccds[ts.EmployeeID],
			ProjectID:    ts.ProjectID,
			ProjectName:  projectName,
			Amount:       ts.PaidAmount,
			PaymentDate:  paymentDate,
		}
		if row.Amount == 0 {
			row.Amount = ts.Amount
		}
		data.Rows = append(data.Rows, row)
		data.TimesheetIDs = append(data.TimesheetIDs, ts.ID)
		data.Total += row.Amount

		dayType := saoKeDayType(ts)
		position := positions[domain.ProjectEmployeePair{ProjectID: ts.ProjectID, EmployeeID: ts.EmployeeID}]
		if position == "" {
			position = "phổ thông"
		}

		group, ok := groups[ts.ProjectID]
		if !ok {
			w := saoKeProjectWindow(ts.ProjectID)
			group = &SaoKeProjectGroup{
				ProjectID:   ts.ProjectID,
				ProjectName: projectName,
				WindowFrom:  w.from.Format("02/01/2006"),
				WindowTo:    w.to.Format("02/01/2006"),
			}
			groups[ts.ProjectID] = group
			projectIDs = append(projectIDs, ts.ProjectID)
		}
		group.Rows = append(group.Rows, row)
		group.Total += row.Amount
		group.TimesheetRows = append(group.TimesheetRows, SaoKeTimesheetRow{
			TimesheetID:  ts.ID,
			EmployeeName: row.EmployeeName,
			WorkDate:     ts.Date.Format("02/01/2006"),
			Position:     position,
			DayType:      dayType,
			Shift:        ts.PayType,
			Hours:        ts.HoursWorked,
			Amount:       row.Amount,
		})
	}

	// Deterministic order: projects by id, rows by employee then timesheet.
	sort.Slice(projectIDs, func(i, j int) bool { return projectIDs[i] < projectIDs[j] })
	for _, id := range projectIDs {
		if group, ok := groups[id]; ok {
			sortSaoKeRows(group.Rows)
			distinct := make(map[uint]struct{}, len(group.Rows))
			for _, row := range group.Rows {
				distinct[row.EmployeeID] = struct{}{}
			}
			group.EmployeeCount = len(distinct)
			group.Payments = aggregateSaoKePayments(group.Rows)
			sortSaoKeTimesheetRows(group.TimesheetRows)
			data.Groups = append(data.Groups, *group)
		}
	}
	sortSaoKeRows(data.Rows)
	return data, nil
}

// aggregateSaoKePayments collapses per-timesheet rows into one row per
// (employee, payment date), summing amounts; the order is employee name,
// then payment date (blank dates first), then employee id.
func aggregateSaoKePayments(rows []SaoKeRow) []SaoKePaymentRow {
	type paymentKey struct {
		employeeID  uint
		paymentDate string
	}
	index := make(map[paymentKey]int, len(rows))
	out := make([]SaoKePaymentRow, 0, len(rows))
	for _, r := range rows {
		k := paymentKey{r.EmployeeID, r.PaymentDate}
		if i, ok := index[k]; ok {
			out[i].Amount += r.Amount
			continue
		}
		index[k] = len(out)
		out = append(out, SaoKePaymentRow{
			EmployeeID:   r.EmployeeID,
			EmployeeName: r.EmployeeName,
			CCCD:         r.CCCD,
			ProjectName:  r.ProjectName,
			Amount:       r.Amount,
			PaymentDate:  r.PaymentDate,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].EmployeeName != out[j].EmployeeName {
			return out[i].EmployeeName < out[j].EmployeeName
		}
		ki, kj := saoKeDateSortKey(out[i].PaymentDate), saoKeDateSortKey(out[j].PaymentDate)
		if ki != kj {
			return ki < kj
		}
		return out[i].EmployeeID < out[j].EmployeeID
	})
	return out
}

// sortSaoKeTimesheetRows orders the detail rows by employee name, then work
// date, then timesheet id.
func sortSaoKeTimesheetRows(rows []SaoKeTimesheetRow) {
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].EmployeeName != rows[j].EmployeeName {
			return rows[i].EmployeeName < rows[j].EmployeeName
		}
		ki, kj := saoKeDateSortKey(rows[i].WorkDate), saoKeDateSortKey(rows[j].WorkDate)
		if ki != kj {
			return ki < kj
		}
		return rows[i].TimesheetID < rows[j].TimesheetID
	})
}

// saoKeDateSortKey converts a dd/mm/yyyy display date into a lexicographically
// sortable yyyymmdd key; blank or malformed dates sort first.
func saoKeDateSortKey(ddmmyyyy string) string {
	if ddmmyyyy == "" {
		return ""
	}
	parts := strings.Split(ddmmyyyy, "/")
	if len(parts) != 3 {
		return ddmmyyyy
	}
	return parts[2] + parts[1] + parts[0]
}

func sortSaoKeRows(rows []SaoKeRow) {
	for i := 1; i < len(rows); i++ {
		for j := i; j > 0; j-- {
			a, b := rows[j-1], rows[j]
			if a.EmployeeName < b.EmployeeName ||
				(a.EmployeeName == b.EmployeeName && a.TimesheetID < b.TimesheetID) {
				break
			}
			rows[j-1], rows[j] = rows[j], rows[j-1]
		}
	}
}

// SaoKeRecipients is the persisted statement-mailing list: the To addresses
// (used when sending) and the optional CC list.
type SaoKeRecipients struct {
	Recipients []string `json:"recipients"`
	CC         []string `json:"cc"`
}

// GetRecipients reads the persisted statement recipients. Missing rows read
// as empty lists — recipients are optional until the first save.
func (s *SaoKeService) GetRecipients(ctx context.Context) (*SaoKeRecipients, error) {
	recipients, err := readEmailListSetting(ctx, s.settings, s.logger, "sao ke", appconfig.SettingKeySaoKeEmailRecipients)
	if err != nil {
		return nil, err
	}
	cc, err := readEmailListSetting(ctx, s.settings, s.logger, "sao ke", appconfig.SettingKeySaoKeEmailCC)
	if err != nil {
		return nil, err
	}
	return &SaoKeRecipients{Recipients: recipients, CC: cc}, nil
}

// readEmailListSetting reads one JSON array-of-addresses setting shared by
// the sao kê and Chuyển lô mailing lists. Missing or unparsable rows read
// as empty lists — recipients are optional until the first save.
func readEmailListSetting(ctx context.Context, settings *appconfig.SettingsService, logger *slog.Logger, label, key string) ([]string, error) {
	setting, err := settings.GetSettingByKeyAuthoritative(ctx, key)
	if err != nil {
		if domain.IsNotFoundError(err) {
			return []string{}, nil
		}
		return nil, fmt.Errorf("%s: read recipients setting %s: %w", label, key, err)
	}
	if setting.Value == nil || strings.TrimSpace(*setting.Value) == "" {
		return []string{}, nil
	}
	var addresses []string
	if err := json.Unmarshal([]byte(*setting.Value), &addresses); err != nil {
		logger.Warn(label+": unparsable recipients setting", "key", key, "error", err)
		return []string{}, nil
	}
	return addresses, nil
}

// SaveRecipients validates and persists the statement mailing list. Both
// lists may be empty (a saved-but-unused list is a legitimate state); every
// supplied entry must be a syntactic email address.
func (s *SaoKeService) SaveRecipients(ctx context.Context, recipients *SaoKeRecipients, updatedBy uint) error {
	to := normalizeEmailList(recipients.Recipients)
	cc := normalizeEmailList(recipients.CC)
	for _, address := range append(append([]string{}, to...), cc...) {
		if _, err := domain.ParseEmailAddress(address); err != nil {
			return domain.NewValidationError(fmt.Sprintf("địa chỉ email không hợp lệ: %s", address))
		}
	}
	if err := s.saveRecipientsKey(ctx, appconfig.SettingKeySaoKeEmailRecipients, to, updatedBy); err != nil {
		return err
	}
	return s.saveRecipientsKey(ctx, appconfig.SettingKeySaoKeEmailCC, cc, updatedBy)
}

func normalizeEmailList(values []string) []string {
	out := make([]string, 0, len(values))
	for _, raw := range values {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		out = append(out, trimmed)
	}
	return out
}

func (s *SaoKeService) saveRecipientsKey(ctx context.Context, key string, addresses []string, updatedBy uint) error {
	return saveEmailListSetting(ctx, s.settings, "sao ke", key, addresses, updatedBy)
}

// saveEmailListSetting upserts one JSON array-of-addresses setting, the
// storage behind both billing mailing lists (sao kê and Chuyển lô).
func saveEmailListSetting(ctx context.Context, settings *appconfig.SettingsService, label, key string, addresses []string, updatedBy uint) error {
	encoded, err := json.Marshal(addresses)
	if err != nil {
		return fmt.Errorf("%s: encode recipients %s: %w", label, key, err)
	}
	value := string(encoded)
	existing, err := settings.GetSettingByKeyAuthoritative(ctx, key)
	if err != nil {
		if domain.IsNotFoundError(err) {
			_, createErr := settings.CreateSetting(ctx, &domain.Settings{
				Key:       key,
				Value:     &value,
				ValueType: domain.ValueTypeJSON,
			}, updatedBy)
			if createErr != nil {
				return fmt.Errorf("%s: create recipients setting %s: %w", label, key, createErr)
			}
			return nil
		}
		return fmt.Errorf("%s: load recipients setting %s: %w", label, key, err)
	}
	if _, err := settings.UpdateSetting(ctx, existing.ID, map[string]any{
		"value":      value,
		"value_type": string(domain.ValueTypeJSON),
	}, updatedBy); err != nil {
		return fmt.Errorf("%s: update recipients setting %s: %w", label, key, err)
	}
	return nil
}

// SendEmail builds the statement workbook for the work month and mails it to
// the request's recipients. The body is only the transaction-detail table
// plus a pointer to the attached workbook.
func (s *SaoKeService) SendEmail(ctx context.Context, workMonth time.Time, recipients, cc []string) (string, error) {
	to := normalizeEmailList(recipients)
	if len(to) == 0 {
		return "", domain.NewValidationError("cần ít nhất một địa chỉ người nhận (To)")
	}
	cc = normalizeEmailList(cc)

	data, err := s.Collect(ctx, workMonth)
	if err != nil {
		return "", err
	}
	workbook, filename, err := renderSaoKeWorkbook(data)
	if err != nil {
		return "", err
	}

	payload := &dto.SendEmailRequest{
		Recipients: to,
		Cc:         cc,
		Subject:    fmt.Sprintf("Sao kê thanh toán lương – Kỳ lương tháng %s", saoKeMonthLabel(data.WorkMonth)),
		HTMLBody:   renderSaoKeEmailBody(data),
		Attachments: []dto.AttachmentData{{
			Filename:    filename,
			ContentType: saoKeContentType,
			Content:     workbook,
		}},
	}
	return s.email.SendGenericEmail(ctx, payload)
}

// Export renders the statement workbook bytes and its download filename
// sao_ke_tt_<MM-YYYY>.xlsx. The returned data carries the row count for
// the export audit event.
func (s *SaoKeService) Export(ctx context.Context, workMonth time.Time) (*SaoKeData, []byte, string, error) {
	data, err := s.Collect(ctx, workMonth)
	if err != nil {
		return nil, nil, "", err
	}
	workbook, filename, err := renderSaoKeWorkbook(data)
	if err != nil {
		return nil, nil, "", err
	}
	return data, workbook, filename, nil
}
