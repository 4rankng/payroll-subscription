package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"api-server/internal/pkg/clock"

	"github.com/xuri/excelize/v2"
)

const flowBilling = "Billing"

// billingKySummary is the FR-6 per-month table payload of
// GET /billing/dashboard/ky-summary.
type billingKySummary struct {
	Months []struct {
		WorkMonth string           `json:"work_month"`
		Counts    map[string]int64 `json:"counts"`
	} `json:"months"`
	FeePerEmployeePerKyVnd int64 `json:"fee_per_employee_per_ky_vnd"`
}

// billingKyPaidRecords is the GET /billing/ky-paid-records payload.
type billingKyPaidRecords struct {
	Items []struct {
		ID         uint   `json:"id"`
		Cycle      int    `json:"cycle"`
		WorkMonth  string `json:"work_month"`
		EmployeeID uint   `json:"employee_id"`
		ProjectID  uint   `json:"project_id"`
		PaidAmount int64  `json:"paid_amount"`
	} `json:"items"`
	SummaryByCycle map[string]int64 `json:"summary_by_cycle"`
}

// paidSeriesItem is one day×project bucket of GET /billing/dashboard/paid-series.
type paidSeriesItem struct {
	Date          string `json:"date"`
	ProjectID     uint   `json:"project_id"`
	EmployeeCount int64  `json:"employee_count"`
	Amount        int64  `json:"amount"`
}

// paidSeriesResponse wraps the handler's {items: [...]} payload.
type paidSeriesResponse struct {
	Items []paidSeriesItem `json:"items"`
}

func runBillingTests(client *APIClient, data *TestData, reporter *Reporter) {
	reporter.PrintSection("FLOW: PAYSUB Billing (FR-1/FR-6)")

	if data.WeeklyProject == nil || data.WeeklyEmployee == nil {
		reporter.Skip(flowBilling, "All tests", "no fixture project/employee discovered")
		return
	}

	admin := client.WithToken(data.AdminToken)
	projectID := data.WeeklyProject.ID
	employeeID := data.WeeklyEmployee.ID

	now := clock.Now()
	thisMonth := now.Format("2006-01")
	prevMonth := now.AddDate(0, -1, 0).Format("2006-01")
	stamp := fmt.Sprintf("%d", time.Now().UnixNano())

	cleanupBillingFixtures(projectID, employeeID, stamp)

	// ── Seed: paid timesheets in three (month, Kỳ) buckets ─────────────────
	// plantPaidTimesheet writes approved + paid rows — exactly what upload
	// verification produces, so the read model sees a realistic substrate.
	plantDates := []struct{ month, date string }{
		{prevMonth, prevMonth + "-03"}, // Kỳ 1 of the previous work month
		{prevMonth, prevMonth + "-10"}, // Kỳ 2 of the previous work month
		{thisMonth, thisMonth + "-03"}, // Kỳ 1 of the current work month
	}
	for _, pd := range plantDates {
		if err := plantPaidTimesheet(projectID, employeeID, pd.date); err != nil {
			reporter.Skip(flowBilling, "All tests", fmt.Sprintf("plant timesheet %s: %v", pd.date, err))
			cleanupBillingFixtures(projectID, employeeID, stamp)
			return
		}
	}
	// FR-6's paid series buckets by payment_date (fallback paid_at) — the
	// shared planter leaves both NULL, so stamp the payment onto the work date.
	if err := execPayrollSQL(fmt.Sprintf(
		"UPDATE timesheets SET payment_date = date, paid_at = NOW() WHERE project_id = %d AND employee_id = %d AND date IN ('%s','%s','%s')",
		projectID, employeeID, plantDates[0].date, plantDates[1].date, plantDates[2].date)); err != nil {
		reporter.Skip(flowBilling, "All tests", fmt.Sprintf("stamp payment dates: %v", err))
		cleanupBillingFixtures(projectID, employeeID, stamp)
		return
	}

	// Resolve the planted timesheet ids for the employee_pay_cycles FKs.
	tsIDs, err := queryPayrollScalar(fmt.Sprintf(
		"SELECT GROUP_CONCAT(id ORDER BY date) FROM timesheets WHERE project_id = %d AND employee_id = %d AND date IN ('%s','%s','%s')",
		projectID, employeeID, plantDates[0].date, plantDates[1].date, plantDates[2].date))
	if err != nil || len(splitCSV(tsIDs)) != len(plantDates) {
		reporter.Skip(flowBilling, "All tests", fmt.Sprintf("resolve planted timesheets: err=%v ids=%q", err, tsIDs))
		cleanupBillingFixtures(projectID, employeeID, stamp)
		return
	}
	ids := splitCSV(tsIDs)

	uploaderID, err := queryPayrollScalar("SELECT id FROM users ORDER BY id LIMIT 1")
	if err != nil || uploaderID == "" {
		reporter.Skip(flowBilling, "All tests", fmt.Sprintf("resolve uploader user: %v", err))
		cleanupBillingFixtures(projectID, employeeID, stamp)
		return
	}

	// One transfer upload per (month, Kỳ): prev month Kỳ 1+2, this month Kỳ 1.
	uploads := []struct{ month, cycle string }{
		{prevMonth, "1"},
		{prevMonth, "2"},
		{thisMonth, "1"},
	}
	uploadIDs := make([]string, 0, len(uploads))
	for i, up := range uploads {
		if err := execPayrollSQL(fmt.Sprintf(
			"INSERT INTO transfer_uploads (cycle, work_month, file_hash, original_filename, uploaded_by, status, verified_at, created_at, updated_at) "+
				"VALUES (%s, '%s', 'it-billing-%s-%d', 'it-billing-%s-%d.xlsx', %s, 'verified', NOW(), NOW(), NOW())",
			up.cycle, up.month, stamp, i, stamp, i, uploaderID)); err != nil {
			reporter.Skip(flowBilling, "All tests", fmt.Sprintf("plant transfer upload %d: %v", i, err))
			cleanupBillingFixtures(projectID, employeeID, stamp)
			return
		}
		uid, uErr := queryPayrollScalar(fmt.Sprintf(
			"SELECT id FROM transfer_uploads WHERE file_hash = 'it-billing-%s-%d'", stamp, i))
		if uErr != nil || uid == "" {
			reporter.Skip(flowBilling, "All tests", fmt.Sprintf("resolve upload id %d: %v", i, uErr))
			cleanupBillingFixtures(projectID, employeeID, stamp)
			return
		}
		uploadIDs = append(uploadIDs, uid)
	}

	// employee_pay_cycles: one row per planted timesheet (unique per
	// employee + Kỳ + month — COUNT(*) is the distinct-employee count).
	for i, up := range uploads {
		if err := execPayrollSQL(fmt.Sprintf(
			"INSERT INTO employee_pay_cycles (cycle, work_month, employee_id, project_id, timesheet_id, source_upload_id, paid_amount, created_at) "+
				"VALUES (%s, '%s', %d, %d, %s, %s, 800000, NOW())",
			up.cycle, up.month, employeeID, projectID, ids[i], uploadIDs[i])); err != nil {
			reporter.Skip(flowBilling, "All tests", fmt.Sprintf("plant employee_pay_cycles %d: %v", i, err))
			cleanupBillingFixtures(projectID, employeeID, stamp)
			return
		}
	}

	// ── FR-6 (3): per-month per-Kỳ summary + fee ───────────────────────────
	reporter.RunTest(flowBilling, "Ky-summary returns per-Kỳ distinct counts and fee", func() error {
		var summary billingKySummary
		if _, err := admin.GetInto("/api/v1/billing/dashboard/ky-summary?months=3", &summary); err != nil {
			return fmt.Errorf("ky-summary: %w", err)
		}
		if summary.FeePerEmployeePerKyVnd <= 0 {
			return fmt.Errorf("fee_per_employee_per_ky_vnd must be positive, got %d", summary.FeePerEmployeePerKyVnd)
		}
		byMonth := make(map[string]map[string]int64, len(summary.Months))
		for _, m := range summary.Months {
			byMonth[m.WorkMonth] = m.Counts
		}
		prev, ok := byMonth[prevMonth]
		if !ok {
			return fmt.Errorf("ky-summary missing work month %s (payload: %s)", prevMonth, marshal(summary))
		}
		// Shared DB: other flows may add rows for the same months — assert the
		// planted Kỳ buckets are present, not exact totals.
		if prev["1"] < 1 || prev["2"] < 1 {
			return fmt.Errorf("%s counts want Kỳ1>=1 and Kỳ2>=1, got %s", prevMonth, marshal(prev))
		}
		cur, ok := byMonth[thisMonth]
		if !ok || cur["1"] < 1 {
			return fmt.Errorf("%s counts want Kỳ1>=1, got %s (present=%v)", thisMonth, marshal(cur), ok)
		}
		return nil
	})

	// ── FR-1: per-employee-per-Kỳ rows + per-Kỳ summary ────────────────────
	reporter.RunTest(flowBilling, "Ky-paid-records returns rows and per-Kỳ summary", func() error {
		var resp billingKyPaidRecords
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/billing/ky-paid-records?work_month=%s", prevMonth), &resp); err != nil {
			return fmt.Errorf("ky-paid-records: %w", err)
		}
		// Shared DB: scope the assertion to the flow's own planted employee.
		mine := 0
		for _, row := range resp.Items {
			if row.EmployeeID == employeeID {
				mine++
			}
		}
		if mine != 2 {
			return fmt.Errorf("%s wants 2 pay-cycle rows for employee %d, got %d", prevMonth, employeeID, mine)
		}
		return nil
	})

	// ── FR-6 (1)/(2): per-day paid time series ─────────────────────────────
	reporter.RunTest(flowBilling, "Paid-series covers the planted days", func() error {
		from := prevMonth + "-01"
		var resp paidSeriesResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/billing/dashboard/paid-series?from=%s&to=%s", from, today()), &resp); err != nil {
			return fmt.Errorf("paid-series: %w", err)
		}
		totalEmployees := int64(0)
		totalAmount := int64(0)
		for _, row := range resp.Items {
			if row.ProjectID == projectID {
				totalEmployees += row.EmployeeCount
				totalAmount += row.Amount
			}
		}
		if totalEmployees != 3 {
			return fmt.Errorf("paid employees for project %d want 3, got %d", projectID, totalEmployees)
		}
		if totalAmount != 3*800000 {
			return fmt.Errorf("paid amount want %d, got %d", 3*800000, totalAmount)
		}
		return nil
	})

	runUploadRoundTripTests(admin, reporter, projectID, employeeID, thisMonth, stamp)

	cleanupBillingFixtures(projectID, employeeID, stamp)
}

// billingUploadOutcome is the POST /billing/uploads payload.
type billingUploadOutcome struct {
	UploadID   uint64 `json:"upload_id"`
	Status     string `json:"status"`
	Duplicate  bool   `json:"duplicate"`
	RowsTotal  int    `json:"rows_total"`
	RowsOK     int    `json:"rows_ok"`
	RowsFailed int    `json:"rows_failed"`
	Matched    []struct {
		Row            int    `json:"row"`
		AccountNumber  string `json:"account_number"`
		Amount         int64  `json:"amount"`
		TimesheetsPaid int    `json:"timesheets_paid"`
	} `json:"matched"`
	Failures []struct {
		Row           int    `json:"row"`
		AccountNumber string `json:"account_number"`
		Reason        string `json:"reason"`
	} `json:"failures"`
}

// billingUploadRow is one GET /billing/uploads list row.
type billingUploadRow struct {
	ID          uint64  `json:"id"`
	AssetID     *uint64 `json:"asset_id"`
	ParsedRows  int     `json:"parsed_rows"`
	MatchedRows int     `json:"matched_rows"`
}

// buildTransferResultWorkbook renders a one-row transfer result workbook in
// the upload format the parser accepts.
func buildTransferResultWorkbook(cccd, reference string) ([]byte, error) {
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	rows := [][]interface{}{
		{"Họ tên", "CCCD", "Số tiền", "Mã tham chiếu"},
		{"Nguyễn Văn A", cccd, "800000", reference},
	}
	for i, row := range rows {
		if err := f.SetSheetRow(sheet, fmt.Sprintf("A%d", i+1), &row); err != nil {
			return nil, err
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// runUploadRoundTripTests drives POST /billing/uploads end to end (PAYSUB-23
// / PAYSUB-24): verification must persist the parsed/matched row counters,
// keep the original workbook downloadable, and answer an identical re-upload
// with the healed outcome instead of re-processing.
func runUploadRoundTripTests(admin *APIClient, reporter *Reporter, projectID, employeeID uint, thisMonth, stamp string) {
	cccd, err := queryPayrollScalar(fmt.Sprintf("SELECT IFNULL(cccd, '') FROM employees WHERE id = %d", employeeID))
	if err != nil || cccd == "" {
		reporter.Skip(flowBilling, "Upload round-trip tests", fmt.Sprintf("fixture employee has no CCCD (err=%v)", err))
		return
	}
	// One approved + pending timesheet in the Kỳ 2 window (days 8-14).
	pendingDate := thisMonth + "-10"
	if err := plantPaidTimesheet(projectID, employeeID, pendingDate); err != nil {
		reporter.Skip(flowBilling, "Upload round-trip tests", fmt.Sprintf("plant pending timesheet: %v", err))
		return
	}
	if err := execPayrollSQL(fmt.Sprintf(
		"UPDATE timesheets SET payment_status = 'pending', payment_date = NULL, paid_at = NULL WHERE project_id = %d AND employee_id = %d AND date = '%s'",
		projectID, employeeID, pendingDate)); err != nil {
		reporter.Skip(flowBilling, "Upload round-trip tests", fmt.Sprintf("flip timesheet to pending: %v", err))
		return
	}

	filename := fmt.Sprintf("it-billing-%s-api.xlsx", stamp)
	data, err := buildTransferResultWorkbook(cccd, fmt.Sprintf("it-billing-%s-row", stamp))
	if err != nil {
		reporter.Skip(flowBilling, "Upload round-trip tests", fmt.Sprintf("build workbook: %v", err))
		return
	}
	fields := map[string]string{"cycle": "2", "work_month": thisMonth}

	var outcome billingUploadOutcome
	reporter.RunTest(flowBilling, "Upload verification returns the verified outcome", func() error {
		resp, status, err := admin.UploadBytes("/api/v1/billing/uploads", "file", filename, data, fields)
		if err != nil {
			return fmt.Errorf("upload: %w", err)
		}
		if status >= 400 || resp.Status == "error" {
			return fmt.Errorf("upload returned HTTP %d: %s", status, resp.Message)
		}
		if err := json.Unmarshal(resp.Data, &outcome); err != nil {
			return fmt.Errorf("decode upload outcome: %w", err)
		}
		if outcome.Status != "verified" || outcome.Duplicate || outcome.RowsTotal != 1 || outcome.RowsOK != 1 {
			return fmt.Errorf("outcome want verified 1/1 fresh, got %+v", outcome)
		}
		return nil
	})

	var stored billingUploadRow
	reporter.RunTest(flowBilling, "Upload list persists counters and the workbook link", func() error {
		var payload struct {
			Items []billingUploadRow `json:"items"`
		}
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/billing/uploads?work_month=%s&limit=200", thisMonth), &payload); err != nil {
			return fmt.Errorf("list uploads: %w", err)
		}
		for _, row := range payload.Items {
			if row.ID == outcome.UploadID {
				stored = row
				break
			}
		}
		if stored.ID != outcome.UploadID {
			return fmt.Errorf("upload %d missing from list", outcome.UploadID)
		}
		if stored.ParsedRows != 1 || stored.MatchedRows != 1 {
			return fmt.Errorf("counters want parsed 1/matched 1, got %d/%d", stored.ParsedRows, stored.MatchedRows)
		}
		if stored.AssetID == nil {
			return fmt.Errorf("asset_id is null — original workbook was not kept")
		}
		return nil
	})

	reporter.RunTest(flowBilling, "Uploaded workbook is downloadable", func() error {
		if stored.AssetID == nil {
			return fmt.Errorf("no asset to download (previous step failed)")
		}
		bin, _, status, err := admin.DownloadFile("GET", fmt.Sprintf("/api/v1/assets/%d/download", *stored.AssetID), nil)
		if err != nil {
			return fmt.Errorf("download: %w", err)
		}
		if status != http.StatusOK || len(bin) == 0 {
			return fmt.Errorf("download HTTP %d with %d bytes; want 200 with the workbook", status, len(bin))
		}
		return nil
	})

	reporter.RunTest(flowBilling, "Identical re-upload returns the healed outcome", func() error {
		resp, status, err := admin.UploadBytes("/api/v1/billing/uploads", "file", filename, data, fields)
		if err != nil {
			return fmt.Errorf("re-upload: %w", err)
		}
		if status >= 400 || resp.Status == "error" {
			return fmt.Errorf("re-upload returned HTTP %d: %s", status, resp.Message)
		}
		var dup billingUploadOutcome
		if err := json.Unmarshal(resp.Data, &dup); err != nil {
			return fmt.Errorf("decode duplicate outcome: %w", err)
		}
		if !dup.Duplicate || dup.UploadID != outcome.UploadID || dup.RowsTotal != 1 || dup.RowsOK != 1 {
			return fmt.Errorf("duplicate outcome want healed 1/1, got %+v", dup)
		}
		return nil
	})

	// ── PAYSUB-138: MBank "Kết quả giao dịch" statement upload ────────────
	// One Thành công row (matched by account + amount) and one Thất bại row
	// in the same file: matched row marks Kỳ 3 pending timesheet paid +
	// records transfer_uploads & employee_pay_cycles; failed bank row is
	// reported in failures and never blocks the valid row.
	reporter.RunTest(flowBilling, "MBank statement upload reconciles Thành công row and rejects Thất bại row", func() error {
		origAcc, origName, origBankID := fixtureEmployeeBank(employeeID)
		defer func() {
			_ = execPayrollSQL(fmt.Sprintf(
				"UPDATE employees SET bank_account_number = '%s', bank_account_name = '%s', bank_id = %s WHERE id = %d",
				origAcc, origName, origBankID, employeeID))
		}()
		if err := ensureFixtureBank(employeeID); err != nil {
			return fmt.Errorf("ensure fixture bank: %w", err)
		}
		acc, _, _ := fixtureEmployeeBank(employeeID)
		if acc == "" {
			return fmt.Errorf("fixture employee still has empty bank_account_number")
		}

		ky3Date := thisMonth + "-16"
		if err := plantPaidTimesheet(projectID, employeeID, ky3Date); err != nil {
			return fmt.Errorf("plant ky3 timesheet: %w", err)
		}
		if err := execPayrollSQL(fmt.Sprintf(
			"UPDATE timesheets SET payment_status = 'pending', payment_date = NULL, paid_at = NULL WHERE project_id = %d AND employee_id = %d AND date = '%s'",
			projectID, employeeID, ky3Date)); err != nil {
			return fmt.Errorf("flip ky3 timesheet to pending: %w", err)
		}

		mbankBytes, err := buildMBankStatementWorkbook(acc, fmt.Sprintf("CL-%s", stamp))
		if err != nil {
			return fmt.Errorf("build mbank workbook: %w", err)
		}
		mbankName := fmt.Sprintf("it-billing-%s-mbank.xlsx", stamp)
		resp, status, err := admin.UploadBytes("/api/v1/billing/uploads", "file", mbankName, mbankBytes, map[string]string{
			"cycle":      "3",
			"work_month": thisMonth,
		})
		if err != nil {
			return fmt.Errorf("upload mbank: %w", err)
		}
		if status >= 400 || resp.Status == "error" {
			return fmt.Errorf("upload mbank HTTP %d: %s", status, resp.Message)
		}
		var mbankOut billingUploadOutcome
		if err := json.Unmarshal(resp.Data, &mbankOut); err != nil {
			return fmt.Errorf("decode mbank outcome: %w", err)
		}
		if mbankOut.Status != "verified" || mbankOut.RowsTotal != 2 || mbankOut.RowsOK != 1 || mbankOut.RowsFailed != 1 {
			return fmt.Errorf("mbank outcome want verified 2/1/1, got %+v", mbankOut)
		}
		if len(mbankOut.Matched) != 1 || mbankOut.Matched[0].AccountNumber != acc || mbankOut.Matched[0].Amount != 800000 {
			return fmt.Errorf("mbank matched = %+v, want 1 row for %s @ 800000", mbankOut.Matched, acc)
		}
		if len(mbankOut.Failures) != 1 {
			return fmt.Errorf("mbank failures = %+v, want 1 failed bank row", mbankOut.Failures)
		}
		payState, err := queryPayrollScalar(fmt.Sprintf(
			"SELECT CONCAT_WS('|', payment_status, CASE WHEN paid_at IS NULL THEN 'null' ELSE 'set' END) FROM timesheets WHERE project_id = %d AND employee_id = %d AND date = '%s' LIMIT 1",
			projectID, employeeID, ky3Date))
		if err != nil || payState != "paid|set" {
			return fmt.Errorf("ky3 timesheet state = %q (err=%v), want paid|set", payState, err)
		}
		return nil
	})
}

// buildMBankStatementWorkbook renders an MBank "Kết quả giao dịch" statement
// with a banner block, one Thành công row for acc @ 800000.0, and one Thất
// bại row.
func buildMBankStatementWorkbook(acc, ref string) ([]byte, error) {
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	rows := [][]interface{}{
		{"NGÂN HÀNG TMCP QUÂN ĐỘI"},
		{"THÔNG TIN CHI TIẾT GIAO DỊCH LÔ"},
		{"(Detailed Statement of Bulk Transfer)"},
		{"STT", "Số Tài khoản(A/C No.)", "Tên người thụ hưởng(Beneficiary)", "Ngân hàng thụ hưởng", "Số tiền(Amount)", "Chi tiết thanh toán(Payment Detail)", "Trạng thái giao dịch(Status)", "Bút toán tài khoản phụ"},
		{float64(1), acc, "NGUYEN VAN IT", "MB", "800000.0", ref, "Thành công", "FT9001"},
		{float64(2), "9999000011", "FAILED USER", "MB", "500000.0", ref + "-F", "Thất bại", "Sai số tài khoản"},
	}
	for i, row := range rows {
		if err := f.SetSheetRow(sheet, fmt.Sprintf("A%d", i+1), &row); err != nil {
			return nil, err
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
// cleanupBillingFixtures removes this flow's planted rows (idempotent across
// runs — the file_hash/original_filename stamp scopes the delete).
func cleanupBillingFixtures(projectID, employeeID uint, stamp string) {
	_ = execPayrollSQL(fmt.Sprintf(
		"DELETE FROM employee_pay_cycles WHERE source_upload_id IN (SELECT id FROM transfer_uploads WHERE original_filename LIKE 'it-billing-%s%%')",
		stamp))
	_ = execPayrollSQL(fmt.Sprintf(
		"DELETE FROM transfer_uploads WHERE original_filename LIKE 'it-billing-%s%%'", stamp))
	_ = deleteTimesheetsForPair(projectID, employeeID)
}

func splitCSV(s string) []string {
	out := []string{}
	cur := ""
	for _, r := range s {
		if r == ',' {
			out = append(out, cur)
			cur = ""
			continue
		}
		cur += string(r)
	}
	if cur != "" {
		out = append(out, cur)
	}
	return out
}

func marshal(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprintf("%+v", v)
	}
	return string(b)
}
