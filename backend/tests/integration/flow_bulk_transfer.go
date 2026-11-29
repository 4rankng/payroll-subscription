package main

import (
	"bytes"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"
)

const flowBulkTransfer = "BulkTransfer"

// The Chuyển lô export (POST /payrolls/bulk-transfer-export) hands ketoan the
// MBank eMB_BulkPayment workbook of every approved-but-unpaid timesheet row
// in the picked window, grouped per employee. This flow seeds one pending
// window row for the weekly fixture pair, exports it as ketoan, parses the
// workbook back open and checks the bank row; then it blanks the employee's
// bank info to prove the exclusion path, and restores everything.
func runBulkTransferTests(client *APIClient, data *TestData, reporter *Reporter) {
	reporter.PrintSection("FLOW: Chuyển lô bulk transfer export")

	ketoan, err := loginSaoKeRole(client, saoKeKetoanUser)
	if err != nil {
		reporter.Skip(flowBulkTransfer, "All tests", fmt.Sprintf("ketoan login: %v", err))
		return
	}

	if data.WeeklyProject == nil || data.WeeklyEmployee == nil {
		reporter.Skip(flowBulkTransfer, "All tests", "no fixture project/employee discovered")
		return
	}
	projectID := data.WeeklyProject.ID
	employeeID := data.WeeklyEmployee.ID

	thisMonth := time.Now().Format("2006-01")
	from := thisMonth + "-01"
	to := thisMonth + "-" + fmt.Sprintf("%02d", daysInMonth(time.Now()))

	origBank, origBankName, origBankID := fixtureEmployeeBank(employeeID)
	restoreBank := func() {
		_ = execPayrollSQL(fmt.Sprintf(
			"UPDATE employees SET bank_account_number = '%s', bank_account_name = '%s', bank_id = %s WHERE id = %d",
			origBank, origBankName, origBankID, employeeID))
	}
	restoreBank()
	defer func() {
		restoreBank()
		_ = execPayrollSQL(fmt.Sprintf(
			"DELETE FROM timesheets WHERE project_id = %d AND employee_id = %d AND date = '%s-15'",
			projectID, employeeID, thisMonth))
	}()

	// ── Seed: one approved + pending (unpaid) timesheet mid-window ──────────
	if err := plantPendingTimesheet(projectID, employeeID, thisMonth+"-15"); err != nil {
		reporter.Skip(flowBulkTransfer, "All tests", fmt.Sprintf("plant pending timesheet: %v", err))
		return
	}
	if err := ensureFixtureBank(employeeID); err != nil {
		reporter.Skip(flowBulkTransfer, "All tests", fmt.Sprintf("ensure fixture bank: %v", err))
		return
	}

	// ── Export: ketoan pulls the MBank workbook for the whole month ────────
	reporter.RunTest(flowBulkTransfer, "Export returns MBank workbook with beneficiary row", func() error {
		body, ct, disposition, status, err := postBulkTransferExport(ketoan, from, to, "weekly")
		if err != nil {
			return err
		}
		if status != http.StatusOK {
			return fmt.Errorf("status=%d body=%s", status, truncate(string(body), 300))
		}
		if !strings.Contains(ct, "spreadsheetml") {
			return fmt.Errorf("content type %q is not xlsx", ct)
		}
		if !strings.HasPrefix(disposition, "attachment; filename=MBank_weekly_") {
			return fmt.Errorf("filename does not follow MBank_<cycle>_<uuid>: %q", disposition)
		}
		f, err := excelize.OpenReader(bytes.NewReader(body))
		if err != nil {
			return fmt.Errorf("workbook does not parse: %w", err)
		}
		defer func() { _ = f.Close() }()
		sheet := "eMB_BulkPayment"
		acc, _ := f.GetCellValue(sheet, "B3")
		name, _ := f.GetCellValue(sheet, "C3")
		amount, _ := f.GetCellValue(sheet, "E3")
		bank, _ := f.GetCellValue(sheet, "D3")
		if acc == "" || name == "" {
			return fmt.Errorf("data row 3 carries no beneficiary: B3=%q C3=%q", acc, name)
		}
		if amount == "" {
			return fmt.Errorf("amount cell E3 is empty")
		}
		if bank == "" {
			return fmt.Errorf("bank branch column D3 is empty")
		}
		return nil
	})

	// ── Exclusion path: blank the bank info → the whole window is skipped ──
	reporter.RunTest(flowBulkTransfer, "Window with no bankable employee is refused with the skip reason", func() error {
		if err := execPayrollSQL(fmt.Sprintf(
			"UPDATE employees SET bank_account_number = '', bank_account_name = '', bank_id = NULL WHERE id = %d", employeeID)); err != nil {
			return err
		}
		body, _, _, status, err := postBulkTransferExport(ketoan, from, to, "weekly")
		if err != nil {
			return err
		}
		if status != http.StatusInternalServerError || !strings.Contains(string(body), "thiếu thông tin ngân hàng") {
			return fmt.Errorf("status=%d body=%s", status, truncate(string(body), 300))
		}
		return nil
	})
}

// postBulkTransferExport issues the export request and returns the raw body
// with its content type and attachment filename.
func postBulkTransferExport(client *APIClient, from, to, cycle string) (body []byte, contentType, disposition string, status int, err error) {
	payload := map[string]any{"from_date": from, "to_date": to, "cycle": cycle}
	resp, err := client.doRequest(http.MethodPost, "/api/v1/payrolls/bulk-transfer-export", payload)
	if err != nil {
		return nil, "", "", 0, err
	}
	defer func() { _ = resp.Body.Close() }()
	buf := new(bytes.Buffer)
	_, _ = buf.ReadFrom(resp.Body)
	return buf.Bytes(), resp.Header.Get("Content-Type"), resp.Header.Get("Content-Disposition"), resp.StatusCode, nil
}

// fixtureEmployeeBank reads the fixture employee's current bank capture so
// the flow can restore it (number, name, bank_id — the app requires all
// three, and GetByIDs resolves the branch through bank_id).
func fixtureEmployeeBank(employeeID uint) (account, accountName, bankID string) {
	row, err := queryPayrollScalar(fmt.Sprintf(
		"SELECT CONCAT_WS('|', IFNULL(bank_account_number, ''), IFNULL(bank_account_name, ''), IFNULL(bank_id, '')) FROM employees WHERE id = %d", employeeID))
	if err != nil || row == "" {
		return "", "", "NULL"
	}
	parts := strings.SplitN(row, "|", 3)
	account = parts[0]
	if len(parts) > 1 {
		accountName = parts[1]
	}
	if len(parts) > 2 && parts[2] != "" {
		bankID = parts[2]
	} else {
		bankID = "NULL"
	}
	return account, accountName, bankID
}

// ensureFixtureBank guarantees the fixture employee carries a complete bank
// capture (number + name + Bank row), the shape the employee form always
// writes; the export resolves the branch through the Bank relation.
func ensureFixtureBank(employeeID uint) error {
	current, err := queryPayrollScalar(fmt.Sprintf(
		"SELECT CONCAT(IFNULL(bank_account_number,''), '|', IFNULL(bank_account_name,''), '|', IFNULL(bank_id,'')) FROM employees WHERE id = %d", employeeID))
	if err == nil && current != "" && !strings.Contains(current, "||") && !strings.HasSuffix(current, "|") {
		return nil // complete capture already present
	}
	if err := execPayrollSQL("INSERT INTO banks (branch_name) SELECT 'MBank Bulk Transfer IT' WHERE NOT EXISTS (SELECT 1 FROM banks WHERE branch_name = 'MBank Bulk Transfer IT')"); err != nil {
		return err
	}
	return execPayrollSQL(fmt.Sprintf(
		"UPDATE employees SET bank_account_number = '0123456789', bank_account_name = 'NGUYEN VAN IT', bank_id = (SELECT id FROM banks WHERE branch_name = 'MBank Bulk Transfer IT') WHERE id = %d",
		employeeID))
}

// plantPendingTimesheet inserts an approved but unpaid timesheet row — the
// exact cohort the Chuyển lô export selects.
func plantPendingTimesheet(projectID, employeeID uint, date string) error {
	ref, err := queryPayrollScalar("SELECT CONCAT(payrate_id, ':', created_by) FROM timesheets ORDER BY id LIMIT 1")
	if err != nil {
		return err
	}
	parts := strings.SplitN(ref, ":", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return fmt.Errorf("no reference timesheet to source payrate_id/created_by (got %q)", ref)
	}
	return execPayrollSQL(fmt.Sprintf(
		"INSERT INTO timesheets (project_id, employee_id, payrate_id, date, hours_worked, paytype, payrate, amount, timesheet_status, payment_status, created_by, created_at, updated_at) "+
			"VALUES (%d, %d, %s, '%s', 8.00, 'Cong test', 100000, 750000, 'approved', 'pending', %s, NOW(), NOW())",
		projectID, employeeID, parts[0], date, parts[1]))
}

// daysInMonth returns the last calendar day of t's month.
func daysInMonth(t time.Time) int {
	return time.Date(t.Year(), t.Month()+1, 0, 0, 0, 0, 0, t.Location()).Day()
}
