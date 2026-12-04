package services

import (
	"api-server/internal/pkg/timeutil"
	"context"
	"fmt"

	"api-server/internal/domain"
)

// PreviewTimesheetResult represents the result of timesheet preview validation
type PreviewTimesheetResult struct {
	Success bool
	Errors  []PreviewError
}

// PreviewTimesheets performs dry-run validation for bulk timesheet upsert (create or update)
func (s *TimesheetDomainService) PreviewTimesheets(ctx context.Context, requests []BulkCreateTimesheetEntry, createdBy uint, userRole string) (*PreviewTimesheetResult, error) {
	// Validate for duplicates within the request batch
	seen := bulkDuplicateIndices(requests)

	var errors []PreviewError

	// Check for duplicates within the batch
	for _, indices := range seen {
		if len(indices) > 1 {
			first := requests[indices[0]]
			errors = append(errors, PreviewError{
				EmployeeID: first.EmployeeID,
				Date:       first.Date,
				Message: fmt.Sprintf("Trùng lặp mục nhập trong yêu cầu: Nhân viên ID %d, Dự án ID %d, Ngày %s, Loại giờ '%s'",
					first.EmployeeID, first.ProjectID, first.Date, first.HourType),
			})
		}
	}

	// Prefetch existing timesheets BEFORE building dailyGroups so we can compute
	// upsert-overwrite deltas — a request that matches an existing row by paytype
	// replaces that row's hours, not adds to them (e.g. updating ot200 10.5 → 12.5
	// contributes the OLD 10.5 to the subtraction, so the total reads 2.0 + 12.5 =
	// 14.5, not 2.0 + 10.5 + 12.5 = 25.0).
	_, existingByPaytypeMap := s.bulkPrefetchExisting(ctx, requests)

	// Validate total daily hours — only count non-deletion entries (hoursWorked=0 are deletions).
	// For upserts (request with hoursWorked>0 that matches an existing row by paytype), accumulate
	// the EXISTING row's hours into upsertDeltas so the validator subtracts them from existingTotal.
	dailyGroups := make(map[string][]float64)
	deletionGroups := make(map[string]float64)
	upsertDeltas := make(map[string]float64)
	for _, req := range requests {
		key := fmt.Sprintf("%d-%d-%s", req.ProjectID, req.EmployeeID, req.Date)
		if req.HoursWorked == 0 {
			deletionGroups[key] = -1
			continue
		}
		dailyGroups[key] = append(dailyGroups[key], req.HoursWorked)

		// Upsert detection: if this request's paytype matches an existing row,
		// record the existing row's hours to subtract (replaced by the request's hours).
		// Use the SAME dayType default as the per-entry loop below ("Ngày thường") so the
		// constructed paytype matches the stored row. ConstructPaytype("") would instead
		// derive dayType from the weekday ("ngày nghỉ" on weekends) and miss the match,
		// leaving the upsert double-count un-subtracted.
		dayType := bulkDayTypeForValidation(req)
		date, err := timeutil.ParseBusinessDate(req.Date)
		if err == nil {
			if payType, err := s.paytypeConstructionService.ConstructPaytype(ctx, req.ProjectID, req.EmployeeID, date, req.HourType, dayType); err == nil {
				paytypeKey := fmt.Sprintf("%d-%d-%s-%s", req.ProjectID, req.EmployeeID, req.Date, payType)
				if existing, ok := existingByPaytypeMap[paytypeKey]; ok {
					upsertDeltas[key] += existing.HoursWorked
				}
			}
		}
	}
	bulkValidationErrors := s.validationService.ValidateBulkDailyHoursOptimized(ctx, dailyGroups, deletionGroups, upsertDeltas)
	errors = append(errors, bulkValidationErrors...)

	// Validate daytype consistency
	daytypeErrors := s.validationService.ValidateBulkDaytypeConsistency(ctx, bulkDaytypeEntries(requests))
	errors = append(errors, daytypeErrors...)

	// Collect non-deletion entries for bulk zero-rate validation
	var zeroRateEntries []BulkZeroRateEntry

	// Validate each entry for upsert-specific logic
	for _, req := range requests {
		date, err := timeutil.ParseBusinessDate(req.Date)
		if err != nil {
			errors = append(errors, PreviewError{
				EmployeeID: req.EmployeeID,
				Date:       req.Date,
				Message:    "Định dạng ngày không hợp lệ. Sử dụng định dạng YYYY-MM-DD",
			})
			continue
		}

		dayType := bulkDayTypeForValidation(req)

		payType, err := s.paytypeConstructionService.ConstructPaytype(ctx, req.ProjectID, req.EmployeeID, date, req.HourType, dayType)
		if err != nil {
			errors = append(errors, PreviewError{
				EmployeeID: req.EmployeeID,
				Date:       req.Date,
				Message:    fmt.Sprintf("Kết hợp loại giờ '%s' không hợp lệ với loại ngày '%s'", req.HourType, dayType),
			})
			continue
		}

		paytypeKey := fmt.Sprintf("%d-%d-%s-%s", req.ProjectID, req.EmployeeID, req.Date, payType)
		existingTimesheet, exists := existingByPaytypeMap[paytypeKey]

		if exists {
			if req.HoursWorked == 0 {
				if existingTimesheet.IsPaid() {
					detailedError := s.validationService.GenerateDetailedPaidTimesheetError(ctx, existingTimesheet)
					errors = append(errors, PreviewError{EmployeeID: req.EmployeeID, Date: req.Date, Message: detailedError})
					continue
				}
				if existingTimesheet.IsApproved() && userRole == "quanly" {
					errors = append(errors, PreviewError{
						EmployeeID: req.EmployeeID,
						Date:       req.Date,
						Message:    "Không thể xóa bảng chấm công đã được phê duyệt",
					})
					continue
				}
				continue
			}

			if existingTimesheet.IsPaid() {
				detailedError := s.validationService.GenerateDetailedPaidTimesheetError(ctx, existingTimesheet)
				errors = append(errors, PreviewError{EmployeeID: req.EmployeeID, Date: req.Date, Message: detailedError})
				continue
			}
			if existingTimesheet.IsApproved() && userRole == "quanly" {
				errors = append(errors, PreviewError{
					EmployeeID: req.EmployeeID,
					Date:       req.Date,
					Message:    "Không thể chỉnh sửa bảng chấm công đã được phê duyệt",
				})
				continue
			}
			if req.HoursWorked < 0 {
				errors = append(errors, PreviewError{
					EmployeeID: req.EmployeeID,
					Date:       req.Date,
					Message:    "Số giờ làm việc không thể là số âm",
				})
				continue
			}

			tempTimesheet := &domain.Timesheet{
				ProjectID:   req.ProjectID,
				EmployeeID:  req.EmployeeID,
				Date:        date,
				HoursWorked: req.HoursWorked,
				PayType:     payType,
			}
			if err := s.validationService.ValidateDaytypeConsistency(ctx, tempTimesheet); err != nil {
				errors = append(errors, PreviewError{EmployeeID: req.EmployeeID, Date: req.Date, Message: err.Error()})
				continue
			}
		} else {
			if req.HoursWorked == 0 {
				continue
			}
			timesheet := &domain.Timesheet{
				ProjectID:   req.ProjectID,
				EmployeeID:  req.EmployeeID,
				Date:        date,
				HoursWorked: req.HoursWorked,
				PayType:     payType,
			}
			if err := s.validationService.ValidateTimesheet(ctx, timesheet); err != nil {
				errors = append(errors, PreviewError{EmployeeID: req.EmployeeID, Date: req.Date, Message: err.Error()})
				continue
			}
		}

		zeroRateEntries = append(zeroRateEntries, BulkZeroRateEntry{
			ProjectID:  req.ProjectID,
			EmployeeID: req.EmployeeID,
			Date:       date,
			PayType:    payType,
		})
	}

	// Bulk zero-rate validation
	errors = append(errors, s.validationService.ValidateBulkZeroRates(ctx, zeroRateEntries)...)

	// Deduplicate errors
	errors = deduplicatePreviewErrors(errors)

	result := &PreviewTimesheetResult{
		Success: len(errors) == 0,
		Errors:  errors,
	}

	return result, nil
}

// ValidateBulkTimesheetEntries validates a batch of timesheet entries with complete business logic
func (s *TimesheetDomainService) ValidateBulkTimesheetEntries(ctx context.Context, entries []BulkCreateTimesheetEntry) []PreviewError {
	var errors []PreviewError

	seen := bulkDuplicateIndices(entries)

	for _, indices := range seen {
		if len(indices) > 1 {
			first := entries[indices[0]]
			errors = append(errors, PreviewError{
				EmployeeID: first.EmployeeID,
				Date:       first.Date,
				Message: fmt.Sprintf("Trùng lặp mục nhập trong yêu cầu: Nhân viên ID %d, Dự án ID %d, Ngày %s, Loại giờ '%s'",
					first.EmployeeID, first.ProjectID, first.Date, first.HourType),
			})
		}
	}

	dailyGroups := make(map[string][]float64)
	deletionGroups := make(map[string]float64)
	for _, req := range entries {
		key := fmt.Sprintf("%d-%d-%s", req.ProjectID, req.EmployeeID, req.Date)
		if req.HoursWorked == 0 {
			deletionGroups[key] = -1
			continue
		}
		dailyGroups[key] = append(dailyGroups[key], req.HoursWorked)
	}

	bulkValidationErrors := s.validationService.ValidateBulkDailyHoursOptimized(ctx, dailyGroups, deletionGroups, nil)
	errors = append(errors, bulkValidationErrors...)

	daytypeErrors := s.validationService.ValidateBulkDaytypeConsistency(ctx, bulkDaytypeEntries(entries))
	errors = append(errors, daytypeErrors...)

	return errors
}

// deduplicatePreviewErrors removes duplicate PreviewErrors (same EmployeeID + Date + Message).
func deduplicatePreviewErrors(errors []PreviewError) []PreviewError {
	seen := make(map[string]bool, len(errors))
	out := errors[:0]
	for _, e := range errors {
		key := fmt.Sprintf("%d|%s|%s", e.EmployeeID, e.Date, e.Message)
		if !seen[key] {
			seen[key] = true
			out = append(out, e)
		}
	}
	return out
}
