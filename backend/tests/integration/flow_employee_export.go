package main

import (
	"bytes"
	"fmt"
	"strings"

	"github.com/xuri/excelize/v2"
)

const flowEmployeeExport = "EmployeeExcelExport"

// runEmployeeExportTests proves the employee workbook contract fixed in
// PAYSUB-47: every row lines up with the 13 headers (Địa chỉ carries the
// address, not project names) and the "Chưa phân công" selection
// (include_unassigned) exports employees without any project assignment
// instead of silently dropping them.
func runEmployeeExportTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: Employee Excel Export")

	admin := client.WithToken(data.AdminToken)
	prefix := cfg.UniquePrefix()

	var projectID uint
	var assignedEmpID, unassignedEmpID uint
	assignedCCCD := prefix + "CCCDA"
	unassignedCCCD := prefix + "CCCDB"

	defer func() {
		if assignedEmpID != 0 {
			_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/employees/%d", assignedEmpID))
		}
		if unassignedEmpID != 0 {
			_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/employees/%d", unassignedEmpID))
		}
		if projectID != 0 {
			_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/projects/%d", projectID))
		}
	}()

	// Setup: one project, one employee assigned to it and one employee with
	// no project at all.
	reporter.RunTest(flowEmployeeExport, "Setup: project plus assigned and unassigned employees", func() error {
		var project ProjectResponse
		if _, err := admin.PostInto("/api/v1/projects", CreateProjectRequest{
			ClientName: prefix + " Client",
			Name:       prefix + " Project",
			Code:       prefix,
		}, &project); err != nil {
			return fmt.Errorf("create project: %w", err)
		}
		projectID = project.ID

		var assigned EmployeeResponse
		if _, err := admin.PostInto("/api/v1/employees", CreateEmployeeRequest{
			Fullname:    prefix + " Assigned",
			CCCD:        assignedCCCD,
			Address:     "Dia chi QA47 assigned",
			Mobile:      uniqueMobile(),
			DateOfBirth: "1990-01-02",
		}, &assigned); err != nil {
			return fmt.Errorf("create assigned employee: %w", err)
		}
		assignedEmpID = assigned.ID

		var unassigned EmployeeResponse
		if _, err := admin.PostInto("/api/v1/employees", CreateEmployeeRequest{
			Fullname:    prefix + " Unassigned",
			CCCD:        unassignedCCCD,
			Address:     "Dia chi QA47 unassigned",
			Mobile:      uniqueMobile(),
			DateOfBirth: "1992-03-04",
		}, &unassigned); err != nil {
			return fmt.Errorf("create unassigned employee: %w", err)
		}
		unassignedEmpID = unassigned.ID

		req := []map[string]any{
			{"employee_id": assigned.ID, "position": "Phổ thông", "start_date": "2026-05-01"},
		}
		var rows []ProjectEmployeeResponse
		if _, err := admin.PostInto(fmt.Sprintf("/api/v1/projects/%d/employees", projectID), req, &rows); err != nil {
			return fmt.Errorf("assign employee: %w", err)
		}
		return nil
	})

	// Column contract: the 13 headers in order and each cell in its own
	// column. The pre-fix sheet shifted projects into "Địa chỉ" and creation
	// dates into "Tên ngân hàng" (PAYSUB-47).
	reporter.RunTest(flowEmployeeExport, "Workbook rows line up with the 13 headers", func() error {
		headers, rows, err := exportWorkbook(admin, "")
		if err != nil {
			return err
		}
		want := []string{
			"STT", "Username", "Họ và tên", "Email", "CCCD", "Mobile",
			"Địa chỉ", "Tên ngân hàng", "Số tài khoản ngân hàng",
			"Tên tài khoản ngân hàng", "Ngày sinh", "Dự án hiện tại", "Ngày tạo",
		}
		if err := AssertEqual("header count", len(want), len(headers)); err != nil {
			return err
		}
		for i, name := range want {
			if headers[i] != name {
				return fmt.Errorf("header[%d] = %q, want %q", i, headers[i], name)
			}
		}

		row, ok := findRowByCCCD(rows, unassignedCCCD)
		if !ok {
			return fmt.Errorf("unassigned employee %s missing from full export", unassignedCCCD)
		}
		if row[6] != "Dia chi QA47 unassigned" {
			return fmt.Errorf("Địa chỉ column = %q, want the stored address", row[6])
		}
		if !strings.Contains(row[10], "1992") {
			return fmt.Errorf("Ngày sinh column = %q, want the stored dob year", row[10])
		}
		if row[11] != "" {
			return fmt.Errorf("Dự án hiện tại column = %q, want empty for unassigned", row[11])
		}
		if row[12] == "" {
			return fmt.Errorf("Ngày tạo column must not be empty")
		}

		assignedRow, ok := findRowByCCCD(rows, assignedCCCD)
		if !ok {
			return fmt.Errorf("assigned employee %s missing from full export", assignedCCCD)
		}
		if !strings.Contains(assignedRow[11], prefix) {
			return fmt.Errorf("Dự án hiện tại column = %q, want the project name", assignedRow[11])
		}
		return nil
	})

	// A plain project selection only covers that project's employees.
	reporter.RunTest(flowEmployeeExport, "Project selection drops unassigned employees", func() error {
		_, rows, err := exportWorkbook(admin, fmt.Sprintf("projectIds=%d", projectID))
		if err != nil {
			return err
		}
		if _, ok := findRowByCCCD(rows, assignedCCCD); !ok {
			return fmt.Errorf("assigned employee %s must be exported", assignedCCCD)
		}
		if _, ok := findRowByCCCD(rows, unassignedCCCD); ok {
			return fmt.Errorf("unassigned employee %s must not leak into a project-only export", unassignedCCCD)
		}
		return nil
	})

	// include_unassigned unions the unassigned set into the selection.
	reporter.RunTest(flowEmployeeExport, "include_unassigned unions unassigned employees in", func() error {
		_, rows, err := exportWorkbook(admin, fmt.Sprintf("projectIds=%d&include_unassigned=true", projectID))
		if err != nil {
			return err
		}
		if _, ok := findRowByCCCD(rows, assignedCCCD); !ok {
			return fmt.Errorf("assigned employee %s must be exported", assignedCCCD)
		}
		if _, ok := findRowByCCCD(rows, unassignedCCCD); !ok {
			return fmt.Errorf("unassigned employee %s must be exported alongside the project", unassignedCCCD)
		}
		return nil
	})

	// "Chưa phân công" selected alone exports exactly the unassigned set.
	reporter.RunTest(flowEmployeeExport, "include_unassigned alone exports only unassigned employees", func() error {
		_, rows, err := exportWorkbook(admin, "include_unassigned=true")
		if err != nil {
			return err
		}
		if _, ok := findRowByCCCD(rows, unassignedCCCD); !ok {
			return fmt.Errorf("unassigned employee %s must be exported", unassignedCCCD)
		}
		if _, ok := findRowByCCCD(rows, assignedCCCD); ok {
			return fmt.Errorf("assigned employee %s must not appear in an unassigned-only export", assignedCCCD)
		}
		return nil
	})
}

// exportWorkbook downloads the employee export and splits it into the header
// row and the data rows.
func exportWorkbook(admin *APIClient, query string) ([]string, [][]string, error) {
	url := "/api/v1/employees/export"
	if query != "" {
		url += "?" + query
	}
	body, _, status, err := admin.DownloadGet(url)
	if err != nil {
		return nil, nil, fmt.Errorf("download: %w", err)
	}
	if status != 200 {
		return nil, nil, fmt.Errorf("expected 200, got %d", status)
	}
	if !bytes.HasPrefix(body, []byte("PK\x03\x04")) {
		return nil, nil, fmt.Errorf("body is not an xlsx (zip) file")
	}
	f, err := excelize.OpenReader(bytes.NewReader(body))
	if err != nil {
		return nil, nil, fmt.Errorf("open workbook: %w", err)
	}
	defer func() { _ = f.Close() }()
	rows, err := f.GetRows(f.GetSheetList()[0])
	if err != nil {
		return nil, nil, fmt.Errorf("read rows: %w", err)
	}
	if len(rows) == 0 {
		return nil, nil, fmt.Errorf("workbook has no header row")
	}
	return rows[0], rows[1:], nil
}

// findRowByCCCD returns the data row whose CCCD column (index 4) matches.
func findRowByCCCD(rows [][]string, cccd string) ([]string, bool) {
	for _, row := range rows {
		if len(row) > 4 && row[4] == cccd {
			return row, true
		}
	}
	return nil, false
}
