package services

import (
	"api-server/internal/pkg/timeutil"
	"context"
	"fmt"
	"strconv"
	"strings"

	"api-server/internal/domain"
)

// BulkCreateTimesheetEntry represents a single timesheet creation request for bulk operations
type BulkCreateTimesheetEntry struct {
	ProjectID   uint    `json:"project_id"`
	EmployeeID  uint    `json:"employee_id"`
	Date        string  `json:"date"`
	HoursWorked float64 `json:"hours_worked"`
	HourType    string  `json:"hour_type"`
	DayType     *string `json:"day_type,omitempty"`
	// AddOnTop marks a supplement entry: when a timesheet already exists for
	// the same (project, employee, date, paytype), create a NEW pending row
	// with this entry's hours instead of updating the existing one. Used by
	// the BCC import "add on top" mode so approved/paid rows keep their paid
	// amounts and the extra hours go through approval and payment separately.
	AddOnTop        bool `json:"-"`
	RequireApproval bool `json:"-"`
}

// BulkCreateTimesheetResult represents the result of bulk timesheet creation
type BulkCreateTimesheetResult struct {
	CreatedTimesheets []*domain.Timesheet
	DeletedTimesheets []*domain.Timesheet
	FailedEntries     []BulkCreateFailure
}

// BulkCreateFailure represents a failed timesheet creation in bulk operation
type BulkCreateFailure struct {
	Index   int
	Error   string
	Request BulkCreateTimesheetEntry
}

// BulkCreateTimesheets handles bulk timesheet upsert (create or update) with complete business logic
func (s *TimesheetDomainService) BulkCreateTimesheets(ctx context.Context, requests []BulkCreateTimesheetEntry, createdBy uint, userRole string) (*BulkCreateTimesheetResult, error) {
	logger := domainLog
	logger.Info("TimesheetDomainService: BulkCreateTimesheets started",
		"total_requests", len(requests),
		"created_by", createdBy,
		"user_role", userRole)

	// Log request details for debugging
	for i, req := range requests {
		logger.Info("TimesheetDomainService: Processing entry",
			"index", i,
			"project_id", req.ProjectID,
			"employee_id", req.EmployeeID,
			"date", req.Date,
			"hours_worked", req.HoursWorked,
			"hour_type", req.HourType,
			"day_type", bulkDayTypeRaw(req))
	}

	seen := bulkDuplicateIndices(requests)

	var succeededTimesheets []*domain.Timesheet
	var deletedTimesheets []*domain.Timesheet
	var failedEntries []BulkCreateFailure

	// Check for duplicates within the request and mark them as failed
	for _, indices := range seen {
		if len(indices) > 1 {
			// Mark all duplicates after the first one as failed
			for _, idx := range indices[1:] {
				req := requests[idx]
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   idx,
					Error:   fmt.Sprintf("Mục nhập trùng lặp trong yêu cầu: Nhân viên ID %d, Dự án ID %d, Ngày %s, Loại giờ '%s' xuất hiện nhiều lần trong yêu cầu này", req.EmployeeID, req.ProjectID, req.Date, req.HourType),
					Request: req,
				})
			}
		}
	}

	// Prefetch validation data for better performance
	employeeCache := s.bulkPrefetchEmployees(ctx, requests)
	assignmentCache := s.bulkPrefetchAssignments(ctx, requests)
	existingTimesheetsMap, existingByPaytypeMap := s.bulkPrefetchExisting(ctx, requests)
	dailyTotals := bulkDailyTotals(requests)

	// Validate each daily total doesn't exceed 24 hours when combined with existing entries
	// For upsert, we need to subtract the old hours if we're updating
	for key, batchTotal := range dailyTotals {
		parts := strings.Split(key, "-")
		if len(parts) < 3 {
			continue
		}

		projectID, _ := strconv.Atoi(parts[0])
		employeeID, _ := strconv.Atoi(parts[1])
		dateStr := strings.Join(parts[2:], "-")

		// Get existing entries from prefetched map
		existingEntries := existingTimesheetsMap[key]

		// Calculate existing total hours, excluding entries that will be updated or deleted
		var existingTotal float64
		for _, ts := range existingEntries {
			// Check if this existing entry will be updated or deleted by any request
			willBeModified := false
			for i, req := range requests {
				// Skip failed entries
				skipDueToFailure := false
				for _, failedItem := range failedEntries {
					if failedItem.Index == i {
						skipDueToFailure = true
						break
					}
				}
				if skipDueToFailure {
					continue
				}

				// Build paytype for this request to check for match
				dayType := bulkDayTypeRaw(req)

				date, err := timeutil.ParseBusinessDate(req.Date)
				if err == nil {
					assignKey := fmt.Sprintf("%d-%d", req.ProjectID, req.EmployeeID)
					var payType string
					if assignment, ok := assignmentCache[assignKey]; ok {
						payType, err = s.paytypeConstructionService.ConstructPaytypeFromAssignment(assignment, date, req.HourType, dayType)
					} else {
						payType, err = s.paytypeConstructionService.ConstructPaytype(ctx, req.ProjectID, req.EmployeeID, date, req.HourType, dayType)
					}
					if err == nil && !req.AddOnTop && ts.ProjectID == req.ProjectID && ts.EmployeeID == req.EmployeeID &&
						ts.Date.Format("2006-01-02") == req.Date && ts.PayType == payType {
						// Entry will be updated or deleted (hoursWorked=0 means delete).
						// AddOnTop requests create a supplement row instead, so the
						// existing row's hours stay in the daily total.
						willBeModified = true
						break
					}
				}
			}

			if !willBeModified {
				existingTotal += ts.HoursWorked
			}
		}

		// Check if batch + existing exceeds 24 hours
		totalHours := batchTotal + existingTotal
		if totalHours > 24 {
			// Get employee name from cache
			employeeName := "Unknown"
			if name, ok := employeeCache[uint(employeeID)]; ok {
				employeeName = name
			}

			// Mark all entries for this date as failed
			for i, req := range requests {
				if req.ProjectID == uint(projectID) && req.EmployeeID == uint(employeeID) && req.Date == dateStr {
					failedEntries = append(failedEntries, BulkCreateFailure{
						Index: i,
						Error: fmt.Sprintf("%s: Tổng giờ làm việc ngày %s vượt quá 24 giờ. Hiện tại: %.1f giờ",
							employeeName, dateStr, totalHours),
						Request: req,
					})
				}
			}
		}
	}

	for i, req := range requests {
		// Skip if this entry was already marked as failed
		skipDueToFailure := false
		for _, failedItem := range failedEntries {
			if failedItem.Index == i {
				skipDueToFailure = true
				break
			}
		}
		if skipDueToFailure {
			continue
		}

		// Parse date string to time.Time
		date, err := timeutil.ParseBusinessDate(req.Date)
		if err != nil {
			failedEntries = append(failedEntries, BulkCreateFailure{
				Index:   i,
				Error:   "Định dạng ngày không hợp lệ",
				Request: req,
			})
			continue
		}

		// 1. Construct paytype using domain service
		dayType := bulkDayTypeRaw(req)

		logger := domainLog
		logger.Info("TimesheetDomainService: Constructing paytype",
			"index", i,
			"project_id", req.ProjectID,
			"employee_id", req.EmployeeID,
			"hour_type", req.HourType,
			"day_type", dayType)

		assignKey := fmt.Sprintf("%d-%d", req.ProjectID, req.EmployeeID)
		var payType string
		if assignment, ok := assignmentCache[assignKey]; ok {
			payType, err = s.paytypeConstructionService.ConstructPaytypeFromAssignment(assignment, date, req.HourType, dayType)
		} else {
			payType, err = s.paytypeConstructionService.ConstructPaytype(ctx, req.ProjectID, req.EmployeeID, date, req.HourType, dayType)
		}
		if err != nil {
			logger.Error("TimesheetDomainService: Paytype construction failed",
				"index", i,
				"project_id", req.ProjectID,
				"employee_id", req.EmployeeID,
				"hour_type", req.HourType,
				"day_type", dayType,
				"error", err.Error(),
				"error_type", fmt.Sprintf("%T", err))
			failedEntries = append(failedEntries, BulkCreateFailure{
				Index:   i,
				Error:   err.Error(),
				Request: req,
			})
			continue
		}

		logger.Info("TimesheetDomainService: Paytype constructed successfully",
			"index", i,
			"paytype", payType)

		// 2a. Zero-rate check — reject if the payrate bucket is 0 (project doesn't pay for this combination)
		if req.HoursWorked > 0 {
			if zeroRateErr := s.validationService.ValidateZeroRate(ctx, req.ProjectID, date, payType, req.EmployeeID); zeroRateErr != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   zeroRateErr.Message,
					Request: req,
				})
				continue
			}
		}

		// 2b. Check if timesheet exists (upsert logic)
		paytypeKey := fmt.Sprintf("%d-%d-%s-%s", req.ProjectID, req.EmployeeID, req.Date, payType)
		existingTimesheet, exists := existingByPaytypeMap[paytypeKey]

		// AddOnTop entries never touch the existing row — they always create
		// a supplement row next to it (see BulkCreateTimesheetEntry.AddOnTop).
		if exists && !req.AddOnTop {
			// DELETE path: Check if hoursWorked=0 (delete intent)
			if req.HoursWorked == 0 {
				// Validate deletion permissions
				if existingTimesheet.IsPaid() {
					detailedError := s.validationService.GenerateDetailedPaidTimesheetError(ctx, existingTimesheet)
					failedEntries = append(failedEntries, BulkCreateFailure{
						Index:   i,
						Error:   detailedError,
						Request: req,
					})
					continue
				}

				// Partners cannot delete approved timesheets
				if existingTimesheet.IsApproved() && userRole == "quanly" {
					failedEntries = append(failedEntries, BulkCreateFailure{
						Index:   i,
						Error:   "Không thể xóa bảng chấm công đã được phê duyệt",
						Request: req,
					})
					continue
				}

				// Perform deletion
				if err := s.timesheetRepo.Delete(ctx, existingTimesheet.ID); err != nil {
					failedEntries = append(failedEntries, BulkCreateFailure{
						Index:   i,
						Error:   fmt.Sprintf("Lỗi xóa: %s", err.Error()),
						Request: req,
					})
					continue
				}

				deletedTimesheets = append(deletedTimesheets, existingTimesheet)
				continue
			}

			// UPDATE path: Validate update permissions
			if existingTimesheet.IsPaid() {
				detailedError := s.validationService.GenerateDetailedPaidTimesheetError(ctx, existingTimesheet)
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   detailedError,
					Request: req,
				})
				continue
			}

			// Partners cannot edit approved timesheets
			if existingTimesheet.IsApproved() && userRole == "quanly" {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   "Không thể chỉnh sửa bảng chấm công đã được phê duyệt",
					Request: req,
				})
				continue
			}

			// Update the existing timesheet
			existingTimesheet.HoursWorked = req.HoursWorked
			existingTimesheet.PayType = payType

			// Validate updated fields
			if err := existingTimesheet.ValidateHoursWorked(); err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   err.Error(),
					Request: req,
				})
				continue
			}

			if err := existingTimesheet.ValidatePayType(); err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   err.Error(),
					Request: req,
				})
				continue
			}

			// Validate daytype consistency
			if err := s.validationService.ValidateDaytypeConsistency(ctx, existingTimesheet); err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   err.Error(),
					Request: req,
				})
				continue
			}

			// Recalculate amount
			amount, err := s.calculationService.CalculateTimesheetAmount(ctx, existingTimesheet)
			if err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   fmt.Sprintf("Lỗi tính toán số tiền: %s", err.Error()),
					Request: req,
				})
				continue
			}
			existingTimesheet.Amount = amount

			// Update in repository
			if err := s.timesheetRepo.Update(ctx, existingTimesheet); err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   fmt.Sprintf("Lỗi cập nhật: %s", err.Error()),
					Request: req,
				})
				continue
			}

			succeededTimesheets = append(succeededTimesheets, existingTimesheet)
		} else {
			// Silently skip if hoursWorked=0 and entry doesn't exist (no-op)
			if req.HoursWorked == 0 {
				continue
			}

			// CREATE path: Standard creation logic
			timesheet := &domain.Timesheet{
				ProjectID:   req.ProjectID,
				EmployeeID:  req.EmployeeID,
				Date:        date,
				HoursWorked: req.HoursWorked,
				PayType:     payType,
			}

			// Validate timesheet using domain service
			logger := domainLog
			logger.Info("TimesheetDomainService: Validating timesheet",
				"index", i,
				"project_id", timesheet.ProjectID,
				"employee_id", timesheet.EmployeeID,
				"date", timesheet.Date.Format("2006-01-02"),
				"hours_worked", timesheet.HoursWorked,
				"pay_type", timesheet.PayType)

			// Add-on-top supplements coexist with the existing row at the same
			// key (typically approved/paid): tell the duplicate check to allow
			// that exact row instead of rejecting the creation.
			validateCtx := ctx
			if req.AddOnTop && existingTimesheet != nil {
				validateCtx = WithTimesheetSupplementCoexist(validateCtx, []uint{existingTimesheet.ID})
			}

			if err := s.validationService.ValidateTimesheet(validateCtx, timesheet); err != nil {
				logger.Error("TimesheetDomainService: Timesheet validation failed",
					"index", i,
					"project_id", timesheet.ProjectID,
					"employee_id", timesheet.EmployeeID,
					"date", timesheet.Date.Format("2006-01-02"),
					"hours_worked", timesheet.HoursWorked,
					"pay_type", timesheet.PayType,
					"error", err.Error(),
					"error_type", fmt.Sprintf("%T", err))
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   err.Error(),
					Request: req,
				})
				continue
			}

			logger.Info("TimesheetDomainService: Timesheet validation passed",
				"index", i)

			// Calculate amount using domain service
			amount, err := s.calculationService.CalculateTimesheetAmount(ctx, timesheet)
			if err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   err.Error(),
					Request: req,
				})
				continue
			}
			timesheet.Amount = amount

			// Set audit fields and status based on role BEFORE calling repository
			timesheet.CreatedBy = createdBy
			if err := s.SetInitialTimesheetStatusForBulk(ctx, timesheet, createdBy, userRole, req.RequireApproval); err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   err.Error(),
					Request: req,
				})
				continue
			}

			// Create timesheet using repository (status is already set)
			if err := s.timesheetRepo.Create(ctx, timesheet); err != nil {
				failedEntries = append(failedEntries, BulkCreateFailure{
					Index:   i,
					Error:   err.Error(),
					Request: req,
				})
				continue
			}

			succeededTimesheets = append(succeededTimesheets, timesheet)
		}
	}

	logger.Info("TimesheetDomainService: BulkCreateTimesheets completed",
		"created_count", len(succeededTimesheets),
		"deleted_count", len(deletedTimesheets),
		"failed_count", len(failedEntries))

	return &BulkCreateTimesheetResult{
		CreatedTimesheets: succeededTimesheets,
		DeletedTimesheets: deletedTimesheets,
		FailedEntries:     failedEntries,
	}, nil
}
