package events

import (
	"context"
	"log/slog"

	"api-server/internal/domain"
	"api-server/internal/infra/observability"
)

// CacheInvalidator defines the interface for cache invalidation
type CacheInvalidator interface {
	DeletePattern(ctx context.Context, pattern string) error
}

// CacheInvalidationHandler listens to domain events and invalidates relevant caches
type CacheInvalidationHandler struct {
	cache  CacheInvalidator
	logger *slog.Logger
}

// NewCacheInvalidationHandler creates a new cache invalidation event handler
func NewCacheInvalidationHandler(cache CacheInvalidator) *CacheInvalidationHandler {
	return &CacheInvalidationHandler{
		cache:  cache,
		logger: observability.GetLogger(),
	}
}

// Handle processes a domain event and invalidates relevant caches asynchronously
func (h *CacheInvalidationHandler) Handle(ctx context.Context, event domain.DomainEvent) error {
	// Determine which cache patterns to invalidate based on event type
	patterns := h.getCachePatternsForEvent(event.EventType())

	if len(patterns) == 0 {
		return nil
	}

	// Invalidate cache patterns asynchronously
	go func() {
		for _, pattern := range patterns {
			if err := h.cache.DeletePattern(context.Background(), pattern); err != nil {
				h.logger.Warn("Failed to invalidate cache pattern",
					"pattern", pattern,
					"event_type", event.EventType(),
					"error", err,
				)
			}
		}
	}()

	return nil
}

// cachePatternsByEventType maps each concrete domain event type the handler
// serves to the cache patterns invalidated for it. This is an explicit
// replacement of the previous strings.Contains routing: every event name below
// matched the old substring rules, and the invalidated pattern sets are
// identical. Event families that the old code listed (Bank, Loan, Lender,
// Ledger, Transaction, BulkTransfer, Settlement) have no publishers in the
// codebase today — no event name ever matched them — so they are omitted.
// Precedence notes preserved from the substring rules:
//   - ProjectEmployee* and ProjectEmployeesSynced hit the ProjectEmployee set,
//     not the plain Project set.
//   - EmployeeProjectAssignmentsRemoved contains "Project" (and precedes the
//     EmployeeAccess/Employee checks in the old switch), so it keeps the
//     Project set.
//   - EmployeeAccessGranted/Revoked keep the EmployeeAccess set, not Employee.
var cachePatternsByEventType = map[string][]string{
	// Project-Employee events impact both project- and employee-based dashboards
	"ProjectEmployeeCreated": {
		"projects:list*",
		"projects:count*",
		"employees:*",
		"dashboard:project_summary*",
		"dashboard:partner_project_summary*",
		"dashboard:employee*",
		"dashboard:*",
	},
	"ProjectEmployeeUpdated": {
		"projects:list*",
		"projects:count*",
		"employees:*",
		"dashboard:project_summary*",
		"dashboard:partner_project_summary*",
		"dashboard:employee*",
		"dashboard:*",
	},
	"ProjectEmployeesSynced": {
		"projects:list*",
		"projects:count*",
		"employees:*",
		"dashboard:project_summary*",
		"dashboard:partner_project_summary*",
		"dashboard:employee*",
		"dashboard:*",
	},

	// Settings events invalidate settings cache
	"SettingsCreated": {
		"settings:list:*",
		"settings:active:*",
		"settings:detail:*",
	},
	"SettingsUpdated": {
		"settings:list:*",
		"settings:active:*",
		"settings:detail:*",
	},
	"SettingsDeleted": {
		"settings:list:*",
		"settings:active:*",
		"settings:detail:*",
	},

	// Timesheet events invalidate summary stats, list cache and dashboard cache
	"TimesheetCreated":      timesheetInvalidationPatterns(),
	"TimesheetUpdated":      timesheetInvalidationPatterns(),
	"TimesheetDeleted":      timesheetInvalidationPatterns(),
	"TimesheetApproved":     timesheetInvalidationPatterns(),
	"TimesheetRejected":     timesheetInvalidationPatterns(),
	"TimesheetBulkApproved": timesheetInvalidationPatterns(),
	"TimesheetBulkRejected": timesheetInvalidationPatterns(),
	"TimesheetBulkReset":    timesheetInvalidationPatterns(),
	"TimesheetBulkCreated":  timesheetInvalidationPatterns(),

	// Payrate events affect payroll calculations and timesheet-derived dashboards
	"PayrateCreated": payrateInvalidationPatterns(),
	"PayrateUpdated": payrateInvalidationPatterns(),
	"PayrateDeleted": payrateInvalidationPatterns(),

	// Project events invalidate project list and dashboard caches
	"ProjectCreated": projectInvalidationPatterns(),
	"ProjectUpdated": projectInvalidationPatterns(),
	"ProjectDeleted": projectInvalidationPatterns(),
	// EmployeeProjectAssignmentsRemoved: kept on the Project set (see precedence notes above).
	"EmployeeProjectAssignmentsRemoved": projectInvalidationPatterns(),
	"ProjectAccessGranted":              projectInvalidationPatterns(),
	"ProjectAccessRevoked":              projectInvalidationPatterns(),

	// Employee access grant/revoke (self-service claim "Yêu cầu quản lý",
	// PAYSUB-90 project claim/release, admin grants, PAYSUB-134 row removal)
	// changes both the employee view AND which projects contribute rows to
	// it — the derived is_claimed / scope=mine / partner-summary numbers
	// move with every access change, so the project list microcaches must
	// drop too (PAYSUB-155).
	"EmployeeAccessGranted": employeeAccessInvalidationPatterns(),
	"EmployeeAccessRevoked": employeeAccessInvalidationPatterns(),

	// Employee events invalidate employee list and dashboard caches
	"EmployeeCreated":        employeeInvalidationPatterns(),
	"EmployeeUpdated":        employeeInvalidationPatterns(),
	"EmployeeDeleted":        employeeInvalidationPatterns(),
	"EmployeeNameUpdated":    employeeInvalidationPatterns(),
	"EmployeeProfileUpdated": employeeInvalidationPatterns(),

	// Asset events (e.g., uploaded files) may be cached in the future
	"AssetCreated": {"assets:*"},
	"AssetDeleted": {"assets:*"},
}

func timesheetInvalidationPatterns() []string {
	return []string{
		"timesheets:summary:*",
		"timesheets:list:*",
		"dashboard:*",
	}
}

func payrateInvalidationPatterns() []string {
	return []string{
		"timesheets:summary:*",
		"timesheets:list:*",
		"dashboard:*",
	}
}

func projectInvalidationPatterns() []string {
	return []string{
		"projects:list*",
		"projects:count*",
		"dashboard:project_summary*",
		"dashboard:partner_project_summary*",
		"dashboard:*",
	}
}

func employeeAccessInvalidationPatterns() []string {
	return []string{
		"employees:*",
		"projects:list*",
		"projects:count*",
		"projects:partner_summary*",
		"dashboard:employee*",
		"dashboard:*",
	}
}

func employeeInvalidationPatterns() []string {
	return []string{
		// Employee list microcache
		"employees:*",
		// Employee summary caches
		"dashboard:employee*",
		"dashboard:employees_summary*",
		"dashboard:employees_summary_creator*",
		// Any other dashboard slices that depend on employees
		"dashboard:*",
	}
}

// CanHandle returns true if this handler can process the given event type
func (h *CacheInvalidationHandler) CanHandle(eventType string) bool {
	// Handle events that affect cached data
	_, ok := cachePatternsByEventType[eventType]
	return ok
}

// getCachePatternsForEvent maps event types to cache patterns that need invalidation
func (h *CacheInvalidationHandler) getCachePatternsForEvent(eventType string) []string {
	return cachePatternsByEventType[eventType]
}
