package services

import (
	"context"
	"fmt"

	"api-server/internal/domain"
	"api-server/internal/pkg/timeutil"
)

// Shared seams for the bulk timesheet flows (BulkCreateTimesheets,
// PreviewTimesheets / ValidateBulkTimesheetEntries, BulkUpdateTimesheets).
// Each helper preserves the exact behavior of the code it replaced; the
// flows differ in their per-entry error representation, so only the
// genuinely identical phases are shared here.

// bulkDayTypeRaw resolves a request's day type with the empty-string default
// used by the bulk create flow's duplicate key and paytype construction.
func bulkDayTypeRaw(req BulkCreateTimesheetEntry) string {
	if req.DayType != nil {
		return *req.DayType
	}
	return ""
}

// bulkDayTypeForValidation resolves a request's day type with the
// "Ngày thường" default used by preview/update validation. The non-empty
// default matters: ConstructPaytype("") derives the day type from the
// weekday ("ngày nghỉ" on weekends) and can miss a stored upsert row.
func bulkDayTypeForValidation(req BulkCreateTimesheetEntry) string {
	if req.DayType != nil && *req.DayType != "" {
		return *req.DayType
	}
	return "Ngày thường"
}

// bulkEntryKey builds the in-batch duplicate key for a create/preview entry:
// projectId-employeeId-date-hourType-dayType.
func bulkEntryKey(req BulkCreateTimesheetEntry) string {
	return fmt.Sprintf("%d-%d-%s-%s-%s", req.ProjectID, req.EmployeeID, req.Date, req.HourType, bulkDayTypeRaw(req))
}

// bulkDuplicateIndices groups request indices by duplicate key.
func bulkDuplicateIndices(requests []BulkCreateTimesheetEntry) map[string][]int {
	seen := make(map[string][]int) // key -> list of indices
	for i, req := range requests {
		key := bulkEntryKey(req)
		seen[key] = append(seen[key], i)
	}
	return seen
}

// bulkEmployeeDateCombos collects employee/project/date combos for batch
// prefetch; entries with unparseable dates are skipped (both flows).
func bulkEmployeeDateCombos(requests []BulkCreateTimesheetEntry) []domain.EmployeeDateCombo {
	var combos []domain.EmployeeDateCombo
	for _, req := range requests {
		date, err := timeutil.ParseBusinessDate(req.Date)
		if err == nil {
			combos = append(combos, domain.EmployeeDateCombo{
				EmployeeID: req.EmployeeID,
				ProjectID:  req.ProjectID,
				Date:       date,
			})
		}
	}
	return combos
}

// bulkPrefetchEmployees batch-fetches employee fullnames for error messages.
func (s *TimesheetDomainService) bulkPrefetchEmployees(ctx context.Context, requests []BulkCreateTimesheetEntry) map[uint]string {
	employeeIDSet := make(map[uint]bool)
	for _, req := range requests {
		employeeIDSet[req.EmployeeID] = true
	}

	var employeeIDList []int64
	for id := range employeeIDSet {
		employeeIDList = append(employeeIDList, int64(id))
	}

	employeeCache := make(map[uint]string)
	if len(employeeIDList) > 0 {
		employees, err := s.employeeRepo.GetByIDs(ctx, employeeIDList)
		if err == nil {
			for _, emp := range employees {
				if emp != nil {
					employeeCache[emp.ID] = emp.Fullname
				}
			}
		}
	}
	return employeeCache
}

// bulkPrefetchAssignments batch-fetches the most recent active assignment per
// (projectID, employeeID) pair to avoid per-entry DB calls.
func (s *TimesheetDomainService) bulkPrefetchAssignments(ctx context.Context, requests []BulkCreateTimesheetEntry) map[string]*domain.ProjectEmployee {
	projectIDSet := make(map[uint]bool)
	employeeIDSet := make(map[uint]bool)
	for _, req := range requests {
		projectIDSet[req.ProjectID] = true
		employeeIDSet[req.EmployeeID] = true
	}
	var projectIDList []uint
	for id := range projectIDSet {
		projectIDList = append(projectIDList, id)
	}
	var employeeIDList []uint
	for id := range employeeIDSet {
		employeeIDList = append(employeeIDList, id)
	}

	assignmentCache := make(map[string]*domain.ProjectEmployee) // key: "projectID-employeeID"
	if len(projectIDList) > 0 && len(employeeIDList) > 0 {
		assignments, err := s.projectEmployeeRepo.GetActiveAssignmentsByProjectsAndEmployees(ctx, projectIDList, employeeIDList)
		if err == nil {
			for _, a := range assignments {
				key := fmt.Sprintf("%d-%d", a.ProjectID, a.EmployeeID)
				// Keep the most recently created assignment per pair (repo returns ordered by created_at DESC)
				if _, exists := assignmentCache[key]; !exists {
					assignmentCache[key] = a
				}
			}
		}
	}
	return assignmentCache
}

// bulkPrefetchExisting batch-fetches existing timesheets for the batch's
// employee/project/date combos, keyed by combo ("projectId-employeeId-date")
// and by paytype ("projectId-employeeId-date-paytype"). One query serves both
// maps; flows that only need the paytype map ignore the combo map.
func (s *TimesheetDomainService) bulkPrefetchExisting(ctx context.Context, requests []BulkCreateTimesheetEntry) (map[string][]*domain.Timesheet, map[string]*domain.Timesheet) {
	combos := bulkEmployeeDateCombos(requests)

	existingTimesheetsMap := make(map[string][]*domain.Timesheet) // key: projectId-employeeId-date
	existingByPaytypeMap := make(map[string]*domain.Timesheet)    // key: projectId-employeeId-date-paytype
	if len(combos) > 0 {
		existingTimesheets, err := s.timesheetRepo.GetByEmployeeDateCombos(ctx, combos)
		if err == nil {
			for _, ts := range existingTimesheets {
				dateKey := ts.Date.Format("2006-01-02")
				key := fmt.Sprintf("%d-%d-%s", ts.ProjectID, ts.EmployeeID, dateKey)
				existingTimesheetsMap[key] = append(existingTimesheetsMap[key], ts)

				paytypeKey := fmt.Sprintf("%d-%d-%s-%s", ts.ProjectID, ts.EmployeeID, dateKey, ts.PayType)
				existingByPaytypeMap[paytypeKey] = ts
			}
		}
	}
	return existingTimesheetsMap, existingByPaytypeMap
}

// bulkDailyTotals accumulates requested hours per combo key
// ("projectId-employeeId-date").
func bulkDailyTotals(requests []BulkCreateTimesheetEntry) map[string]float64 {
	dailyTotals := make(map[string]float64)
	for _, req := range requests {
		key := fmt.Sprintf("%d-%d-%s", req.ProjectID, req.EmployeeID, req.Date)
		dailyTotals[key] += req.HoursWorked
	}
	return dailyTotals
}

// bulkDaytypeEntries converts requests to bulk daytype-consistency entries.
func bulkDaytypeEntries(requests []BulkCreateTimesheetEntry) []BulkDaytypeEntry {
	var daytypeEntries []BulkDaytypeEntry
	for _, req := range requests {
		daytypeEntries = append(daytypeEntries, BulkDaytypeEntry{
			ProjectID:   req.ProjectID,
			EmployeeID:  req.EmployeeID,
			Date:        req.Date,
			DayType:     bulkDayTypeForValidation(req),
			HoursWorked: req.HoursWorked,
		})
	}
	return daytypeEntries
}
