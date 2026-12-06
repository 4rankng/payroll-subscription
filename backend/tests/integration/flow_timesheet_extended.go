package main

import (
	"fmt"
	"time"
)

const flowTimesheetExt = "TimesheetExtended"

func runTimesheetExtendedTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: Timesheet Extended")

	admin := client.WithToken(data.AdminToken)

	// Use an existing project and employee for timesheet operations
	if data.WeeklyProject == nil || data.WeeklyEmployee == nil {
		reporter.Skip(flowTimesheetExt, "All tests", "no weekly project/employee available")
		return
	}

	// Cleanup only after discovery has established both prerequisites.
	cleanupEmployeeTimesheets(admin, data.WeeklyProject.ID, data.WeeklyEmployee.ID)

	projectID := data.WeeklyProject.ID
	employeeID := data.WeeklyEmployee.ID
	// Find an available date without existing timesheets, respecting assignment start date
	var minDate *time.Time
	if data.WeeklyAssignment != nil && data.WeeklyAssignment.StartDate != "" {
		if t, err := time.ParseInLocation("2006-01-02", data.WeeklyAssignment.StartDate, time.Local); err == nil {
			minDate = &t
		}
	}
	timesheetDate := findAvailableDateWithMin(admin, projectID, employeeID, time.Now().AddDate(0, 0, -1), minDate)
	if timesheetDate == "" {
		reporter.Skip(flowTimesheetExt, "All tests", "no available date found for timesheet operations")
		return
	}
	fmt.Printf("    Using timesheet date: %s\n", timesheetDate)

	hourType := data.WeeklyHourType
	if hourType == "" {
		hourType = "Ca ngày"
	}
	reporter.RunTest(flowTimesheetExt, "Get timesheet summary", func() error {
		var resp interface{}
		if _, err := admin.GetInto("/api/v1/timesheets/summary", &resp); err != nil {
			return fmt.Errorf("timesheet summary: %w", err)
		}
		return nil
	})

	reporter.RunTest(flowTimesheetExt, "Preview timesheet creation", func() error {
		body := []BulkCreateTimesheetEntry{
			{
				ProjectID:   projectID,
				EmployeeID:  employeeID,
				Date:        timesheetDate,
				HoursWorked: 8,
				HourType:    hourType,
			},
		}
		var resp interface{}
		if _, err := admin.PostInto("/api/v1/timesheets/preview", body, &resp); err != nil {
			return fmt.Errorf("preview: %w", err)
		}
		return nil
	})

	reporter.RunTest(flowTimesheetExt, "Export entries template (binary)", func() error {
		data, _, statusCode, err := admin.DownloadPost("/api/v1/timesheets/export", map[string]any{
			"project_id": projectID,
		})
		if err != nil {
			return fmt.Errorf("export template: %w", err)
		}
		if err := AssertGreaterOrEqual("status", 200, statusCode); err != nil {
			return err
		}
		return AssertGreaterThan("file_size", 0, len(data))
	})

	reporter.RunTest(flowTimesheetExt, "Get grouped timesheets", func() error {
		var resp interface{}
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/timesheets/grouped?project_id=%d", projectID), &resp); err != nil {
			return fmt.Errorf("grouped timesheets: %w", err)
		}
		return nil
	})

	// Edge cases

	reporter.RunTest(flowTimesheetExt, "Edge: create timesheet with invalid project", func() error {
		body := []BulkCreateTimesheetEntry{
			{
				ProjectID:   nonexistentID,
				EmployeeID:  employeeID,
				Date:        today(),
				HoursWorked: 8,
				HourType:    hourType,
			},
		}
		_, statusCode, err := admin.PostExpectError("/api/v1/timesheets", body)
		if err != nil {
			return fmt.Errorf("post: %w", err)
		}
		return AssertGreaterOrEqual("status", 400, statusCode)
	})

	reporter.RunTest(flowTimesheetExt, "Edge: delete non-existent timesheet", func() error {
		_, statusCode, _ := admin.Delete(fmt.Sprintf("/api/v1/timesheets/%d", nonexistentID))
		if statusCode < 400 {
			return fmt.Errorf("expected error deleting non-existent timesheet, got HTTP %d", statusCode)
		}
		return nil
	})

	// PRD §4: duyệt/loại công belongs to giamdoc (+ admin). quanly and ketoan
	// manage entries but casbin must deny every approve/reject route for them.
	quanly, errQuanly := loginSaoKeRole(client, "quanly")
	ketoan, errKetoan := loginSaoKeRole(client, "ketoan")
	giamdoc, errGiamdoc := loginSaoKeRole(client, "giamdoc")
	if errQuanly != nil || errKetoan != nil || errGiamdoc != nil {
		reporter.Skip(flowTimesheetExt, "Approval role matrix", "partner role logins unavailable")
	} else {
		reporter.RunTest(flowTimesheetExt, "Approval role matrix: giamdoc approves, quanly/ketoan denied", func() error {
			// Clone an existing entry: its project/employee pair has a proven
			// assignment, position and payrate bucket, so the create
			// validation passes for any still-free date on that pair. The
			// global fixture pairing can fall back to a pair holding none of
			// those, which the create validation rejects.
			var existing []TimesheetResponse
			if _, err := admin.GetInto("/api/v1/timesheets?pageSize=50", &existing); err != nil || len(existing) == 0 {
				return fmt.Errorf("no existing timesheets to clone from: err=%v count=%d", err, len(existing))
			}
			var (
				projID   uint
				empID    uint
				seedDate string
				dayType  string
				hourType string
			)
			// A cloned row carries its hour type, but the project's payrate
			// config is temporal and its leaf keys are the app's Vietnamese
			// hour types ("Ca ngày", "Làm thêm", …) — a row priced by an older
			// window may carry a type ("ot200") no current window defines, and
			// the create would 400 with "Dự án không có cấu hình cho loại giờ".
			// Probe candidates through /timesheets/preview first, trying both
			// the row's own hour type and every hour type the project's current
			// config actually defines, and seed only a combination the backend
			// accepts.
			currentHourTypes := func(projectID uint) [][2]string {
				var current struct {
					Rates map[string]map[string]map[string]float64 `json:"rates"`
				}
				out := [][2]string{}
				if _, err := admin.GetInto(fmt.Sprintf("/api/v1/projects/%d/payrate", projectID), &current); err != nil {
					return out
				}
				for _, days := range current.Rates {
					for day, hours := range days {
						for hour, rate := range hours {
							if rate > 0 {
								out = append(out, [2]string{day, hour})
							}
						}
					}
				}
				return out
			}
			probed := 0
			for _, row := range existing {
				candidate := findAvailableDateWithMin(admin, row.ProjectID, row.EmployeeID, time.Now().AddDate(0, 0, -1), assignmentStartDateFor(admin, row.EmployeeID, row.ProjectID))
				if candidate == "" {
					continue
				}
				combos := [][2]string{{row.DayType, row.HourType}}
				combos = append(combos, currentHourTypes(row.ProjectID)...)
				probed++
				for _, combo := range combos {
					probe := []BulkCreateTimesheetEntry{
						{
							ProjectID:   row.ProjectID,
							EmployeeID:  row.EmployeeID,
							Date:        candidate,
							HoursWorked: 8,
							HourType:    combo[1],
							DayType:     &combo[0],
						},
					}
					var preview struct {
						Errors []struct {
							EmployeeID uint   `json:"employee_id"`
							Message    string `json:"message"`
						} `json:"errors"`
					}
					if _, err := quanly.PostInto("/api/v1/timesheets/preview", probe, &preview); err != nil {
						continue
					}
					if len(preview.Errors) == 0 {
						projID = row.ProjectID
						empID = row.EmployeeID
						seedDate = candidate
						dayType = combo[0]
						hourType = combo[1]
						break
					}
				}
				if seedDate != "" {
					break
				}
			}
			if seedDate == "" {
				return fmt.Errorf("no seedable candidate: %d rows probed, every combination rejected by preview (stale payrate windows)", probed)
			}
			seed := []BulkCreateTimesheetEntry{{
				ProjectID:   projID,
				EmployeeID:  empID,
				Date:        seedDate,
				HoursWorked: 8,
				HourType:    hourType,
				DayType:     &dayType,
			}}
			// Partner submissions require approval; admin submissions are
			// auto-approved — so quanly must be the creator for the entry to
			// land pending_approval.
			var created struct {
				Succeeded []TimesheetResponse `json:"succeeded"`
			}
			if _, err := quanly.PostInto("/api/v1/timesheets", seed, &created); err != nil || len(created.Succeeded) == 0 {
				return fmt.Errorf("seed pending entry: err=%v succeeded=%d", err, len(created.Succeeded))
			}
			tsID := created.Succeeded[0].ID
			defer func() { _, _, _ = admin.Delete(fmt.Sprintf("/api/v1/timesheets/%d", tsID)) }()

			denied := []struct {
				label  string
				status func() (int, error)
			}{
				{"quanly PUT :id/approve", func() (int, error) {
					_, st, err := quanly.Put(fmt.Sprintf("/api/v1/timesheets/%d/approve", tsID), nil)
					return st, err
				}},
				{"quanly POST bulk-approve", func() (int, error) {
					_, st, err := quanly.Post("/api/v1/timesheets/bulk-approve", BulkApproveRequest{TimesheetIDs: []uint{tsID}})
					return st, err
				}},
				{"ketoan PUT :id/reject", func() (int, error) {
					_, st, err := ketoan.Put(fmt.Sprintf("/api/v1/timesheets/%d/reject", tsID), nil)
					return st, err
				}},
				{"ketoan POST bulk-reject", func() (int, error) {
					_, st, err := ketoan.Post("/api/v1/timesheets/bulk-reject", BulkApproveRequest{TimesheetIDs: []uint{tsID}})
					return st, err
				}},
			}
			for _, tc := range denied {
				st, err := tc.status()
				if err != nil {
					return fmt.Errorf("%s: %w", tc.label, err)
				}
				if st != 403 {
					return fmt.Errorf("%s: want 403, got HTTP %d", tc.label, st)
				}
			}

			// Giamdoc is the approver: single-entry approve must succeed and
			// flip the entry to approved.
			_, st, err := giamdoc.Put(fmt.Sprintf("/api/v1/timesheets/%d/approve", tsID), nil)
			if err != nil {
				return fmt.Errorf("giamdoc approve: %w", err)
			}
			if st != 200 {
				return fmt.Errorf("giamdoc approve: want 200, got HTTP %d", st)
			}
			var after TimesheetResponse
			if _, err := admin.GetInto(fmt.Sprintf("/api/v1/timesheets/%d", tsID), &after); err != nil {
				return fmt.Errorf("read back: %w", err)
			}
			if after.Status != "approved" {
				return fmt.Errorf("status want approved, got %s", after.Status)
			}
			return nil
		})
	}
}
