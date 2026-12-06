package auth

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

type routeDef struct {
	method string
	path   string
}

// resolveConfigPaths returns absolute paths to the casbin model + policy
// files in repo configs/, regardless of the package dir the test runs in.
func resolveRepoRoot(t *testing.T) string {
	t.Helper()
	_, here, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("could not resolve caller for config path")
	}
	return filepath.Join(filepath.Dir(here), "..", "..", "..", "..")
}

func resolveConfigPaths(t *testing.T) (model, policy string) {
	t.Helper()
	repoRoot := resolveRepoRoot(t)
	return filepath.Join(repoRoot, "configs", "casbin_model.conf"),
		filepath.Join(repoRoot, "configs", "casbin_policy.csv")
}

func newTestAuthorizationService(t *testing.T) *AuthorizationService {
	t.Helper()
	model, policy := resolveConfigPaths(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	svc, err := NewAuthorizationService(model, policy, nil, logger)
	if err != nil {
		t.Fatalf("NewAuthorizationService: %v", err)
	}
	return svc
}

func joinRoute(parts ...string) string {
	var out []string
	for _, part := range parts {
		part = strings.Trim(part, "/")
		if part != "" {
			out = append(out, part)
		}
	}
	return "/" + strings.Join(out, "/")
}

func sampleRoutePath(path string) string {
	segments := strings.Split(path, "/")
	for i, segment := range segments {
		if strings.HasPrefix(segment, ":") {
			segments[i] = "1"
		}
	}
	return strings.Join(segments, "/")
}

func isEmployeeSelfServicePath(path string, method string) bool {
	if path == "/api/v1/me" {
		// GET reads the profile; PUT updates it.
		return method == "GET" || method == "PUT"
	}
	if path == "/api/v1/me/password" {
		// Self-service own-password change — allowed for nhanvien.
		return method == "PUT"
	}
	return method == "GET" && strings.HasPrefix(path, "/api/v1/me/")
}

func discoverEmployeeSelfServiceRoutes(t *testing.T) []routeDef {
	t.Helper()

	files, err := filepath.Glob(filepath.Join(resolveRepoRoot(t), "internal", "app", "bootstrap", "routes*.go"))
	if err != nil {
		t.Fatalf("glob bootstrap route files: %v", err)
	}
	if len(files) == 0 {
		t.Fatal("no bootstrap route files found")
	}

	groupRe := regexp.MustCompile(`^\s*(\w+)\s*:=\s*(\w+)\.Group\("([^"]*)"\)`)
	routeRe := regexp.MustCompile(`^\s*(\w+)\.(GET|POST|PUT|PATCH|DELETE)\("([^"]*)"`)

	seen := make(map[string]bool)
	var routes []routeDef
	for _, file := range files {
		content, err := os.ReadFile(file)
		if err != nil {
			t.Fatalf("read route file %s: %v", file, err)
		}

		groups := map[string]string{
			"protected": "",
			"v1":        "",
		}
		for _, line := range strings.Split(string(content), "\n") {
			if match := groupRe.FindStringSubmatch(line); match != nil {
				name, parent, suffix := match[1], match[2], match[3]
				if prefix, ok := groups[parent]; ok {
					groups[name] = joinRoute(prefix, suffix)
				}
				continue
			}

			match := routeRe.FindStringSubmatch(line)
			if match == nil {
				continue
			}
			groupName, method, routePath := match[1], match[2], match[3]
			prefix, ok := groups[groupName]
			if !ok {
				continue
			}

			fullPath := sampleRoutePath(joinRoute("/api/v1", prefix, routePath))
			if !isEmployeeSelfServicePath(fullPath, method) {
				continue
			}

			key := method + " " + fullPath
			if seen[key] {
				continue
			}
			seen[key] = true
			routes = append(routes, routeDef{method: method, path: fullPath})
		}
	}

	return routes
}

// TestExistingRoles_NotRegressed spot-checks that the PAYSUB role policy
// did not accidentally widen or narrow admin/quanly/giamdoc/nhanvien access.
func TestExistingRoles_NotRegressed(t *testing.T) {
	svc := newTestAuthorizationService(t)

	// Admin still has wildcard on /api/*
	assert.True(t, svc.CanAccess("admin", "/api/v1/users", "POST"))
	assert.True(t, svc.CanAccess("admin", "/api/v1/settings/1", "DELETE"))

	// Quanly keeps daily operations, denied on admin-only surfaces
	assert.True(t, svc.CanAccess("quanly", "/api/v1/employees", "GET"))
	assert.True(t, svc.CanAccess("quanly", "/api/v1/projects/1", "PUT"))
	assert.False(t, svc.CanAccess("quanly", "/api/v1/settings/1", "PUT"))
	assert.False(t, svc.CanAccess("quanly", "/api/v1/audit/logs", "GET"))
	// PRD §4: duyệt/loại công belongs to giamdoc — quanly manages entries
	// but is denied every approve/reject route (deny-overrides).
	assert.False(t, svc.CanAccess("quanly", "/api/v1/timesheets/bulk-approve", "POST"))

	// Giamdoc reads timesheets and drives the billing-report pipeline, denied on writes
	assert.True(t, svc.CanAccess("giamdoc", "/api/v1/timesheets", "GET"))
	assert.True(t, svc.CanAccess("giamdoc", "/api/v1/billing/reports/generate", "POST"))
	assert.False(t, svc.CanAccess("giamdoc", "/api/v1/timesheets", "POST"))
	assert.False(t, svc.CanAccess("giamdoc", "/api/v1/employees", "POST"))

	// PRD §3.5 (PAYSUB-25 QA ruling 29/11): ketoan does NOT generate the
	// billing report — only giamdoc does. ketoan keeps reading reports and
	// downloading workbooks (the download half awaits PRD clarification).
	assert.False(t, svc.CanAccess("ketoan", "/api/v1/billing/reports/generate", "POST"))
	assert.True(t, svc.CanAccess("ketoan", "/api/v1/billing/reports", "GET"))

	// PRD §5.3: user management belongs to admin AND giamdoc — both have full
	// control (create/edit/deactivate accounts, assign roles); quanly and
	// ketoan have no access to the page.
	assert.True(t, svc.CanAccess("giamdoc", "/api/v1/users", "GET"))
	assert.True(t, svc.CanAccess("giamdoc", "/api/v1/users/summary", "GET"))
	assert.True(t, svc.CanAccess("giamdoc", "/api/v1/users", "POST"))
	assert.True(t, svc.CanAccess("giamdoc", "/api/v1/users/1", "PUT"))
	assert.True(t, svc.CanAccess("giamdoc", "/api/v1/users/1", "DELETE"))
	assert.False(t, svc.CanAccess("quanly", "/api/v1/users", "POST"))
	assert.False(t, svc.CanAccess("ketoan", "/api/v1/users", "POST"))

	// Nhanvien keeps self-service, denied on operational surfaces
	assert.True(t, svc.CanAccess("nhanvien", "/api/v1/me", "GET"))
	assert.True(t, svc.CanAccess("nhanvien", "/api/v1/me", "PUT"))
	assert.False(t, svc.CanAccess("nhanvien", "/api/v1/employees", "GET"))
	assert.False(t, svc.CanAccess("nhanvien", "/api/v1/timesheets", "POST"))
}

// TestNhanvienRole_AllSelfServiceRoutesAreAllowed audits Gin route registration
// against Casbin policy for nhanvien-owned surfaces. It catches the class of
// regression where a new self-service route is added but the nhanvien policy is
// not updated, causing a 403 before the handler runs.
func TestNhanvienRole_AllSelfServiceRoutesAreAllowed(t *testing.T) {
	svc := newTestAuthorizationService(t)
	routes := discoverEmployeeSelfServiceRoutes(t)
	if len(routes) == 0 {
		t.Fatal("no nhanvien self-service routes discovered")
	}

	for _, route := range routes {
		assert.True(t,
			svc.CanAccess("nhanvien", route.path, route.method),
			"nhanvien should be allowed %s %s", route.method, route.path,
		)
	}
}

// TestQuanlyRole_EditRequests asserts quanly can list their own edit
// requests (GET /edit-requests, scoped by the handler to RequestedBy) but
// cannot read a specific request by id (the detail handler has no ownership
// check, so allowing it would be an IDOR hole) or approve/reject (admin-only).
// Regression test for the blanket deny that e7230cb added on the whole resource.
func TestQuanlyRole_EditRequests(t *testing.T) {
	svc := newTestAuthorizationService(t)

	// Quanly can list their own edit requests (handler scopes by RequestedBy)
	assert.True(t, svc.CanAccess("quanly", "/api/v1/timesheets/edit-requests", "GET"),
		"quanly should be allowed to list edit requests (handler scopes to own)")

	// Quanly must NOT reach detail/approve/reject (admin-only)
	quanlyDeny := []struct {
		path   string
		method string
	}{
		{"/api/v1/timesheets/edit-requests/1", "GET"},
		{"/api/v1/timesheets/edit-requests/1/approve", "PUT"},
		{"/api/v1/timesheets/edit-requests/1/reject", "PUT"},
	}
	for _, tc := range quanlyDeny {
		assert.False(t, svc.CanAccess("quanly", tc.path, tc.method),
			"quanly should be DENIED %s %s", tc.method, tc.path)
	}

	// Admin retains full access to the edit-request resource (no regression)
	adminAllow := []struct {
		path   string
		method string
	}{
		{"/api/v1/timesheets/edit-requests", "GET"},
		{"/api/v1/timesheets/edit-requests/1", "GET"},
		{"/api/v1/timesheets/edit-requests/1/approve", "PUT"},
		{"/api/v1/timesheets/edit-requests/1/reject", "PUT"},
	}
	for _, tc := range adminAllow {
		assert.True(t, svc.CanAccess("admin", tc.path, tc.method),
			"admin should be allowed %s %s", tc.method, tc.path)
	}
}

// TestQuanlyRole_DeleteTimesheet asserts quanly can delete a single
// timesheet by id (DELETE /timesheets/:id). The DeleteTimesheet handler
// enforces that only pending_approval or rejected entries are deletable
// (IsPaid() is rejected first), so the policy must permit DELETE — otherwise
// the quanly UI hits 403 before the handler's own status guard can run.
// Admin-only bulk actions must remain denied.
func TestQuanlyRole_DeleteTimesheet(t *testing.T) {
	svc := newTestAuthorizationService(t)

	// Quanly can delete a timesheet by id (handler guards: pending/rejected + not paid)
	assert.True(t, svc.CanAccess("quanly", "/api/v1/timesheets/1", "DELETE"),
		"quanly should be allowed DELETE /timesheets/:id (handler enforces status)")

	// The :id allow must NOT weaken the global ops — explicit deny wins (deny-overrides).
	// bulk-approve/bulk-reject are approved for quanly since the duyệt/loại công
	// grant; they are asserted in TestQuanlyKetoan_ApproveRejectTimesheets.
	adminOnly := []struct {
		path   string
		method string
	}{
		{"/api/v1/timesheets/reject-unpaid", "POST"},
		{"/api/v1/timesheets/bulk-reset", "POST"},
		{"/api/v1/timesheets/approve-all", "POST"},
		{"/api/v1/timesheets/edit-requests/1", "DELETE"},
	}
	for _, tc := range adminOnly {
		assert.False(t, svc.CanAccess("quanly", tc.path, tc.method),
			"quanly should be DENIED %s %s (admin-only, deny-overrides)", tc.method, tc.path)
	}

	// Admin retains full delete access (no regression)
	assert.True(t, svc.CanAccess("admin", "/api/v1/timesheets/1", "DELETE"),
		"admin should be allowed DELETE /timesheets/:id")
}

// TestQuanlyRole_GetTimesheet asserts quanly can read a single timesheet
// by id (GET /timesheets/:id). The list rule (GET /timesheets) does not cover :id
// under keyMatch2, so without an explicit allow the quanly UI (edit-modal detail
// fetch, delete/update pre-fetch) hits 403 — which aborts the operation before the
// React Query cache invalidation runs, leaving stale data on screen. Same gap
// class as DELETE /timesheets/:id. Admin-only actions must remain denied.
func TestQuanlyRole_GetTimesheet(t *testing.T) {
	svc := newTestAuthorizationService(t)

	// Quanly can read a timesheet by id (read-only)
	assert.True(t, svc.CanAccess("quanly", "/api/v1/timesheets/1", "GET"),
		"quanly should be allowed GET /timesheets/:id")

	// The :id allow must NOT weaken the global ops — explicit deny wins (deny-overrides).
	// bulk-approve/bulk-reject are POST-only routes granted to quanly for the
	// pending selection; their GET form matches the /:id read allow and is not
	// a registered route.
	adminOnlyGET := []string{
		"/api/v1/timesheets/reject-unpaid",
		"/api/v1/timesheets/bulk-reset",
		"/api/v1/timesheets/approve-all",
		"/api/v1/timesheets/edit-requests/1",
	}
	for _, path := range adminOnlyGET {
		assert.False(t, svc.CanAccess("quanly", path, "GET"),
			"quanly should be DENIED GET %s (admin-only, deny-overrides)", path)
	}

	// Admin retains full read access (no regression)
	assert.True(t, svc.CanAccess("admin", "/api/v1/timesheets/1", "GET"),
		"admin should be allowed GET /timesheets/:id")
}

// TestApproveRejectTimesheets_RoleMatrix asserts the duyệt/loại công
// contract (PRD §4): giamdoc approves and rejects single entries (PUT
// /:id/approve, /:id/reject) and the pending selection (POST bulk-approve,
// bulk-reject); quanly and ketoan are denied every approve/reject route;
// the global destructive ops stay admin-only for every partner role.
func TestApproveRejectTimesheets_RoleMatrix(t *testing.T) {
	svc := newTestAuthorizationService(t)

	approveRoutes := []struct {
		path   string
		method string
	}{
		{"/api/v1/timesheets/5/approve", "PUT"},
		{"/api/v1/timesheets/5/reject", "PUT"},
		{"/api/v1/timesheets/bulk-approve", "POST"},
		{"/api/v1/timesheets/bulk-reject", "POST"},
	}
	for _, tc := range approveRoutes {
		assert.True(t, svc.CanAccess("giamdoc", tc.path, tc.method),
			"giamdoc should be allowed %s %s (PRD §4: giamdoc duyệt bảng công)", tc.method, tc.path)
	}
	for _, role := range []string{"quanly", "ketoan"} {
		for _, tc := range approveRoutes {
			assert.False(t, svc.CanAccess(role, tc.path, tc.method),
				"%s should be DENIED %s %s (PRD §4: duyệt/loại công is giamdoc's)", role, tc.method, tc.path)
		}
	}

	globalDeny := []struct {
		path   string
		method string
	}{
		{"/api/v1/timesheets/reject-unpaid", "POST"},
		{"/api/v1/timesheets/bulk-reset", "POST"},
		{"/api/v1/timesheets/approve-all", "POST"},
		{"/api/v1/timesheets/reset-all", "POST"},
	}
	for _, role := range []string{"quanly", "ketoan", "giamdoc"} {
		for _, tc := range globalDeny {
			assert.False(t, svc.CanAccess(role, tc.path, tc.method),
				"%s should be DENIED %s %s (admin-only, deny-overrides)", role, tc.method, tc.path)
		}
	}
}

// TestFinanceRoles_ProjectSubresourceRead asserts ketoan/giamdoc hold READ
// access to project subresources (detail, current payrate, assignments) so the
// timesheet detail modal and project inspection work for the oversight roles.
// Writes on those subresources stay denied except employee assignment — giamdoc
// manages employee records and project assignments (KB "Vai trò & phân quyền"),
// which TestGiamdocRole_EmployeeManagement pins.
func TestFinanceRoles_ProjectSubresourceRead(t *testing.T) {
	svc := newTestAuthorizationService(t)

	readAllow := []string{
		"/api/v1/projects/1",
		"/api/v1/projects/1/payrate",
		"/api/v1/projects/1/employees",
		"/api/v1/projects/1/timesheets",
	}
	writeDeny := []struct {
		path   string
		method string
	}{
		{"/api/v1/projects/1/payrate", "POST"},
		{"/api/v1/projects/1", "PUT"},
		{"/api/v1/projects/1", "DELETE"},
	}

	for _, role := range []string{"ketoan", "giamdoc"} {
		for _, path := range readAllow {
			assert.True(t, svc.CanAccess(role, path, "GET"),
				"%s should be allowed GET %s", role, path)
		}
		for _, tc := range writeDeny {
			assert.False(t, svc.CanAccess(role, tc.path, tc.method),
				"%s should be DENIED %s %s", role, tc.method, tc.path)
		}
	}

	assert.False(t, svc.CanAccess("ketoan", "/api/v1/projects/1/employees", "POST"),
		"ketoan should be DENIED POST /projects/:id/employees (read-only oversight)")
}

// TestGiamdocRole_EmployeeManagement asserts giamdoc's employee management
// matrix: edit employee records, update an assignment, assign and unassign
// projects — while creating/deleting employees and other project writes stay
// denied, and ketoan keeps full read-only.
func TestGiamdocRole_EmployeeManagement(t *testing.T) {
	svc := newTestAuthorizationService(t)

	manageAllow := []struct {
		path   string
		method string
	}{
		{"/api/v1/employees/5", "PUT"},
		{"/api/v1/employees/5/projects", "PUT"},
		{"/api/v1/projects/1/employees", "POST"},
		{"/api/v1/projects/1/employees/remove", "POST"},
	}
	for _, tc := range manageAllow {
		assert.True(t, svc.CanAccess("giamdoc", tc.path, tc.method),
			"giamdoc should be allowed %s %s (employee management)", tc.method, tc.path)
		assert.False(t, svc.CanAccess("ketoan", tc.path, tc.method),
			"ketoan should be DENIED %s %s (read-only oversight)", tc.method, tc.path)
	}

	stayDenied := []struct {
		path   string
		method string
	}{
		{"/api/v1/employees", "POST"},
		{"/api/v1/employees/5", "DELETE"},
		{"/api/v1/projects/1/payrate", "POST"},
		{"/api/v1/projects/1", "PUT"},
	}
	for _, tc := range stayDenied {
		assert.False(t, svc.CanAccess("giamdoc", tc.path, tc.method),
			"giamdoc should stay DENIED %s %s (outside employee edit/assign)", tc.method, tc.path)
	}
}

// TestKetoanRole_BankTransferUpload asserts ketoan can run the bank-transfer
// workflow from Bảng công — export the bulk-transfer file (read) and upload
// the bank's result workbook — while giamdoc and nhanvien stay write-denied
// on the upload endpoint.
func TestKetoanRole_BankTransferUpload(t *testing.T) {
	svc := newTestAuthorizationService(t)

	assert.True(t, svc.CanAccess("ketoan", "/api/v1/billing/uploads", "POST"),
		"ketoan should be allowed POST /billing/uploads (upload bank-transfer result)")
	assert.True(t, svc.CanAccess("ketoan", "/api/v1/billing/uploads", "GET"),
		"ketoan should be allowed GET /billing/uploads (upload history)")
	assert.True(t, svc.CanAccess("ketoan", "/api/v1/payrolls/bank-transfer-histories/export", "GET"),
		"ketoan should be allowed GET /payrolls/bank-transfer-histories/export (bulk-transfer file)")

	assert.False(t, svc.CanAccess("giamdoc", "/api/v1/billing/uploads", "POST"),
		"giamdoc should be DENIED POST /billing/uploads")
	assert.False(t, svc.CanAccess("nhanvien", "/api/v1/billing/uploads", "POST"),
		"nhanvien should be DENIED POST /billing/uploads")
	assert.False(t, svc.CanAccess("nhanvien", "/api/v1/billing/uploads", "GET"),
		"nhanvien should be DENIED GET /billing/uploads")
}

// TestQuanlyRole_DashboardBillingReads asserts quanly can read the
// /billing/dashboard aggregates its Tổng quan page renders — the kỳ-fee
// summary table (ky-summary) and the paid-series charts. The group-level
// Authorize gate on /billing would otherwise 403 both widgets before their
// handlers run. Reads stay read-only: the dashboard group has no quanly
// write, and nhanvien keeps no billing read access.
func TestQuanlyRole_DashboardBillingReads(t *testing.T) {
	svc := newTestAuthorizationService(t)

	assert.True(t, svc.CanAccess("quanly", "/api/v1/billing/dashboard/ky-summary", "GET"),
		"quanly should be allowed GET /billing/dashboard/ky-summary (kỳ-fee table)")
	assert.True(t, svc.CanAccess("quanly", "/api/v1/billing/dashboard/paid-series", "GET"),
		"quanly should be allowed GET /billing/dashboard/paid-series (paid-series charts)")
	assert.True(t, svc.CanAccess("quanly", "/api/v1/billing/dashboard/recon-status", "GET"),
		"quanly should be allowed GET /billing/dashboard/recon-status")

	assert.False(t, svc.CanAccess("quanly", "/api/v1/billing/dashboard/ky-summary", "POST"),
		"quanly should be DENIED POST /billing/dashboard/ky-summary")
	assert.False(t, svc.CanAccess("nhanvien", "/api/v1/billing/dashboard/ky-summary", "GET"),
		"nhanvien should be DENIED GET /billing/dashboard/ky-summary")
	assert.False(t, svc.CanAccess("nhanvien", "/api/v1/billing/dashboard/paid-series", "GET"),
		"nhanvien should be DENIED GET /billing/dashboard/paid-series")
}

// TestStaffRoles_NotificationMarkRead asserts every role that can read its
// notifications can also clear them. PUT /notifications/:id/read and
// /read-all are self-service — the service layer 404s foreign notifications
// and MarkAllAsReadForUser is user-scoped — so the casbin policy must not
// 403 them at the middleware. Creating notifications stays admin-only.
func TestStaffRoles_NotificationMarkRead(t *testing.T) {
	svc := newTestAuthorizationService(t)

	markReadAllow := []struct {
		path   string
		method string
	}{
		{"/api/v1/notifications/8081/read", "PUT"},
		{"/api/v1/notifications/read-all", "PUT"},
	}
	for _, role := range []string{"nhanvien", "quanly", "ketoan", "giamdoc"} {
		for _, tc := range markReadAllow {
			assert.True(t, svc.CanAccess(role, tc.path, tc.method),
				"%s should be allowed %s %s (self-service read-mark)", role, tc.method, tc.path)
		}

		// Reads keep working (no regression on the GET rules).
		assert.True(t, svc.CanAccess(role, "/api/v1/notifications", "GET"),
			"%s should be allowed GET /notifications", role)
		assert.True(t, svc.CanAccess(role, "/api/v1/notifications/unread/count", "GET"),
			"%s should be allowed GET /notifications/unread/count", role)

		// Creating notifications stays admin-only.
		assert.False(t, svc.CanAccess(role, "/api/v1/notification", "POST"),
			"%s should be DENIED POST /notification (admin-only)", role)
		assert.False(t, svc.CanAccess(role, "/api/v1/notifications/no-default-password", "POST"),
			"%s should be DENIED POST /notifications/no-default-password (admin-only)", role)
	}

	// Admin wildcard covers the same routes (no regression).
	assert.True(t, svc.CanAccess("admin", "/api/v1/notifications/8081/read", "PUT"))
	assert.True(t, svc.CanAccess("admin", "/api/v1/notifications/read-all", "PUT"))
}

// TestStaffRoles_PushSubscription asserts every role that sees the push
// toggle can register and drop its own device subscription. The push
// subscribe endpoints are per-user self-service; without these rows the
// frontend subscribe call 403s at the middleware for every non-admin role.
func TestStaffRoles_PushSubscription(t *testing.T) {
	svc := newTestAuthorizationService(t)

	for _, role := range []string{"nhanvien", "quanly", "ketoan", "giamdoc"} {
		assert.True(t, svc.CanAccess(role, "/api/v1/push/subscribe", "POST"),
			"%s should be allowed POST /push/subscribe (own device subscription)", role)
		assert.True(t, svc.CanAccess(role, "/api/v1/push/unsubscribe", "POST"),
			"%s should be allowed POST /push/unsubscribe (own device subscription)", role)
	}

	assert.True(t, svc.CanAccess("admin", "/api/v1/push/subscribe", "POST"),
		"admin should keep POST /push/subscribe (wildcard)")
}
