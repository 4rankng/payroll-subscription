package middleware

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	authservice "api-server/internal/app/services/auth"
	"api-server/internal/constants"

	"github.com/gin-gonic/gin"
)

func TestIsEmployeeSpecificRoute(t *testing.T) {
	m := &AuthorizationMiddleware{}

	tests := []struct {
		path string
		want bool
		desc string
	}{
		// Aggregate routes — must NOT trigger object-level check
		{"/api/v1/employees/summary", false, "aggregate summary should be excluded"},
		{"/api/v1/employees/unassigned", false, "unassigned list should be excluded"},
		{"/api/v1/employees/export", false, "export should be excluded"},
		{"/api/v1/employees/init-users", false, "init-users should be excluded"},
		{"/api/v1/employees/cccd/123456789", false, "cccd lookup should be excluded"},
		{"/api/v1/employees/missing-bank-details", false, "missing-bank-details has no numeric ID, extractEmployeeID returns nil"},

		// Per-employee sub-routes — MUST trigger object-level check
		{"/api/v1/employees/18/summary", true, "per-employee summary must NOT be excluded (was the bug)"},
		{"/api/v1/employees/18/payroll", true, "per-employee payroll must be checked"},
		{"/api/v1/employees/18/timesheet", true, "per-employee timesheet must be checked"},
		{"/api/v1/employees/18/timesheets/summary", true, "per-employee timesheets/summary must be checked"},
		{"/api/v1/employees/18/current-projects", true, "per-employee current-projects must be checked"},
		{"/api/v1/employees/18", true, "employee detail must be checked"},

		// Excluded by their own handler-level logic
		{"/api/v1/employees/18/change-password", false, "change-password has own logic"},
		{"/api/v1/employees/18/users", false, "users has own creator check"},
		{"/api/v1/employees/18/users/5", false, "users/:id has own creator check"},

		// PAYSUB-26: the /users exclusion is substring-based (strings.Contains),
		// so it swallows any per-employee route containing "/users" — pinned here
		// so a tightening to segment matching is a conscious choice. Every route
		// these cases cover MUST enforce its own object-level check in the
		// handler/service layer (GetEmployeeUsers does since PAYSUB-26).
		{"/api/v1/employees/18/users/export", false, "users substring exclusion catches nested user routes"},

		// Non-employee routes
		{"/api/v1/projects/18", false, "project route should not match"},
		{"/api/v1/timesheets/18", false, "timesheet route should not match"},
	}

	for _, tt := range tests {
		t.Run(tt.desc, func(t *testing.T) {
			got := m.isEmployeeSpecificRoute(tt.path)
			if got != tt.want {
				t.Errorf("isEmployeeSpecificRoute(%q) = %v, want %v — %s", tt.path, got, tt.want, tt.desc)
			}
		})
	}
}

// TestTimesheetModificationDenialMessages pins the 403 bodies of the quanly
// timesheet-modification branch: a policy-denied route must answer "Insufficient
// permissions", never "Cannot modify approved timesheet" — that message is
// reserved for the immutability check on an already-approved entry. A pending
// entry hit by a role without approve rights is a permission error.
func TestTimesheetModificationDenialMessages(t *testing.T) {
	_, here, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("could not resolve caller for config path")
	}
	repoRoot := filepath.Join(filepath.Dir(here), "..", "..", "..", "..")
	svc, err := authservice.NewAuthorizationService(
		filepath.Join(repoRoot, "configs", "casbin_model.conf"),
		filepath.Join(repoRoot, "configs", "casbin_policy.csv"),
		nil,
		slog.New(slog.NewTextHandler(io.Discard, nil)),
	)
	if err != nil {
		t.Fatalf("NewAuthorizationService: %v", err)
	}

	newRouter := func(role string) *gin.Engine {
		gin.SetMode(gin.TestMode)
		r := gin.New()
		r.Use(func(c *gin.Context) {
			c.Set(constants.CtxUserID, uint(1))
			c.Set(constants.CtxUserRole, role)
			c.Next()
		})
		r.Use(NewAuthorizationMiddleware(svc, nil, nil).Authorize())
		r.Any("/*path", func(c *gin.Context) { c.Status(http.StatusOK) })
		return r
	}

	denied := []struct {
		role   string
		method string
		path   string
	}{
		{"quanly", http.MethodPut, "/api/v1/timesheets/5/approve"},
		{"quanly", http.MethodPut, "/api/v1/timesheets/5/reject"},
		{"ketoan", http.MethodPut, "/api/v1/timesheets/5/approve"},
		{"ketoan", http.MethodPost, "/api/v1/timesheets/bulk-approve"},
	}
	for _, tc := range denied {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(tc.method, tc.path, nil)
		newRouter(tc.role).ServeHTTP(w, req)
		if w.Code != http.StatusForbidden {
			t.Fatalf("%s %s %s = %d, want 403", tc.role, tc.method, tc.path, w.Code)
		}
		if !strings.Contains(w.Body.String(), "Insufficient permissions") {
			t.Errorf("%s %s %s body = %s, want 'Insufficient permissions' — a policy deny must not claim the entry is already approved",
				tc.role, tc.method, tc.path, w.Body.String())
		}
	}

	// Allowed routes pass through the same branch untouched.
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/timesheets/5", nil)
	newRouter("quanly").ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Errorf("quanly GET /api/v1/timesheets/5 = %d, want 200", w.Code)
	}
}
