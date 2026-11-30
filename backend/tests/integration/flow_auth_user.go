package main

import (
	"fmt"
	"net/http"
	"time"
)

const flowAuth = "AuthUser"

func runAuthUserTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: Auth & User Management")

	admin := client.WithToken(data.AdminToken)
	prefix := cfg.UniquePrefix()

	// --- Profile tests ---

	reporter.RunTest(flowAuth, "Get current admin profile", func() error {
		var me UserResponse
		if _, err := admin.GetInto("/api/v1/auth/me", &me); err != nil {
			return fmt.Errorf("get profile: %w", err)
		}
		if err := AssertEqual("username", cfg.AdminUsername, me.Username); err != nil {
			return err
		}
		return AssertEqual("role", "admin", me.Role)
	})

	reporter.RunTest(flowAuth, "Update admin profile", func() error {
		body := map[string]interface{}{"fullname": "Admin ITest Updated"}
		if _, _, err := admin.Put("/api/v1/auth/me", body); err != nil {
			return fmt.Errorf("update profile: %w", err)
		}
		var me UserResponse
		if _, err := admin.GetInto("/api/v1/auth/me", &me); err != nil {
			return fmt.Errorf("get profile after update: %w", err)
		}
		return AssertEqual("fullname", "Admin ITest Updated", me.Fullname)
	})

	reporter.RunTest(flowAuth, "Restore admin fullname", func() error {
		body := map[string]interface{}{"fullname": "Frank Ng"}
		_, _, err := admin.Put("/api/v1/auth/me", body)
		return err
	})

	// Wrong current_password must be a 400 validation error, not 401: the
	// session is valid and only the submitted field is wrong. A 401 makes the
	// SPA's global interceptor treat the typo as session expiry and log the
	// user out mid-change — the captive force-change dialog's core error path.
	reporter.RunTest(flowAuth, "Edge: change password with wrong current password returns 400", func() error {
		body := map[string]interface{}{
			"current_password": "WrongCurrent@9",
			"new_password":     "NewValid@2026x",
		}
		apiErr, status, err := admin.PostExpectError("/api/v1/auth/change-password", body)
		if err != nil {
			return fmt.Errorf("expected error response: %w", err)
		}
		if status != http.StatusBadRequest {
			return fmt.Errorf("expected 400 (validation), got %d (msg=%s)", status, apiErr.Message)
		}
		fmt.Printf("    Wrong current password rejected with %d: %s\n", status, apiErr.Message)
		return nil
	})

	// --- Auth edge cases ---

	reporter.RunTest(flowAuth, "Edge: login with wrong password", func() error {
		tmpClient := NewAPIClient(client.BaseURL)
		_, err := tmpClient.Login(cfg.AdminUsername, "WrongPassword123")
		if err == nil {
			return fmt.Errorf("expected login to fail with wrong password")
		}
		fmt.Printf("    Login correctly rejected: %v\n", err)
		return nil
	})

	reporter.RunTest(flowAuth, "Edge: access protected route without token", func() error {
		tmpClient := NewAPIClient(client.BaseURL)
		_, statusCode, err := tmpClient.Get("/api/v1/projects")
		if err == nil && statusCode < 400 {
			return fmt.Errorf("expected error accessing protected route without token, got HTTP %d", statusCode)
		}
		fmt.Printf("    Access correctly rejected: %v\n", err)
		return nil
	})

	// --- User CRUD ---

	var testUserID uint
	mobileSuffix := time.Now().UnixNano() % 10_000_000
	originalMobile := fmt.Sprintf("090%07d", mobileSuffix)
	updatedMobile := fmt.Sprintf("091%07d", mobileSuffix)

	reporter.RunTest(flowAuth, "Create test user", func() error {
		body := CreateUserRequest{
			Username: prefix + "_user",
			Password: "TestPass123!",
			Fullname: "ITest Partner User",
			Email:    prefix + "@itest.local",
			Role:     "quanly",
			Mobile:   originalMobile,
		}
		var resp UserResponse
		if _, err := admin.PostInto("/api/v1/users", body, &resp); err != nil {
			return fmt.Errorf("create user: %w", err)
		}
		testUserID = resp.ID
		if err := AssertEqual("mobile", originalMobile, resp.Mobile); err != nil {
			return err
		}
		fmt.Printf("    Created user ID %d, username: %s\n", resp.ID, resp.Username)
		return AssertGreaterThan("id", uint(0), resp.ID)
	})

	defer func() {
		if testUserID != 0 {
			_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/users/%d", testUserID))
		}
	}()

	// PRD §5.3 "disable accounts" (PAYSUB-38 AC-02): a deactivated account
	// keeps its directory row but cannot log in; re-enabling restores login.
	reporter.RunTest(flowAuth, "Disable account blocks login, re-enable restores it", func() error {
		if testUserID == 0 {
			return fmt.Errorf("no test user ID")
		}
		off := false
		var disabled UserResponse
		if _, err := admin.PutInto(fmt.Sprintf("/api/v1/users/%d", testUserID), UpdateUserRequest{IsActive: &off}, &disabled); err != nil {
			return fmt.Errorf("disable user: %w", err)
		}
		if err := AssertEqual("is_active", false, disabled.IsActive); err != nil {
			return err
		}

		disableLogin := NewAPIClient(client.BaseURL)
		if _, err := disableLogin.Login(prefix+"_user", "TestPass123!"); err == nil {
			return fmt.Errorf("disabled account must not log in")
		}

		on := true
		var reenabled UserResponse
		if _, err := admin.PutInto(fmt.Sprintf("/api/v1/users/%d", testUserID), UpdateUserRequest{IsActive: &on}, &reenabled); err != nil {
			return fmt.Errorf("re-enable user: %w", err)
		}
		if err := AssertEqual("is_active", true, reenabled.IsActive); err != nil {
			return err
		}

		relogin := NewAPIClient(client.BaseURL)
		if _, err := relogin.Login(prefix+"_user", "TestPass123!"); err != nil {
			return fmt.Errorf("re-enabled account must log in: %w", err)
		}
		return nil
	})

	reporter.RunTest(flowAuth, "List users", func() error {
		var users []UserResponse
		if _, err := admin.GetInto("/api/v1/users?pageSize=10", &users); err != nil {
			return fmt.Errorf("list users: %w", err)
		}
		fmt.Printf("    Found %d users\n", len(users))
		return AssertSliceMinLen("users", len(users), 1)
	})

	reporter.RunTest(flowAuth, "List users sorted by computed field falls back to default", func() error {
		// Regression: sortBy=current_project_names (the Dự án column) used to
		// reach ORDER BY and fail with MySQL Error 1054 -> HTTP 500.
		var users []UserResponse
		if _, err := admin.GetInto("/api/v1/users?pageSize=10&sortBy=current_project_names&sortOrder=asc", &users); err != nil {
			return fmt.Errorf("list users with computed-field sort: %w", err)
		}
		return AssertSliceMinLen("users", len(users), 1)
	})

	// PAYSUB-49: role=<real role> is a supported filter — the employee-detail
	// manager picker calls GET /users?role=quanly and used to get 400 because
	// the binding enum was stale. The freshly created test user is quanly, so
	// the filter must return it.
	reporter.RunTest(flowAuth, "List users filters by role quanly", func() error {
		if testUserID == 0 {
			return fmt.Errorf("no test user ID")
		}
		var users []UserResponse
		if _, err := admin.GetInto("/api/v1/users?role=quanly&pageSize=500", &users); err != nil {
			return fmt.Errorf("list users by role quanly: %w", err)
		}
		found := false
		for _, u := range users {
			if u.ID == testUserID {
				found = true
			}
			if u.Role != "quanly" {
				return fmt.Errorf("role filter leaked role %q (user %d)", u.Role, u.ID)
			}
		}
		if !found {
			return fmt.Errorf("created quanly user %d missing from role=quanly list", testUserID)
		}
		return nil
	})

	reporter.RunTest(flowAuth, "List users rejects unknown role", func() error {
		_, statusCode, _ := admin.Get("/api/v1/users?role=bogus")
		if statusCode != 400 {
			return fmt.Errorf("unknown role must get HTTP 400, got %d", statusCode)
		}
		return nil
	})

	reporter.RunTest(flowAuth, "Get user by ID", func() error {
		if testUserID == 0 {
			return fmt.Errorf("no test user ID")
		}
		var resp UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", testUserID), &resp); err != nil {
			return fmt.Errorf("get user: %w", err)
		}
		if err := AssertEqual("username", prefix+"_user", resp.Username); err != nil {
			return err
		}
		return AssertEqual("mobile", originalMobile, resp.Mobile)
	})

	reporter.RunTest(flowAuth, "Update user fullname", func() error {
		if testUserID == 0 {
			return fmt.Errorf("no test user ID")
		}
		body := map[string]interface{}{"fullname": "ITest Updated Name"}
		if _, _, err := admin.Put(fmt.Sprintf("/api/v1/users/%d", testUserID), body); err != nil {
			return fmt.Errorf("update user: %w", err)
		}
		var resp UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", testUserID), &resp); err != nil {
			return fmt.Errorf("get after update: %w", err)
		}
		return AssertContains("fullname", resp.Fullname, "Updated Name")
	})

	reporter.RunTest(flowAuth, "Update and clear partner mobile", func() error {
		if testUserID == 0 {
			return fmt.Errorf("no test user ID")
		}
		body := map[string]interface{}{"mobile": updatedMobile}
		if _, statusCode, err := admin.Put(fmt.Sprintf("/api/v1/users/%d", testUserID), body); err != nil {
			return fmt.Errorf("update mobile: %w", err)
		} else if statusCode >= 400 {
			return fmt.Errorf("update mobile returned HTTP %d", statusCode)
		}
		var resp UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", testUserID), &resp); err != nil {
			return fmt.Errorf("get after mobile update: %w", err)
		}
		if err := AssertEqual("mobile", updatedMobile, resp.Mobile); err != nil {
			return err
		}
		if _, statusCode, err := admin.Put(fmt.Sprintf("/api/v1/users/%d", testUserID), map[string]interface{}{"mobile": ""}); err != nil {
			return fmt.Errorf("clear mobile: %w", err)
		} else if statusCode >= 400 {
			return fmt.Errorf("clear mobile returned HTTP %d", statusCode)
		}
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", testUserID), &resp); err != nil {
			return fmt.Errorf("get after mobile clear: %w", err)
		}
		return AssertEqual("mobile", "", resp.Mobile)
	})

	reporter.RunTest(flowAuth, "Get user summary", func() error {
		var resp UserSummaryResponse
		if _, err := admin.GetInto("/api/v1/users/summary", &resp); err != nil {
			return fmt.Errorf("user summary: %w", err)
		}
		fmt.Printf("    Total: %d, Admins: %d, Partners: %d\n",
			resp.TotalUsers, resp.TotalAdmins, resp.TotalPartners)
		return AssertGreaterThan("total_users", int64(0), resp.TotalUsers)
	})

	reporter.RunTest(flowAuth, "Reset user password", func() error {
		if testUserID == 0 {
			return fmt.Errorf("no test user ID")
		}
		body := ResetPasswordRequest{Password: "NewPass123!"}
		if _, _, err := admin.Post(fmt.Sprintf("/api/v1/users/%d/reset-password", testUserID), body); err != nil {
			return fmt.Errorf("reset password: %w", err)
		}
		// Verify login with new password
		tmpClient := NewAPIClient(client.BaseURL)
		if _, err := tmpClient.Login(prefix+"_user", "NewPass123!"); err != nil {
			return fmt.Errorf("login with new password: %w", err)
		}
		fmt.Printf("    Password reset and login verified\n")
		return nil
	})

	reporter.RunTest(flowAuth, "Delete test user", func() error {
		if testUserID == 0 {
			return fmt.Errorf("no test user ID")
		}
		if _, _, err := admin.Delete(fmt.Sprintf("/api/v1/users/%d", testUserID)); err != nil {
			return fmt.Errorf("delete user: %w", err)
		}
		testUserID = 0
		fmt.Printf("    Test user deleted\n")
		return nil
	})

	// --- Edge cases ---

	reporter.RunTest(flowAuth, "Edge: create user with short password", func() error {
		body := CreateUserRequest{
			Username: prefix + "_short",
			Password: "abc",
			Fullname: "ITest Short Pass",
		}
		_, statusCode, err := admin.PostExpectError("/api/v1/users", body)
		if err != nil {
			return fmt.Errorf("post: %w", err)
		}
		return AssertGreaterOrEqual("status", 400, statusCode)
	})

	reporter.RunTest(flowAuth, "Edge: create user with duplicate username", func() error {
		body := CreateUserRequest{
			Username: cfg.AdminUsername,
			Password: "TestPass123!",
			Fullname: "ITest Duplicate",
		}
		_, statusCode, err := admin.PostExpectError("/api/v1/users", body)
		if err != nil {
			return fmt.Errorf("post: %w", err)
		}
		return AssertGreaterOrEqual("status", 400, statusCode)
	})

	reporter.RunTest(flowAuth, "Edge: get non-existent user", func() error {
		_, statusCode, _ := admin.Get(fmt.Sprintf("/api/v1/users/%d", nonexistentID))
		if statusCode < 400 {
			return fmt.Errorf("expected error for non-existent user, got HTTP %d", statusCode)
		}
		return nil
	})

	reporter.RunTest(flowAuth, "Edge: update non-existent user", func() error {
		body := map[string]interface{}{"fullname": "Ghost"}
		_, statusCode, _ := admin.Put(fmt.Sprintf("/api/v1/users/%d", nonexistentID), body)
		if statusCode < 400 {
			return fmt.Errorf("expected error updating non-existent user, got HTTP %d", statusCode)
		}
		return nil
	})
}
