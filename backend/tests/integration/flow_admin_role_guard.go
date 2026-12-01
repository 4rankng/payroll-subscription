package main

import (
	"fmt"
)

const flowAdminRoleGuard = "AdminRoleGuard"

// runAdminRoleGuardTests pins the admin-minting contract: only an admin can
// create an admin account or elevate an existing user to admin. Giamdoc keeps
// its user-creation rights, but the admin role stays out of its reach, and
// its other capabilities must keep working — a full-edit payload always
// carries the target's current role, so editing an existing admin (role
// unchanged) must not trip the guard.
func runAdminRoleGuardTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: Admin Role Guard (only admin mints admin)")

	admin := client.WithToken(data.AdminToken)
	prefix := cfg.UniquePrefix()
	password := "TestPass123!"

	// Fixture: a giamdoc account, created by admin (allowed), then logged in.
	giamdocUsername := prefix + "_gd_guard"
	var giamdoc UserResponse
	if _, err := admin.PostInto("/api/v1/users", CreateUserRequest{
		Username: giamdocUsername,
		Password: password,
		Fullname: "ITest Admin Role Guard Giamdoc",
		Role:     "giamdoc",
	}, &giamdoc); err != nil {
		reporter.Record(TestResult{Flow: flowAdminRoleGuard, Name: "create giamdoc fixture", Status: StatusFail, Error: fmt.Errorf("create giamdoc fixture: %w", err).Error()})
		return
	}
	defer func() { _, _, _ = admin.Delete(fmt.Sprintf("/api/v1/users/%d", giamdoc.ID)) }()

	gd := NewAPIClient(client.BaseURL)
	if _, err := gd.Login(giamdocUsername, password); err != nil {
		reporter.Record(TestResult{Flow: flowAdminRoleGuard, Name: "login giamdoc fixture", Status: StatusFail, Error: fmt.Errorf("login giamdoc fixture: %w", err).Error()})
		return
	}

	// Fixture: an admin account created by admin — the sanctioned path.
	adminTargetUsername := prefix + "_adm_guard"
	var adminTarget UserResponse
	if _, err := admin.PostInto("/api/v1/users", CreateUserRequest{
		Username: adminTargetUsername,
		Password: password,
		Fullname: "ITest Admin Role Guard Admin",
		Role:     "admin",
	}, &adminTarget); err != nil {
		reporter.Record(TestResult{Flow: flowAdminRoleGuard, Name: "admin creates admin account", Status: StatusFail, Error: fmt.Errorf("admin creates admin: %w", err).Error()})
		return
	}
	defer func() { _, _, _ = admin.Delete(fmt.Sprintf("/api/v1/users/%d", adminTarget.ID)) }()

	reporter.RunTest(flowAdminRoleGuard, "Admin-created admin has role admin persisted", func() error {
		var got UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", adminTarget.ID), &got); err != nil {
			return fmt.Errorf("get created admin: %w", err)
		}
		if got.Role != "admin" {
			return fmt.Errorf("expected persisted role admin, got %q", got.Role)
		}
		return nil
	})

	reporter.RunTest(flowAdminRoleGuard, "Giamdoc creating admin account is rejected", func() error {
		attempted := prefix + "_gd_admin_try"
		_, status, err := gd.PostExpectError("/api/v1/users", CreateUserRequest{
			Username: attempted,
			Password: password,
			Fullname: "ITest Guard Elevate Attempt",
			Role:     "admin",
		})
		if err != nil {
			return fmt.Errorf("request: %w", err)
		}
		if status != 403 {
			return fmt.Errorf("expected 403 for giamdoc creating admin, got %d", status)
		}
		var matches []UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users?search=%s&role=admin", attempted), &matches); err != nil {
			return fmt.Errorf("verify no admin created: %w", err)
		}
		if len(matches) != 0 {
			return fmt.Errorf("admin-role user %s must not exist after rejection", attempted)
		}
		return nil
	})

	// Fixture: giamdoc creates a quanly target (its normal capability).
	targetUsername := prefix + "_gd_target"
	var target UserResponse
	if _, err := gd.PostInto("/api/v1/users", CreateUserRequest{
		Username: targetUsername,
		Password: password,
		Fullname: "ITest Guard Giamdoc Target",
		Role:     "quanly",
	}, &target); err != nil {
		reporter.Record(TestResult{Flow: flowAdminRoleGuard, Name: "giamdoc creates quanly fixture", Status: StatusFail, Error: fmt.Errorf("giamdoc creates quanly: %w", err).Error()})
		return
	}
	defer func() { _, _, _ = admin.Delete(fmt.Sprintf("/api/v1/users/%d", target.ID)) }()

	reporter.RunTest(flowAdminRoleGuard, "Giamdoc-created user has requested non-admin role", func() error {
		var got UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", target.ID), &got); err != nil {
			return fmt.Errorf("get giamdoc-created user: %w", err)
		}
		if got.Role != "quanly" {
			return fmt.Errorf("expected persisted role quanly, got %q", got.Role)
		}
		return nil
	})

	reporter.RunTest(flowAdminRoleGuard, "Giamdoc promoting non-admin to admin is rejected", func() error {
		adminRole := "admin"
		_, status, err := gd.PutExpectError(fmt.Sprintf("/api/v1/users/%d", target.ID), UpdateUserRequest{Role: &adminRole})
		if err != nil {
			return fmt.Errorf("request: %w", err)
		}
		if status != 403 {
			return fmt.Errorf("expected 403 for giamdoc promotion to admin, got %d", status)
		}
		var got UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", target.ID), &got); err != nil {
			return fmt.Errorf("verify role unchanged: %w", err)
		}
		if got.Role != "quanly" {
			return fmt.Errorf("target role must be unchanged after rejection, got %q", got.Role)
		}
		return nil
	})

	reporter.RunTest(flowAdminRoleGuard, "Giamdoc editing an existing admin with role unchanged succeeds", func() error {
		newFullname := "ITest Guard Admin Renamed"
		adminRole := "admin"
		var updated UserResponse
		if _, err := gd.PutInto(fmt.Sprintf("/api/v1/users/%d", adminTarget.ID), UpdateUserRequest{Role: &adminRole, Fullname: &newFullname}, &updated); err != nil {
			return fmt.Errorf("edit admin as giamdoc: %w", err)
		}
		var got UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", adminTarget.ID), &got); err != nil {
			return fmt.Errorf("verify edited admin: %w", err)
		}
		if got.Role != "admin" {
			return fmt.Errorf("edited admin must keep role admin, got %q", got.Role)
		}
		if got.Fullname != newFullname {
			return fmt.Errorf("edit must apply, fullname got %q", got.Fullname)
		}
		return nil
	})

	reporter.RunTest(flowAdminRoleGuard, "Giamdoc changing role between non-admin roles succeeds", func() error {
		ketoanRole := "ketoan"
		var updated UserResponse
		if _, err := gd.PutInto(fmt.Sprintf("/api/v1/users/%d", target.ID), UpdateUserRequest{Role: &ketoanRole}, &updated); err != nil {
			return fmt.Errorf("giamdoc role change quanly to ketoan: %w", err)
		}
		var got UserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/users/%d", target.ID), &got); err != nil {
			return fmt.Errorf("verify role change: %w", err)
		}
		if got.Role != "ketoan" {
			return fmt.Errorf("expected persisted role ketoan, got %q", got.Role)
		}
		return nil
	})
}
