package timesheet

import (
	"context"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"time"

	"api-server/internal/app/services/infrastructure"
	"api-server/internal/constants"
	"api-server/internal/domain"
	infraports "api-server/internal/domain/ports/infrastructure"
	domainServices "api-server/internal/domain/services"
	"api-server/internal/infra/observability"
)

// TimesheetService demonstrates the new orchestration-only pattern
type TimesheetService struct {
	// Repositories for data access
	timesheetRepo       domain.TimesheetRepository
	employeeRepo        domain.EmployeeRepository
	projectRepo         domain.ProjectRepository
	projectEmployeeRepo domain.ProjectEmployeeRepository
	payrateRepo         domain.PayrateRepository

	// Domain services for business logic
	validationService          *domainServices.TimesheetValidationService
	calculationService         *domainServices.PayrollCalculationService
	assignmentService          *domainServices.EmployeeAssignmentService
	paytypeConstructionService *domainServices.PaytypeConstructionService
	timesheetDomainService     *domainServices.TimesheetDomainService

	// Bulk operations service
	bulkOperations *BulkOperations

	// Infrastructure services
	transactionManager *infrastructure.TransactionManager
	events             domain.EventBus
	cache              infraports.CachePort
	logger             *slog.Logger
}

// NewTimesheetService creates a new timesheet service (orchestration only)
func NewTimesheetService(
	timesheetRepo domain.TimesheetRepository,
	employeeRepo domain.EmployeeRepository,
	projectRepo domain.ProjectRepository,
	projectEmployeeRepo domain.ProjectEmployeeRepository,
	payrateRepo domain.PayrateRepository,
	transactionManager *infrastructure.TransactionManager,
	cache infraports.CachePort,
	events domain.EventBus,
) *TimesheetService {
	// Initialize domain services
	validationService := domainServices.NewTimesheetValidationService(timesheetRepo, projectEmployeeRepo, payrateRepo, employeeRepo, projectRepo, cache)
	calculationService := domainServices.NewPayrollCalculationService(timesheetRepo, payrateRepo, employeeRepo)
	assignmentService := domainServices.NewEmployeeAssignmentService(projectEmployeeRepo, employeeRepo, projectRepo, timesheetRepo)
	paytypeConstructionService := domainServices.NewPaytypeConstructionService(projectEmployeeRepo)
	timesheetDomainService := domainServices.NewTimesheetDomainService(timesheetRepo, projectEmployeeRepo, payrateRepo, employeeRepo, projectRepo, validationService, calculationService, paytypeConstructionService)

	// Initialize bulk operations with transaction support
	bulkOperations := NewBulkOperations(timesheetRepo, transactionManager)

	return &TimesheetService{
		timesheetRepo:              timesheetRepo,
		employeeRepo:               employeeRepo,
		projectRepo:                projectRepo,
		projectEmployeeRepo:        projectEmployeeRepo,
		payrateRepo:                payrateRepo,
		validationService:          validationService,
		calculationService:         calculationService,
		assignmentService:          assignmentService,
		paytypeConstructionService: paytypeConstructionService,
		timesheetDomainService:     timesheetDomainService,
		bulkOperations:             bulkOperations,
		transactionManager:         transactionManager,
		events:                     events,
		cache:                      cache,
		logger:                     observability.GetLogger(),
	}
}

// ApproveTimesheet orchestrates timesheet approval
func (s *TimesheetService) ApproveTimesheet(ctx context.Context, timesheetID uint, approvedBy uint) error {
	err := s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		// Approve timesheet using domain service (includes validation)
		return s.timesheetDomainService.ApproveTimesheet(txCtx, timesheetID, approvedBy)
	})

	if err != nil {
		return err
	}

	// Get timesheet to publish event (cache will be invalidated asynchronously by event handler)
	timesheet, err := s.timesheetRepo.GetByID(ctx, timesheetID)
	if err == nil {
		var employeeName, projectName string
		if timesheet.Employee != nil {
			employeeName = timesheet.Employee.Fullname
		}
		if timesheet.Project != nil {
			projectName = timesheet.Project.Name
		}
		event := domain.NewTimesheetApprovedEvent(ctx, timesheet.ID, timesheet.EmployeeID, timesheet.ProjectID, approvedBy, employeeName, projectName)
		if publishErr := s.events.Publish(ctx, event); publishErr != nil {
			s.logger.Warn("Failed to publish TimesheetApprovedEvent", "timesheet_id", timesheet.ID, "error", publishErr)
		}
	}

	return nil
}

// RejectTimesheet orchestrates timesheet rejection
func (s *TimesheetService) RejectTimesheet(ctx context.Context, timesheetID uint, rejectionReason string, rejectedBy uint) error {
	err := s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		// Reject timesheet using domain service (includes validation)
		return s.timesheetDomainService.RejectTimesheet(txCtx, timesheetID, rejectedBy, rejectionReason)
	})

	if err != nil {
		return err
	}

	// Get timesheet to publish event (cache will be invalidated asynchronously by event handler)
	timesheet, err := s.timesheetRepo.GetByID(ctx, timesheetID)
	if err == nil {
		var employeeName, projectName string
		if timesheet.Employee != nil {
			employeeName = timesheet.Employee.Fullname
		}
		if timesheet.Project != nil {
			projectName = timesheet.Project.Name
		}
		event := domain.NewTimesheetRejectedEvent(ctx, timesheet.ID, timesheet.EmployeeID, timesheet.ProjectID, rejectedBy, employeeName, projectName)
		if publishErr := s.events.Publish(ctx, event); publishErr != nil {
			s.logger.Warn("Failed to publish TimesheetRejectedEvent", "timesheet_id", timesheet.ID, "error", publishErr)
		}
	}

	return nil
}

// GetTimesheet orchestrates single timesheet retrieval (simple delegation)
func (s *TimesheetService) GetTimesheet(ctx context.Context, timesheetID uint) (*domain.Timesheet, error) {
	// Simple delegation to repository - no business logic needed
	return s.timesheetRepo.GetByID(ctx, timesheetID)
}

// GetTimesheetsByEmployee orchestrates data retrieval (simple delegation)
func (s *TimesheetService) GetTimesheetsByEmployee(ctx context.Context, employeeID uint, fromDate, toDate time.Time) ([]*domain.Timesheet, error) {
	// Simple delegation to repository - no business logic needed
	return s.timesheetRepo.GetByEmployeeAndPeriod(ctx, employeeID, fromDate, toDate)
}

// GetEntryTableData orchestrates entry table data retrieval (simple delegation)
func (s *TimesheetService) GetEntryTableData(ctx context.Context, projectID uint, employeeIDs []uint, fromDate, toDate time.Time) ([]*domain.Timesheet, error) {
	// Simple delegation to repository - no business logic needed
	return s.timesheetRepo.GetEntryTableData(ctx, projectID, employeeIDs, fromDate, toDate)
}

// GetPayrollSummary orchestrates payroll summary generation
func (s *TimesheetService) GetPayrollSummary(ctx context.Context, fromDate, toDate time.Time) (*domain.PayrollSummary, error) {
	// 1. Validate payroll period using domain service
	if err := s.calculationService.ValidatePayrollPeriod(ctx, fromDate, toDate); err != nil {
		return nil, err
	}

	// 2. Generate summary using domain service
	return s.calculationService.GetPayrollSummary(ctx, fromDate, toDate)
}

// invalidateTimesheetCaches drops the timesheet list and summary caches after a
// mutation. Mechanism decision: this direct synchronous invalidation is kept
// even though Timesheet* domain events also reach the cache-invalidation event
// handler, because the handler invalidates asynchronously (in a goroutine), so
// a read immediately following the mutation could still observe stale data.
// Every site here publishes a Timesheet* event as well; the direct pair stays
// as the freshness guarantee, the event remains for other subscribers.
func (s *TimesheetService) invalidateTimesheetCaches(ctx context.Context) {
	_ = s.cache.InvalidatePattern(ctx, "timesheets:list:*")
	_ = s.cache.InvalidatePattern(ctx, "timesheets:summary:*")
}

// BulkApproveTimesheets orchestrates bulk operations
func (s *TimesheetService) BulkApproveTimesheets(ctx context.Context, timesheetIDs []uint, approvedBy uint) (*domain.BulkOperationResult, error) {
	result, err := s.bulkOperations.BulkApprove(ctx, timesheetIDs, approvedBy, "")
	if err != nil {
		return nil, err
	}

	s.invalidateTimesheetCaches(ctx)

	// Publish bulk approved event for other subscribers
	event := domain.NewTimesheetBulkApprovedEvent(ctx, len(timesheetIDs), nil, approvedBy)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish TimesheetBulkApprovedEvent", "count", len(timesheetIDs), "error", err)
	}

	return result, nil
}

// GetEmployeeTimesheetSummary orchestrates employee timesheet summary retrieval
func (s *TimesheetService) GetEmployeeTimesheetSummary(ctx context.Context, employeeID uint, filters domain.TimesheetFilters) (*domain.EmployeeTimesheetSummary, error) {
	// Get employee details first
	employee, err := s.employeeRepo.GetByID(ctx, employeeID)
	if err != nil {
		return nil, err
	}

	// Get timesheets for the employee with filters
	filters.EmployeeID = &employeeID
	timesheets, err := s.timesheetRepo.List(ctx, filters)
	if err != nil {
		return nil, err
	}

	// Calculate summary data
	summary := &domain.EmployeeTimesheetSummary{
		EmployeeID:   employeeID,
		EmployeeName: employee.Fullname,
		TotalHours:   make(map[string]float64),
		TotalAmount:  0,
	}

	var totalHours float64
	var totalWorkingDays int
	var lastDate *time.Time

	for _, timesheet := range timesheets {
		// Aggregate by hour type (extracted from paytype)
		_, _, hourType := s.ParsePaytype(timesheet.PayType)
		summary.TotalHours[hourType] += timesheet.HoursWorked
		totalHours += timesheet.HoursWorked
		summary.TotalAmount += timesheet.Amount

		// Count entries by status
		switch timesheet.Status {
		case domain.TimesheetStatusPendingApproval:
			summary.PendingEntries++
		case domain.TimesheetStatusApproved:
			summary.ApprovedEntries++
		case domain.TimesheetStatusRejected:
			summary.RejectedEntries++
		}
		summary.TotalEntries++

		// Track latest date
		if lastDate == nil || timesheet.Date.After(*lastDate) {
			lastDate = &timesheet.Date
		}
		totalWorkingDays++
	}

	// Calculate averages
	if totalWorkingDays > 0 {
		summary.AverageHoursPerDay = totalHours / float64(totalWorkingDays)
		summary.WorkingDays = totalWorkingDays
	}

	// Format last entry date
	if lastDate != nil {
		formatted := lastDate.Format("2006-01-02")
		summary.LastEntryDate = &formatted
	}

	return summary, nil
}

// ListTimesheets orchestrates timesheet listing with pagination
func (s *TimesheetService) ListTimesheets(ctx context.Context, filters domain.TimesheetFilters) ([]*domain.Timesheet, error) {
	// Apply a short-lived microcache for high-traffic list endpoints.
	// Only cache when a sensible limit is provided to avoid unbounded payloads.
	if filters.Limit > 0 {
		cacheKey := s.generateListCacheKey(filters)

		var cached []*domain.Timesheet
		if err := s.cache.Get(ctx, cacheKey, &cached); err == nil && len(cached) > 0 {
			return cached, nil
		}

		result, err := s.timesheetRepo.List(ctx, filters)
		if err != nil {
			return nil, err
		}

		if len(result) > 0 {
			_ = s.cache.Set(ctx, cacheKey, result, constants.TimesheetListCacheTTL)
		}

		return result, nil
	}

	// Fallback: no limit provided, delegate directly.
	return s.timesheetRepo.List(ctx, filters)
}

// CountTimesheets orchestrates timesheet counting
func (s *TimesheetService) CountTimesheets(ctx context.Context, filters domain.TimesheetFilters) (int64, error) {
	// Simple delegation to repository - no business logic needed
	return s.timesheetRepo.Count(ctx, filters)
}

func (s *TimesheetService) UpdateTimesheet(ctx context.Context, timesheetID uint, updates *domain.Timesheet, updatedBy uint) error {
	err := s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		// 1. Check if timesheet is paid (must be first validation)
		if err := s.validationService.ValidateTimesheetNotPaid(txCtx, timesheetID); err != nil {
			return err
		}

		// 2. Validate update using domain service
		if err := s.validationService.ValidateTimesheet(txCtx, updates); err != nil {
			return err
		}

		// 3. Calculate amount using domain service if hours changed
		if updates.HoursWorked > 0 {
			amount, err := s.calculationService.CalculateTimesheetAmount(txCtx, updates)
			if err != nil {
				return err
			}
			updates.Amount = amount
		}

		// 4. Set audit fields
		updates.CreatedBy = updatedBy

		// 5. Update timesheet using repository
		updates.ID = timesheetID
		return s.timesheetRepo.Update(txCtx, updates)
	})

	if err != nil {
		return err
	}

	// Get updated timesheet to publish event
	timesheet, err := s.timesheetRepo.GetByID(ctx, timesheetID)
	if err == nil {
		// Publish domain event (cache will be invalidated asynchronously by event handler)
		event := domain.NewTimesheetUpdatedEvent(ctx, timesheet, nil)
		if publishErr := s.events.Publish(ctx, event); publishErr != nil {
			s.logger.Warn("Failed to publish TimesheetUpdatedEvent", "timesheet_id", timesheet.ID, "error", publishErr)
		}
	}

	return nil
}

// CreateTimesheet orchestrates timesheet creation with day type and hour type
func (s *TimesheetService) CreateTimesheet(ctx context.Context, timesheet *domain.Timesheet, hourType string, dayType string, createdBy uint, userRole string) (*domain.Timesheet, error) {
	var result *domain.Timesheet

	// Orchestrate the operation within a transaction
	err := s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		// 1. Construct paytype using domain service
		payType, err := s.paytypeConstructionService.ConstructPaytype(txCtx, timesheet.ProjectID, timesheet.EmployeeID, timesheet.Date, hourType, dayType)
		if err != nil {
			return err
		}
		timesheet.PayType = payType

		// 2. Validate timesheet using domain service
		if err := s.validationService.ValidateTimesheet(txCtx, timesheet); err != nil {
			return err
		}

		// 3. Calculate amount using domain service
		amount, err := s.calculationService.CalculateTimesheetAmount(txCtx, timesheet)
		if err != nil {
			return err
		}
		timesheet.Amount = amount

		// 4. Set audit fields and status using domain service
		timesheet.CreatedBy = createdBy
		if err := s.timesheetDomainService.SetInitialTimesheetStatus(txCtx, timesheet, createdBy, userRole); err != nil {
			return err
		}

		// 5. Create timesheet using repository
		return s.timesheetRepo.Create(txCtx, timesheet)
	})

	if err != nil {
		return nil, err
	}

	result = timesheet

	// Publish domain event
	event := domain.NewTimesheetCreatedEvent(ctx, timesheet)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish TimesheetCreatedEvent", "timesheet_id", result.ID, "error", err)
	}

	return result, nil
}

// BulkApprove orchestrates bulk approval of timesheets
func (s *TimesheetService) BulkApprove(ctx context.Context, timesheetIDs []uint, approvedBy uint) (*domain.BulkOperationResult, error) {
	return s.BulkApproveTimesheets(ctx, timesheetIDs, approvedBy)
}

// BulkReject orchestrates bulk rejection of timesheets
func (s *TimesheetService) BulkReject(ctx context.Context, timesheetIDs []uint, rejectionReason string, rejectedBy uint) error {
	err := s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		for _, timesheetID := range timesheetIDs {
			// 1. Validate each timesheet using domain service
			if err := s.validationService.CanRejectTimesheet(txCtx, timesheetID); err != nil {
				return err
			}

			// 2. Update timesheet status using repository
			if err := s.timesheetRepo.Reject(txCtx, timesheetID, rejectionReason); err != nil {
				return err
			}
		}
		return nil
	})

	if err != nil {
		return err
	}

	s.invalidateTimesheetCaches(ctx)

	// Publish bulk rejected event after transaction
	event := domain.NewTimesheetBulkRejectedEvent(ctx, len(timesheetIDs), nil, rejectedBy)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish TimesheetBulkRejectedEvent", "count", len(timesheetIDs), "error", err)
	}

	return nil
}

// BulkReset orchestrates bulk reset of timesheets back to pending approval
func (s *TimesheetService) BulkReset(ctx context.Context, timesheetIDs []uint, resetBy uint) error {
	err := s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		for _, timesheetID := range timesheetIDs {
			// Reset timesheet using domain service (includes validation)
			if err := s.timesheetDomainService.ResetTimesheet(txCtx, timesheetID); err != nil {
				return err
			}
		}
		return nil
	})

	if err != nil {
		return err
	}

	s.invalidateTimesheetCaches(ctx)

	// Publish bulk reset event after transaction
	event := domain.NewTimesheetBulkResetEvent(ctx, len(timesheetIDs), nil, resetBy)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish TimesheetBulkResetEvent", "count", len(timesheetIDs), "error", err)
	}

	return nil
}

// ResetAllTimesheets resets every approved, unpaid timesheet back to pending
// approval (admin "Huỷ duyệt hết"). Paid timesheets are excluded by the
// repository predicate. Returns the number of timesheets reset.
func (s *TimesheetService) ResetAllTimesheets(ctx context.Context, resetBy uint) (int64, error) {
	reset, err := s.timesheetRepo.ResetAllApproved(ctx)
	if err != nil {
		return 0, err
	}

	s.invalidateTimesheetCaches(ctx)

	// Publish bulk reset event after the update
	event := domain.NewTimesheetBulkResetEvent(ctx, int(reset), nil, resetBy)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish TimesheetBulkResetEvent", "count", reset, "error", err)
	}

	return reset, nil
}

// GetTimesheetsByProject orchestrates timesheet retrieval by project
func (s *TimesheetService) GetTimesheetsByProject(ctx context.Context, projectID uint, fromDate, toDate time.Time) ([]*domain.Timesheet, error) {
	// Simple delegation to repository - no business logic needed
	filters := domain.TimesheetFilters{
		ProjectIDs: []uint{projectID},
		FromDate:   &fromDate,
		ToDate:     &toDate,
	}
	return s.timesheetRepo.List(ctx, filters)
}

// DeleteTimesheet orchestrates timesheet deletion
func (s *TimesheetService) DeleteTimesheet(ctx context.Context, timesheetID uint, deletedBy uint) error {
	// Get timesheet before deletion for event
	timesheet, err := s.timesheetRepo.GetByID(ctx, timesheetID)
	if err != nil {
		return err
	}

	err = s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		// 1. Check if timesheet is paid (must be first validation)
		if err := s.validationService.ValidateTimesheetNotPaid(txCtx, timesheetID); err != nil {
			return err
		}

		// 2. Delete timesheet using repository
		return s.timesheetRepo.Delete(txCtx, timesheetID)
	})

	if err != nil {
		return err
	}

	// Publish domain event
	event := domain.NewTimesheetDeletedEvent(ctx, timesheet)
	if err := s.events.Publish(ctx, event); err != nil {
		s.logger.Warn("Failed to publish TimesheetDeletedEvent", "timesheet_id", timesheetID, "error", err)
	}

	return err
}

// ParsePaytype orchestrates paytype parsing (delegates to validation service)
func (s *TimesheetService) ParsePaytype(paytype string) (position, dayType, hourType string) {
	// Parse the paytype format: {position}.{dayType}.{hourType}
	// All values are customer-entered, no hardcoded defaults
	parts := strings.Split(paytype, ".")

	switch len(parts) {
	case 3:
		position = parts[0]
		dayType = parts[1]
		hourType = parts[2]
	case 2:
		position = ""
		dayType = parts[0]
		hourType = parts[1]
	case 1:
		position = ""
		dayType = ""
		hourType = parts[0]
	default:
		position = ""
		dayType = ""
		hourType = ""
	}

	return position, dayType, hourType
}

// GetSummaryStats orchestrates summary statistics retrieval with caching
func (s *TimesheetService) GetSummaryStats(ctx context.Context, filters domain.TimesheetFilters) (*domain.TimesheetSummaryStats, error) {
	// Generate cache key from filters
	cacheKey := s.generateSummaryStatsCacheKey(filters)

	// Try to get from cache
	var stats domain.TimesheetSummaryStats
	err := s.cache.Get(ctx, cacheKey, &stats)
	if err == nil {
		// Cache hit
		return &stats, nil
	}

	// Cache miss - fetch from database
	result, err := s.timesheetRepo.GetSummaryStats(ctx, filters)
	if err != nil {
		return nil, err
	}

	// Cache the result for 5 minutes
	_ = s.cache.Set(ctx, cacheKey, result, constants.TimesheetSummaryCacheTTL)

	return result, nil
}

// generateSummaryStatsCacheKey creates a deterministic cache key from filters
func (s *TimesheetService) generateSummaryStatsCacheKey(filters domain.TimesheetFilters) string {
	// v2: added totalHours/totalAmount — old cached entries lack them, so the
	// version bump prevents five minutes of zeroed KPI cells after deploy.
	params := []string{"summary_stats_v2"}

	// Include relevant filter values in cache key
	if len(filters.ProjectIDs) > 0 {
		projectIDs := append([]uint(nil), filters.ProjectIDs...)
		sort.Slice(projectIDs, func(i, j int) bool { return projectIDs[i] < projectIDs[j] })
		projectIDsStr := make([]string, len(projectIDs))
		for i, id := range projectIDs {
			projectIDsStr[i] = fmt.Sprintf("%d", id)
		}
		params = append(params, "projects", strings.Join(projectIDsStr, ","))
	}
	if filters.EmployeeID != nil {
		params = append(params, "employee", fmt.Sprintf("%d", *filters.EmployeeID))
	}
	if len(filters.TimesheetStatus) > 0 {
		statusStr := make([]string, len(filters.TimesheetStatus))
		for i, status := range filters.TimesheetStatus {
			statusStr[i] = string(status)
		}
		sort.Strings(statusStr)
		params = append(params, "status", strings.Join(statusStr, ","))
	}
	if len(filters.PaymentStatus) > 0 {
		paymentStatusStr := make([]string, len(filters.PaymentStatus))
		for i, status := range filters.PaymentStatus {
			paymentStatusStr[i] = string(status)
		}
		sort.Strings(paymentStatusStr)
		params = append(params, "payment", strings.Join(paymentStatusStr, ","))
	}
	if len(filters.PayType) > 0 {
		payTypes := append([]string(nil), filters.PayType...)
		sort.Strings(payTypes)
		params = append(params, "paytypes", strings.Join(payTypes, ","))
	}
	if filters.PayrateID != nil {
		params = append(params, "payrate", fmt.Sprintf("%d", *filters.PayrateID))
	}
	// The query builders apply Search to list, grouped, and summary queries;
	// omitting it here would make different searches share one cache entry.
	if filters.Search != "" {
		params = append(params, "search", strings.ToLower(strings.TrimSpace(filters.Search)))
	}
	if filters.CreatedBy != nil {
		params = append(params, "created_by", fmt.Sprintf("%d", *filters.CreatedBy))
	}
	if filters.ApprovedBy != nil {
		params = append(params, "approved_by", fmt.Sprintf("%d", *filters.ApprovedBy))
	}
	if filters.EmployeeCreatedBy != nil {
		params = append(params, "employee_created_by", fmt.Sprintf("%d", *filters.EmployeeCreatedBy))
	}
	if filters.EmployeeAssignedByPartner != nil {
		params = append(params, "employee_assigned_by_partner", fmt.Sprintf("%d", *filters.EmployeeAssignedByPartner))
	}
	if filters.Date != nil {
		params = append(params, "date", filters.Date.Format("2006-01-02"))
	}
	if filters.FromDate != nil {
		params = append(params, "from", filters.FromDate.Format("2006-01-02"))
	}
	if filters.ToDate != nil {
		params = append(params, "to", filters.ToDate.Format("2006-01-02"))
	}
	if filters.PendingApproval {
		params = append(params, "pending_approval", "true")
	}
	if filters.Limit > 0 {
		params = append(params, "limit", fmt.Sprintf("%d", filters.Limit))
	}
	if filters.Offset > 0 {
		params = append(params, "offset", fmt.Sprintf("%d", filters.Offset))
	}
	if filters.SortBy != "" {
		params = append(params, "sort_by", filters.SortBy)
	}
	if filters.SortOrder != "" {
		params = append(params, "sort_order", filters.SortOrder)
	}

	// Generate cache key: timesheets:summary:{param1}:{param2}:...
	key := "timesheets:summary"
	for _, param := range params {
		key = fmt.Sprintf("%s:%s", key, param)
	}
	return key
}

// generateListCacheKey reuses the summary filters but with a different prefix
// to provide microcaching for list endpoints.
func (s *TimesheetService) generateListCacheKey(filters domain.TimesheetFilters) string {
	summaryKey := s.generateSummaryStatsCacheKey(filters)
	// summaryKey always starts with "timesheets:summary"
	return strings.Replace(summaryKey, "timesheets:summary", "timesheets:list", 1)
}

// BulkCreateTimesheets orchestrates bulk timesheet creation
func (s *TimesheetService) BulkCreateTimesheets(ctx context.Context, requests []domainServices.BulkCreateTimesheetEntry, createdBy uint, userRole string) (*domainServices.BulkCreateTimesheetResult, error) {
	var result *domainServices.BulkCreateTimesheetResult

	// Orchestrate the operation within a transaction
	err := s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		// Process requests through domain service (handles all business logic including status setting)
		domainResult, err := s.timesheetDomainService.BulkCreateTimesheets(txCtx, requests, createdBy, userRole)
		if err != nil {
			return err
		}

		result = domainResult
		return nil
	})

	if err != nil {
		return nil, err
	}

	// Publish bulk created event after transaction
	if len(result.CreatedTimesheets) > 0 {
		event := domain.NewTimesheetBulkCreatedEvent(ctx, len(result.CreatedTimesheets), nil, createdBy)
		if err := s.events.Publish(ctx, event); err != nil {
			s.logger.Warn("Failed to publish TimesheetBulkCreatedEvent", "count", len(result.CreatedTimesheets), "error", err)
		}
	}

	return result, nil
}

// BulkCreateTimesheetsInTransaction applies the bulk operation to an existing
// transaction supplied through ctx. It is used by BCC replacement so deleting
// stale rows and inserting replacements share one commit boundary.
func (s *TimesheetService) BulkCreateTimesheetsInTransaction(
	ctx context.Context,
	requests []domainServices.BulkCreateTimesheetEntry,
	createdBy uint,
	userRole string,
) (*domainServices.BulkCreateTimesheetResult, error) {
	if txCtx, ok := domain.GetTransactionFromContext(ctx); !ok || txCtx.TX == nil {
		return nil, fmt.Errorf("BulkCreateTimesheetsInTransaction requires an active transaction")
	}
	result, err := s.timesheetDomainService.BulkCreateTimesheets(ctx, requests, createdBy, userRole)
	if err != nil {
		return nil, err
	}
	if len(result.CreatedTimesheets) > 0 {
		createdCount := len(result.CreatedTimesheets)
		domain.RegisterAfterCommit(ctx, func() {
			event := domain.NewTimesheetBulkCreatedEvent(context.Background(), createdCount, nil, createdBy)
			if err := s.events.Publish(context.Background(), event); err != nil {
				s.logger.Warn("Failed to publish TimesheetBulkCreatedEvent", "count", createdCount, "error", err)
			}
		})
	}
	return result, nil
}

// PreviewTimesheets performs dry-run validation for bulk timesheet creation
func (s *TimesheetService) PreviewTimesheets(ctx context.Context, requests []domainServices.BulkCreateTimesheetEntry, createdBy uint, userRole string) (*domainServices.PreviewTimesheetResult, error) {
	// Call domain service for validation (no transaction needed since no DB operations)
	result, err := s.timesheetDomainService.PreviewTimesheets(ctx, requests, createdBy, userRole)
	if err != nil {
		return nil, err
	}

	return result, nil
}

// RecalculateTimesheetsForAssignment recalculates editable timesheets after
// an assignment update (position change moves the payrate bucket). Only
// recalculates timesheets on or after the assignment's StartDate —
// assignments have no end date, so the window is open-ended — and only
// editable rows (pending approval or rejected, payment still pending).
func (s *TimesheetService) RecalculateTimesheetsForAssignment(ctx context.Context, assignment *domain.ProjectEmployee, updatedBy uint) error {
	return s.transactionManager.WithTransaction(ctx, func(txCtx context.Context) error {
		filters := domain.TimesheetFilters{
			ProjectIDs:      []uint{assignment.ProjectID},
			EmployeeID:      &assignment.EmployeeID,
			FromDate:        &assignment.StartDate,
			TimesheetStatus: []domain.TimesheetStatus{domain.TimesheetStatusPendingApproval, domain.TimesheetStatusRejected},
			PaymentStatus:   []domain.PaymentStatus{domain.PaymentStatusPending},
		}

		timesheets, err := s.timesheetRepo.List(txCtx, filters)
		if err != nil {
			return fmt.Errorf("failed to list editable timesheets: %w", err)
		}

		if len(timesheets) == 0 {
			return nil // No timesheets to recalculate
		}

		// Recalculate each timesheet using the updated assignment's position
		var timesheetsToUpdate []*domain.Timesheet
		var recalcErrors []error

		for _, timesheet := range timesheets {
			// Extract day type and hour type from existing paytype
			_, dayType, hourType := s.ParsePaytype(timesheet.PayType)

			// Reconstruct paytype with the updated assignment's position
			newPayType, err := s.paytypeConstructionService.ConstructPaytype(
				txCtx, assignment.ProjectID, assignment.EmployeeID, timesheet.Date, hourType, dayType,
			)
			if err != nil {
				recalcErrors = append(recalcErrors, fmt.Errorf("timesheet %d: failed to reconstruct paytype: %w", timesheet.ID, err))
				continue
			}

			// Only recalculate if paytype actually changed
			if newPayType == timesheet.PayType {
				continue
			}

			// Update paytype
			timesheet.PayType = newPayType

			// Recalculate amount using domain service
			amount, err := s.calculationService.CalculateTimesheetAmount(txCtx, timesheet)
			if err != nil {
				recalcErrors = append(recalcErrors, fmt.Errorf("timesheet %d: failed to calculate amount: %w", timesheet.ID, err))
				continue
			}

			// Update timesheet with new payrate and amount
			timesheet.Amount = amount
			timesheetsToUpdate = append(timesheetsToUpdate, timesheet)
		}

		// Log any recalculation errors (non-critical)
		if len(recalcErrors) > 0 {
			for _, recalcErr := range recalcErrors {
				s.logger.Warn("Timesheet recalculation error", "error", recalcErr)
			}
		}

		// Batch update all timesheets that changed
		if len(timesheetsToUpdate) > 0 {
			if err := s.timesheetRepo.BulkUpdate(txCtx, timesheetsToUpdate); err != nil {
				return fmt.Errorf("failed to bulk update timesheets: %w", err)
			}

			s.logger.Info("Recalculated timesheets for assignment update",
				"assignmentID", assignment.ID,
				"updatedBy", updatedBy,
				"count", len(timesheetsToUpdate),
			)
		}

		return nil
	})
}

// ListGroupedByEmployee retrieves timesheets grouped by employee with server-side pagination
// This ensures consistent pagination by employee (not by individual timesheet entries)
func (s *TimesheetService) ListGroupedByEmployee(ctx context.Context, filters domain.TimesheetFilters) ([]domain.EmployeeGroupResult, []*domain.Timesheet, int64, error) {
	// Microcache the grouped view (distinct-employee count + aggregate + row
	// fetch + relation loads). The key includes partner scoping and every data
	// filter, and lives under "timesheets:list:grouped*" so existing
	// Timesheet/Payrate event invalidation ("timesheets:list:*") clears it.
	cacheKey := s.generateGroupedCacheKey(filters)

	var cached groupedTimesheetsCacheEntry
	if err := s.cache.Get(ctx, cacheKey, &cached); err == nil && len(cached.Groups) > 0 {
		return cached.Groups, cached.Timesheets, cached.Total, nil
	}

	groups, timesheets, total, err := s.timesheetRepo.ListGroupedByEmployee(ctx, filters)
	if err != nil {
		return nil, nil, 0, err
	}

	if len(groups) > 0 {
		_ = s.cache.Set(ctx, cacheKey, groupedTimesheetsCacheEntry{
			Groups:     groups,
			Timesheets: timesheets,
			Total:      total,
		}, constants.GroupedTimesheetsCacheTTL)
	}

	return groups, timesheets, total, nil
}

// groupedTimesheetsCacheEntry is the cached shape of ListGroupedByEmployee.
type groupedTimesheetsCacheEntry struct {
	Groups     []domain.EmployeeGroupResult `json:"groups"`
	Timesheets []*domain.Timesheet          `json:"timesheets"`
	Total      int64                        `json:"total"`
}

// generateGroupedCacheKey reuses the summary filter key (which includes
// partner-scoping fields) under the grouped-list prefix.
func (s *TimesheetService) generateGroupedCacheKey(filters domain.TimesheetFilters) string {
	summaryKey := s.generateSummaryStatsCacheKey(filters)
	return strings.Replace(summaryKey, "timesheets:summary", "timesheets:list:grouped", 1)
}

// CountDistinctEmployees returns the count of distinct employees matching filters
func (s *TimesheetService) CountDistinctEmployees(ctx context.Context, filters domain.TimesheetFilters) (int64, error) {
	// Simple delegation to repository - no business logic needed
	return s.timesheetRepo.CountDistinctEmployees(ctx, filters)
}
