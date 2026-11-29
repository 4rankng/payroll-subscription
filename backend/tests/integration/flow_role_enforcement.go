package main

import (
	"fmt"
	"net/http"

	middleware "api-server/internal/transport/http/middleware"
)

const flowRoleEnforcement = "RoleEnforcement"

// runRoleEnforcementTests pins the server-side contract: authorization is decided
// server-side (Casbin, deny-by-default) on EVERY protected route — the
// client-stored role is display data only. Two accounts of different roles
// cross-call each other's routes and every denial must come from the backend.
// It also pins that the RBAC verdict is identical over the new HttpOnly
// cookie channel (item 4) as over the legacy Bearer header.
func runRoleEnforcementTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: Role Enforcement (server-side RBAC pin)")

	admin := client.WithToken(data.AdminToken)
	prefix := cfg.UniquePrefix()

	// Fixture: one employee account (fresh, unique prefix) to pair against
	// the admin. Partner accounts come from the configured pool.
	username := prefix + "_rbac_emp"
	password := "TestPass123!"
	var created UserResponse
	if _, err := admin.PostInto("/api/v1/users", CreateUserRequest{
		Username: username,
		Password: password,
		Fullname: "ITest RBAC Employee",
		Role:     "nhanvien",
	}, &created); err != nil {
		reporter.Record(TestResult{Flow: flowRoleEnforcement, Name: "create employee fixture", Status: StatusFail, Error: fmt.Errorf("create employee: %w", err).Error()})
		return
	}
	defer func() { _, _, _ = admin.Delete(fmt.Sprintf("/api/v1/users/%d", created.ID)) }()

	empClient := NewAPIClient(client.BaseURL)
	if _, err := empClient.Login(username, password); err != nil {
		reporter.Record(TestResult{Flow: flowRoleEnforcement, Name: "login employee fixture", Status: StatusFail, Error: fmt.Errorf("login employee: %w", err).Error()})
		return
	}

	partnerName := cfg.PartnerUsernames[0]
	partnerClient := NewAPIClient(client.BaseURL)
	if _, err := partnerClient.Login(partnerName, cfg.CommonPassword); err != nil {
		reporter.Record(TestResult{Flow: flowRoleEnforcement, Name: "login partner fixture", Status: StatusFail, Error: fmt.Errorf("login partner %s: %w", partnerName, err).Error()})
		return
	}

	// --- Cross-role matrix (Bearer channel) ---

	crossRoleCases := []struct {
		name   string
		client *APIClient
		method string
		path   string
	}{
		{"employee calls admin user list", empClient, http.MethodGet, "/api/v1/users"},
		{"employee calls admin user create", empClient, http.MethodPost, "/api/v1/users"},
		{"employee calls settings write (admin-only)", empClient, http.MethodPost, "/api/v1/settings"},
		{"employee calls audit log list (admin-only)", empClient, http.MethodGet, "/api/v1/audit/logs"},
		{"employee calls employee delete (admin-only)", empClient, http.MethodDelete, "/api/v1/employees/1"},
		{"partner calls admin user create", partnerClient, http.MethodPost, "/api/v1/users"},
		{"partner calls settings write", partnerClient, http.MethodPut, "/api/v1/settings/1"},
		{"partner calls db export start (deny-by-default)", partnerClient, http.MethodPost, "/api/v1/db-export"},
	}

	for _, tc := range crossRoleCases {
		reporter.RunTest(flowRoleEnforcement, "RBAC deny: "+tc.name, func() error {
			var (
				status int
				apiErr *APIError
				err    error
			)
			switch tc.method {
			case http.MethodPost:
				apiErr, status, err = tc.client.PostExpectError(tc.path, map[string]string{})
			case http.MethodPut:
				apiErr, status, err = tc.client.PutExpectError(tc.path, map[string]string{})
			case http.MethodGet:
				apiErr, status, err = tc.client.GetExpectError(tc.path)
			case http.MethodDelete:
				apiErr, status, err = tc.client.DeleteExpectError(tc.path)
			}
			if err != nil {
				return fmt.Errorf("expected an error response: %w", err)
			}
			if status != http.StatusForbidden {
				return fmt.Errorf("expected 403, got %d (msg=%s)", status, apiErr.Message)
			}
			return nil
		})
	}

	// Positive pins: the same accounts still reach what their role allows —
	// proving the 403s above are policy decisions, not broken auth.
	reporter.RunTest(flowRoleEnforcement, "RBAC allow: employee reaches /auth/me", func() error {
		var me UserResponse
		if _, err := empClient.GetInto("/api/v1/auth/me", &me); err != nil {
			return fmt.Errorf("employee /auth/me: %w", err)
		}
		return AssertEqual("role", "nhanvien", me.Role)
	})

	reporter.RunTest(flowRoleEnforcement, "RBAC allow: employee reads settings (explicit grant)", func() error {
		if _, status, err := empClient.Get("/api/v1/settings"); err != nil || status >= 400 {
			return fmt.Errorf("employee settings read: status=%d err=%v", status, err)
		}
		return nil
	})

	reporter.RunTest(flowRoleEnforcement, "RBAC allow: admin reaches user list", func() error {
		if _, status, err := admin.Get("/api/v1/users"); err != nil || status >= 400 {
			return fmt.Errorf("admin user list: status=%d err=%v", status, err)
		}
		return nil
	})

	// PAYSUB-25 (PRD §3.5, QA ruling 29/11): only giamdoc generates the manual
	// month-end billing report — ketoan must be refused. Download of the
	// generated workbook stays allowed for ketoan, pending PRD clarification
	// of that half.
	ketoanClient := NewAPIClient(client.BaseURL)
	giamdocClient := NewAPIClient(client.BaseURL)
	if _, err := ketoanClient.Login("ketoan", cfg.CommonPassword); err != nil {
		reporter.Skip(flowRoleEnforcement, "RBAC: ketoan billing report permissions", fmt.Sprintf("login ketoan: %v", err))
	} else if _, err := giamdocClient.Login("giamdoc", cfg.CommonPassword); err != nil {
		reporter.Skip(flowRoleEnforcement, "RBAC: ketoan billing report permissions", fmt.Sprintf("login giamdoc: %v", err))
	} else {
		reporter.RunTest(flowRoleEnforcement, "RBAC: ketoan cannot generate billing report (PRD §3.5) but can download the workbook", func() error {
			// A scratch month with no payroll data proves the permissions
			// without overwriting any real report.
			const scratchMonth = "2020-01"
			var gen struct {
				Report struct {
					AssetID *uint64 `json:"asset_id"`
				} `json:"report"`
			}
			if _, err := giamdocClient.PostInto("/api/v1/billing/reports/generate", map[string]string{"work_month": scratchMonth}, &gen); err != nil {
				return fmt.Errorf("giamdoc generate report: %w", err)
			}
			if gen.Report.AssetID == nil {
				return fmt.Errorf("generated report carries no workbook asset")
			}
			if _, status, err := ketoanClient.Post("/api/v1/billing/reports/generate", map[string]string{"work_month": scratchMonth}); err != nil {
				return fmt.Errorf("ketoan generate report: %w", err)
			} else if status != http.StatusForbidden {
				return fmt.Errorf("ketoan generate report: HTTP %d (want 403 per PRD §3.5)", status)
			}
			bin, _, status, err := ketoanClient.DownloadFile("GET", fmt.Sprintf("/api/v1/assets/%d/download", *gen.Report.AssetID), nil)
			if err != nil {
				return fmt.Errorf("ketoan download workbook: %w", err)
			}
			if status != http.StatusOK || len(bin) == 0 {
				return fmt.Errorf("ketoan workbook download: HTTP %d with %d bytes", status, len(bin))
			}
			return nil
		})
		_ = execPayrollSQL("DELETE FROM billing_reports WHERE work_month = '2020-01'")
	}

	// --- Data scope pin: ketoan is whole-company read (owner ruling 29/11,
	// PAYSUB-133) — ALL projects + ALL employees, identical totals to admin ---
	scopeClient := NewAPIClient(client.BaseURL)
	if _, err := scopeClient.Login("ketoan", cfg.CommonPassword); err != nil {
		reporter.Skip(flowRoleEnforcement, "RBAC: ketoan whole-company data scope", fmt.Sprintf("login ketoan: %v", err))
	} else {
		reporter.RunTest(flowRoleEnforcement, "RBAC: ketoan reads ALL projects + ALL employees (same totals as admin)", func() error {
			// GetInto decodes the unwrapped `data` field, but pagination lives
			// on the response envelope — compare totals via Get.
			for _, path := range []string{
				"/api/v1/projects?page=1&pageSize=100",
				"/api/v1/employees?page=1&pageSize=100",
			} {
				admResp, admStatus, err := admin.Get(path)
				if err != nil {
					return fmt.Errorf("admin GET %s: %w", path, err)
				}
				if admStatus >= 400 || admResp.Status == "error" {
					return fmt.Errorf("admin GET %s: HTTP %d %s", path, admStatus, admResp.Message)
				}
				ktnResp, ktnStatus, err := scopeClient.Get(path)
				if err != nil {
					return fmt.Errorf("ketoan GET %s: %w", path, err)
				}
				if ktnStatus >= 400 || ktnResp.Status == "error" {
					return fmt.Errorf("ketoan GET %s: HTTP %d %s", path, ktnStatus, ktnResp.Message)
				}
				if admResp.Pagination == nil || ktnResp.Pagination == nil {
					return fmt.Errorf("missing pagination on %s", path)
				}
				if ktnResp.Pagination.TotalRecords != admResp.Pagination.TotalRecords {
					return fmt.Errorf("ketoan %s totalRecords=%d but admin=%d (want identical whole-company scope)",
						path, ktnResp.Pagination.TotalRecords, admResp.Pagination.TotalRecords)
				}
			}
			return nil
		})
	}

	// --- Cookie channel: same RBAC verdicts, cookie-only ---

	empCookie := NewAPIClient(client.BaseURL)
	reporter.RunTest(flowRoleEnforcement, "Cookie login sets HttpOnly session cookie", func() error {
		_, cookies, err := empCookie.LoginCookie(username, password)
		if err != nil {
			return err
		}
		for _, c := range cookies {
			if c.Name != middleware.AuthCookieName {
				continue
			}
			if !c.HttpOnly {
				return fmt.Errorf("session cookie must be HttpOnly")
			}
			if c.SameSite != http.SameSiteLaxMode {
				return fmt.Errorf("session cookie SameSite must be Lax, got %v", c.SameSite)
			}
			if c.Path != "/" {
				return fmt.Errorf("session cookie Path must be /, got %q", c.Path)
			}
			if c.MaxAge <= 0 {
				return fmt.Errorf("session cookie must be persistent (Max-Age>0), got %d", c.MaxAge)
			}
			return nil
		}
		return fmt.Errorf("no %s cookie in login response", middleware.AuthCookieName)
	})

	reporter.RunTest(flowRoleEnforcement, "Cookie-only session authenticates /auth/me", func() error {
		var me UserResponse
		if _, err := empCookie.WithCookie(empCookie.CookieToken).GetInto("/api/v1/auth/me", &me); err != nil {
			return fmt.Errorf("cookie /auth/me: %w", err)
		}
		return AssertEqual("role", "nhanvien", me.Role)
	})

	reporter.RunTest(flowRoleEnforcement, "RBAC deny over cookie channel: employee calls admin user list", func() error {
		apiErr, status, err := empCookie.WithCookie(empCookie.CookieToken).GetExpectError("/api/v1/users")
		if err != nil {
			return fmt.Errorf("expected an error response: %w", err)
		}
		if status != http.StatusForbidden {
			return fmt.Errorf("expected 403, got %d (msg=%s)", status, apiErr.Message)
		}
		return nil
	})

	reporter.RunTest(flowRoleEnforcement, "Bearer auto-upgrade: legacy header request mints session cookie", func() error {
		// Simulate a cached old-SPA client: Bearer header only, no cookie.
		// LoginCookie is not used so the client carries the token as a
		// Bearer header (doRequest attaches it from .Token).
		legacy := NewAPIClient(client.BaseURL)
		if _, err := legacy.Login(username, password); err != nil {
			return fmt.Errorf("legacy login: %w", err)
		}
		resp, err := legacy.doRequest(http.MethodGet, "/api/v1/auth/me", nil)
		if err != nil {
			return fmt.Errorf("legacy /auth/me request: %w", err)
		}
		defer func() { _ = resp.Body.Close() }()
		for _, c := range resp.Cookies() {
			if c.Name == middleware.AuthCookieName && c.Value == legacy.Token && c.HttpOnly {
				return nil
			}
		}
		return fmt.Errorf("Bearer-authenticated request did not auto-mint the session cookie (cookies=%d)", len(resp.Cookies()))
	})

	reporter.RunTest(flowRoleEnforcement, "Edge: garbage session cookie rejected with 401", func() error {
		_, status, err := empCookie.WithCookie("not-a-real-jwt").Get("/api/v1/auth/me")
		if err != nil {
			return fmt.Errorf("unexpected transport error: %w", err)
		}
		if status != http.StatusUnauthorized {
			return fmt.Errorf("expected 401 for garbage cookie, got %d", status)
		}
		return nil
	})

	reporter.RunTest(flowRoleEnforcement, "Cookie logout blacklists the session", func() error {
		logoutClient := NewAPIClient(client.BaseURL)
		if _, _, err := logoutClient.LoginCookie(username, password); err != nil {
			return fmt.Errorf("cookie login: %w", err)
		}
		if _, status, err := logoutClient.WithCookie(logoutClient.CookieToken).Post("/api/v1/auth/logout", nil); err != nil || status >= 400 {
			return fmt.Errorf("cookie logout: status=%d err=%v", status, err)
		}
		// The same cookie must now be dead (jti blacklisted).
		_, status, err := logoutClient.WithCookie(logoutClient.CookieToken).Get("/api/v1/auth/me")
		if err != nil {
			return fmt.Errorf("unexpected transport error: %w", err)
		}
		if status != http.StatusUnauthorized {
			return fmt.Errorf("expected 401 after cookie logout, got %d", status)
		}
		return nil
	})

	reporter.RunTest(flowRoleEnforcement, "Role change forces the old session back to login", func() error {
		// The employee fixture's live session must die the instant an admin
		// changes the account's role: the old tab is forced to re-login
		// instead of silently riding the new role.
		var me UserResponse
		if _, err := empClient.GetInto("/api/v1/auth/me", &me); err != nil {
			return fmt.Errorf("pre-change /auth/me: %w", err)
		}
		var updated UserResponse
		if _, err := admin.PutInto(fmt.Sprintf("/api/v1/users/%d", created.ID), UpdateUserRequest{Role: new("ketoan")}, &updated); err != nil {
			return fmt.Errorf("change role: %w", err)
		}
		if updated.Role != "ketoan" {
			return fmt.Errorf("role change not applied, got role=%s", updated.Role)
		}
		// The pre-change token (Bearer, minted before the role switch) must
		// now be rejected — not served with the new role.
		_, status, err := empClient.Get("/api/v1/auth/me")
		if err != nil {
			return fmt.Errorf("post-change /auth/me: %w", err)
		}
		if status != http.StatusUnauthorized {
			return fmt.Errorf("expected 401 for the pre-change session after a role change, got %d", status)
		}
		return nil
	})
}
