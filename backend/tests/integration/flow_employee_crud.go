package main

import (
	"encoding/json"
	"fmt"
)

const flowEmployee = "EmployeeCRUD"

func runEmployeeCRUDTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: Employee CRUD")

	admin := client.WithToken(data.AdminToken)
	prefix := cfg.UniquePrefix()
	testCCCD := prefix + "CCCD"

	var testEmpID uint

	// --- Create ---

	reporter.RunTest(flowEmployee, "Create test employee", func() error {
		body := CreateEmployeeRequest{
			Fullname: prefix + " Employee",
			CCCD:     testCCCD,
			Address:  "123 Test Street",
			Mobile:   uniqueMobile(),
		}
		var resp EmployeeResponse
		if _, err := admin.PostInto("/api/v1/employees", body, &resp); err != nil {
			return fmt.Errorf("create employee: %w", err)
		}
		testEmpID = resp.ID
		fmt.Printf("    Created employee ID %d\n", resp.ID)
		return AssertGreaterThan("id", uint(0), resp.ID)
	})

	var bankedEmpID uint

	defer func() {
		if testEmpID != 0 {
			_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/employees/%d", testEmpID))
		}
		if bankedEmpID != 0 {
			_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/employees/%d", bankedEmpID))
		}
	}()

	reporter.RunTest(flowEmployee, "Banks reference list returns seeded branches", func() error {
		var resp BanksResponse
		if _, err := admin.GetInto("/api/v1/banks", &resp); err != nil {
			return fmt.Errorf("list banks: %w", err)
		}
		if err := AssertSliceMinLen("banks", len(resp.Banks), 1); err != nil {
			return err
		}
		fmt.Printf("    Found %d bank branches\n", len(resp.Banks))
		return nil
	})

	reporter.RunTest(flowEmployee, "Create employee with complete bank set", func() error {
		var banks BanksResponse
		if _, err := admin.GetInto("/api/v1/banks", &banks); err != nil {
			return fmt.Errorf("list banks: %w", err)
		}
		if len(banks.Banks) == 0 {
			return fmt.Errorf("no seeded bank branches")
		}
		body := CreateEmployeeRequest{
			Fullname:          prefix + " Banked",
			CCCD:              testCCCD + "B",
			Mobile:            uniqueMobile(),
			BankID:            &banks.Banks[0].ID,
			BankAccountNumber: "0123456789",
			BankAccountName:   prefix + " BANKED",
		}
		var resp EmployeeResponse
		if _, err := admin.PostInto("/api/v1/employees", body, &resp); err != nil {
			return fmt.Errorf("create employee: %w", err)
		}
		bankedEmpID = resp.ID
		if resp.Bank == nil || resp.Bank.ID != banks.Banks[0].ID {
			return fmt.Errorf("create response did not echo bank branch")
		}
		return AssertEqual("bank_account_number", "0123456789", resp.BankAccountNumber)
	})

	reporter.RunTest(flowEmployee, "Bank fields round-trip through detail", func() error {
		if bankedEmpID == 0 {
			return fmt.Errorf("no banked employee ID")
		}
		var resp EmployeeResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d", bankedEmpID), &resp); err != nil {
			return fmt.Errorf("get employee: %w", err)
		}
		if resp.Bank == nil {
			return fmt.Errorf("bank branch missing on detail response")
		}
		if err := AssertGreaterThan("bank_id", uint(0), resp.Bank.ID); err != nil {
			return err
		}
		return AssertEqual("bank_account_name", prefix+" BANKED", resp.BankAccountName)
	})

	reporter.RunTest(flowEmployee, "Partial bank set is rejected with 400", func() error {
		body := CreateEmployeeRequest{
			Fullname:          prefix + " Partial",
			CCCD:              testCCCD + "P",
			Mobile:            uniqueMobile(),
			BankAccountNumber: "9876543210",
		}
		_, statusCode, err := admin.Post("/api/v1/employees", body)
		if statusCode == 400 {
			return nil
		}
		if err != nil {
			return fmt.Errorf("partial bank create: %w", err)
		}
		return fmt.Errorf("expected 400 for partial bank set, got %d", statusCode)
	})

	// --- Read ---

	reporter.RunTest(flowEmployee, "Get employee by ID", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		var resp EmployeeResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d", testEmpID), &resp); err != nil {
			return fmt.Errorf("get employee: %w", err)
		}
		if err := AssertEqual("id", testEmpID, resp.ID); err != nil {
			return err
		}
		return AssertEqual("cccd", testCCCD, resp.CCCD)
	})

	reporter.RunTest(flowEmployee, "Get employee by CCCD", func() error {
		var emp EmployeeResponse
		if _, err := admin.GetInto("/api/v1/employees/cccd/"+testCCCD, &emp); err != nil {
			return fmt.Errorf("get by CCCD: %w", err)
		}
		return AssertEqual("cccd", testCCCD, emp.CCCD)
	})

	reporter.RunTest(flowEmployee, "List employees", func() error {
		var list []EmployeeResponse
		if _, err := admin.GetInto("/api/v1/employees?pageSize=10", &list); err != nil {
			return fmt.Errorf("list employees: %w", err)
		}
		fmt.Printf("    Found %d employees\n", len(list))
		return AssertSliceMinLen("employees", len(list), 1)
	})

	reporter.RunTest(flowEmployee, "Get employee summary (all employees)", func() error {
		var summary EmployeesSummaryResponse
		if _, err := admin.GetInto("/api/v1/employees/summary", &summary); err != nil {
			return fmt.Errorf("employees summary: %w", err)
		}
		fmt.Printf("    Total: %d, Working: %d\n", summary.TotalEmployees, summary.TotalWorkingEmployees)
		return AssertGreaterThan("total_employees", int64(0), summary.TotalEmployees)
	})

	reporter.RunTest(flowEmployee, "Get employee individual summary", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		var summary EmployeeSummaryResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d/summary", testEmpID), &summary); err != nil {
			return fmt.Errorf("employee summary: %w", err)
		}
		fmt.Printf("    Total payroll payments: %d\n", summary.TotalPayrollPayments)
		return nil
	})

	reporter.RunTest(flowEmployee, "Get employee current projects", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		var projects interface{}
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d/current-projects", testEmpID), &projects); err != nil {
			return fmt.Errorf("current projects: %w", err)
		}
		return nil
	})

	reporter.RunTest(flowEmployee, "Get unassigned employees", func() error {
		var list []EmployeeResponse
		if _, err := admin.GetInto("/api/v1/employees/unassigned", &list); err != nil {
			return fmt.Errorf("unassigned employees: %w", err)
		}
		fmt.Printf("    Unassigned employees: %d\n", len(list))
		return nil
	})

	reporter.RunTest(flowEmployee, "Export employees (binary)", func() error {
		data, _, statusCode, err := admin.DownloadGet("/api/v1/employees/export")
		if err != nil {
			return fmt.Errorf("export: %w", err)
		}
		if err := AssertGreaterOrEqual("status", 200, statusCode); err != nil {
			return err
		}
		return AssertGreaterThan("file_size", 0, len(data))
	})

	// --- Update ---

	reporter.RunTest(flowEmployee, "Update employee fullname", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		newName := prefix + " Updated Name"
		body := UpdateEmployeeRequest{Fullname: &newName}
		if _, _, err := admin.Put(fmt.Sprintf("/api/v1/employees/%d", testEmpID), body); err != nil {
			return fmt.Errorf("update employee: %w", err)
		}
		var resp EmployeeResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d", testEmpID), &resp); err != nil {
			return fmt.Errorf("get after update: %w", err)
		}
		return AssertContains("fullname", resp.Fullname, "Updated Name")
	})

	reporter.RunTest(flowEmployee, "Update employee mobile", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		mobile := uniqueMobile()
		body := UpdateEmployeeRequest{Mobile: &mobile}
		if _, status, err := admin.Put(fmt.Sprintf("/api/v1/employees/%d", testEmpID), body); err != nil {
			return fmt.Errorf("update mobile: %w", err)
		} else if status >= 400 {
			return fmt.Errorf("update mobile returned HTTP %d", status)
		}
		var resp EmployeeResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d", testEmpID), &resp); err != nil {
			return fmt.Errorf("get after mobile update: %w", err)
		}
		fmt.Printf("    Mobile after update: %q\n", resp.Mobile)
		return AssertEqual("mobile", mobile, resp.Mobile)
	})

	// PAYSUB-105: address and date_of_birth must survive a PUT — the update
	// endpoint used to report 200 while silently dropping both fields (false
	// success reproducible by admin and giamdoc alike).
	reporter.RunTest(flowEmployee, "Update employee address and birth date persist", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		address := "Dia chi PAYSUB-105 " + prefix
		dob := "1990-05-20"
		body := UpdateEmployeeRequest{Address: &address, DateOfBirth: &dob}
		if _, status, err := admin.Put(fmt.Sprintf("/api/v1/employees/%d", testEmpID), body); err != nil {
			return fmt.Errorf("update address: %w", err)
		} else if status >= 400 {
			return fmt.Errorf("update address returned HTTP %d", status)
		}
		var resp EmployeeResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d", testEmpID), &resp); err != nil {
			return fmt.Errorf("get after address update: %w", err)
		}
		if err := AssertEqual("address", address, resp.Address); err != nil {
			return err
		}
		if resp.DateOfBirth == nil {
			return fmt.Errorf("date_of_birth: expected %s, got empty", dob)
		}
		return AssertEqual("date_of_birth", dob, *resp.DateOfBirth)
	})

	// --- Employee User Access ---

	reporter.RunTest(flowEmployee, "Get employee users (empty)", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		var users []EmployeeUserResponse
		if _, err := admin.GetInto(fmt.Sprintf("/api/v1/employees/%d/users", testEmpID), &users); err != nil {
			return fmt.Errorf("get employee users: %w", err)
		}
		fmt.Printf("    Employee users: %d\n", len(users))
		return nil
	})

	// PAYSUB-26: the users list exposes fullnames and emails, so a role with
	// no relation to the employee (giamdoc here — neither creator, admin, nor
	// granted) must get 403 instead of the list.
	reporter.RunTest(flowEmployee, "Employee users list denies unrelated giamdoc", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		giamdoc := NewAPIClient(client.BaseURL)
		if _, err := giamdoc.Login("giamdoc", cfg.CommonPassword); err != nil {
			reporter.Skip(flowEmployee, "Employee users list denies unrelated giamdoc", fmt.Sprintf("login giamdoc: %v", err))
			return nil
		}
		_, statusCode, _ := giamdoc.Get(fmt.Sprintf("/api/v1/employees/%d/users", testEmpID))
		if statusCode != 403 {
			return fmt.Errorf("unrelated giamdoc must get 403 on employee users list, got HTTP %d", statusCode)
		}
		return nil
	})

	// PAYSUB-26: a granted user (employee_users row) may read the list; the
	// grant/revoke flow itself is unchanged.
	reporter.RunTest(flowEmployee, "Employee users list allows granted partner", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		partner := client.WithToken(data.Partners[0].Token)
		var me UserResponse
		if _, err := partner.GetInto("/api/v1/auth/me", &me); err != nil {
			return fmt.Errorf("partner identity: %w", err)
		}
		var grantResp APIResponse
		if _, err := admin.PostInto(fmt.Sprintf("/api/v1/employees/%d/users", testEmpID), GrantEmployeeAccessRequest{UserID: me.ID}, &grantResp); err != nil {
			return fmt.Errorf("grant access: %w", err)
		}
		var users []EmployeeUserResponse
		if _, err := partner.GetInto(fmt.Sprintf("/api/v1/employees/%d/users", testEmpID), &users); err != nil {
			return fmt.Errorf("granted partner read: %w", err)
		}
		if _, _, err := admin.Delete(fmt.Sprintf("/api/v1/employees/%d/users/%d", testEmpID, me.ID)); err != nil {
			return fmt.Errorf("revoke access cleanup: %w", err)
		}
		return nil
	})

	// --- Delete ---

	reporter.RunTest(flowEmployee, "Delete test employee", func() error {
		if testEmpID == 0 {
			return fmt.Errorf("no test employee ID")
		}
		if _, _, err := admin.Delete(fmt.Sprintf("/api/v1/employees/%d", testEmpID)); err != nil {
			return fmt.Errorf("delete employee: %w", err)
		}
		testEmpID = 0
		fmt.Printf("    Test employee deleted\n")
		return nil
	})

	// --- Edge cases ---

	reporter.RunTest(flowEmployee, "Edge: create employee with missing CCCD", func() error {
		body := CreateEmployeeRequest{
			Fullname: prefix + " No CCCD",
		}
		_, statusCode, err := admin.PostExpectError("/api/v1/employees", body)
		if err != nil {
			return fmt.Errorf("post: %w", err)
		}
		return AssertGreaterOrEqual("status", 400, statusCode)
	})

	reporter.RunTest(flowEmployee, "Edge: create employee with duplicate CCCD", func() error {
		if len(data.Employees) == 0 {
			return fmt.Errorf("no existing employees for duplicate test")
		}
		body := CreateEmployeeRequest{
			Fullname: prefix + " Duplicate CCCD",
			CCCD:     data.Employees[0].CCCD,
		}
		_, statusCode, err := admin.PostExpectError("/api/v1/employees", body)
		if err != nil {
			return fmt.Errorf("post: %w", err)
		}
		return AssertGreaterOrEqual("status", 400, statusCode)
	})

	reporter.RunTest(flowEmployee, "Edge: get non-existent employee", func() error {
		_, statusCode, _ := admin.Get(fmt.Sprintf("/api/v1/employees/%d", nonexistentID))
		if statusCode < 400 {
			return fmt.Errorf("expected error for non-existent employee, got HTTP %d", statusCode)
		}
		return nil
	})

	// --- Global pool + self-service claim (partner duplicate prevention) ---
	// Uses a dedicated employee: the shared testEmpID is deleted by the time
	// these run, and claiming mutates the partner's scoped list.

	// Partner flow requires at least one partner account; skip silently otherwise.
	if len(data.Partners) > 0 {
		partner := client.WithToken(data.Partners[0].Token)
		poolCCCD := prefix + "POOL"
		var poolEmpID uint

		reporter.RunTest(flowEmployee, "Pool: create dedicated test employee", func() error {
			body := CreateEmployeeRequest{
				Fullname: prefix + " Pool Employee",
				CCCD:     poolCCCD,
				Mobile:   uniqueMobile(),
			}
			var resp EmployeeResponse
			if _, err := admin.PostInto("/api/v1/employees", body, &resp); err != nil {
				return fmt.Errorf("create pool employee: %w", err)
			}
			poolEmpID = resp.ID
			return AssertGreaterThan("id", uint(0), resp.ID)
		})

		defer func() {
			if poolEmpID != 0 {
				_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/employees/%d", poolEmpID))
			}
		}()

		reporter.RunTest(flowEmployee, "Duplicate check: global CCCD match with masked identifiers", func() error {
			if poolEmpID == 0 {
				return fmt.Errorf("no pool employee ID")
			}
			var resp struct {
				HasDuplicates bool `json:"has_duplicates"`
				Data          []struct {
					ID           uint     `json:"id"`
					Fullname     string   `json:"fullname"`
					CCCDMasked   string   `json:"cccd_masked"`
					MobileMasked string   `json:"mobile_masked"`
					MatchedOn    []string `json:"matched_on"`
				} `json:"data"`
			}
			if _, err := partner.GetInto("/api/v1/employees/duplicate-check?cccd="+poolCCCD, &resp); err != nil {
				return fmt.Errorf("duplicate check: %w", err)
			}
			if !resp.HasDuplicates {
				return fmt.Errorf("expected has_duplicates for CCCD %s", poolCCCD)
			}
			if len(resp.Data) == 0 || resp.Data[0].ID != poolEmpID {
				return fmt.Errorf("expected match on employee %d", poolEmpID)
			}
			masked := resp.Data[0].CCCDMasked
			if masked == "" || masked == poolCCCD {
				return fmt.Errorf("expected masked CCCD, got %q", masked)
			}
			if resp.Data[0].MobileMasked != "" {
				return fmt.Errorf("mobile must not be revealed on CCCD-only match")
			}
			return nil
		})

		reporter.RunTest(flowEmployee, "Duplicate check: no match", func() error {
			var resp struct {
				HasDuplicates bool `json:"has_duplicates"`
			}
			if _, err := partner.GetInto("/api/v1/employees/duplicate-check?cccd="+prefix+"UNKNOWN", &resp); err != nil {
				return fmt.Errorf("duplicate check: %w", err)
			}
			if resp.HasDuplicates {
				return fmt.Errorf("expected no duplicates for unknown CCCD")
			}
			return nil
		})

		reporter.RunTest(flowEmployee, "Duplicate check: requires identifier", func() error {
			_, statusCode, err := partner.Get("/api/v1/employees/duplicate-check")
			if err != nil {
				return fmt.Errorf("get: %w", err)
			}
			return AssertGreaterOrEqual("status", 400, statusCode)
		})

		reporter.RunTest(flowEmployee, "Global pool: partner sees all employees", func() error {
			if poolEmpID == 0 {
				return fmt.Errorf("no pool employee ID")
			}
			var employees []EmployeeResponse
			if _, err := partner.GetInto("/api/v1/employees?scope=global&pageSize=100&sortBy=created_at&sortOrder=desc", &employees); err != nil {
				return fmt.Errorf("global pool list: %w", err)
			}
			found := false
			for _, emp := range employees {
				if emp.ID == poolEmpID {
					found = true
					break
				}
			}
			if !found {
				return fmt.Errorf("partner global pool must include admin-created employee %d", poolEmpID)
			}
			return nil
		})

		reporter.RunTest(flowEmployee, "Claim: partner self-service request-access", func() error {
			if poolEmpID == 0 {
				return fmt.Errorf("no pool employee ID")
			}
			var resp APIResponse
			if _, err := partner.PostInto(fmt.Sprintf("/api/v1/employees/%d/request-access", poolEmpID), map[string]string{}, &resp); err != nil {
				return fmt.Errorf("request access: %w", err)
			}

			// Idempotent: second claim succeeds with "already managed" message.
			if _, err := partner.PostInto(fmt.Sprintf("/api/v1/employees/%d/request-access", poolEmpID), map[string]string{}, &resp); err != nil {
				return fmt.Errorf("idempotent request access: %w", err)
			}

			// Scoped default list must now include the claimed employee.
			var scoped []EmployeeResponse
			if _, err := partner.GetInto("/api/v1/employees?pageSize=100&sortBy=created_at&sortOrder=desc", &scoped); err != nil {
				return fmt.Errorf("scoped list: %w", err)
			}
			found := false
			for _, emp := range scoped {
				if emp.ID == poolEmpID {
					found = true
					break
				}
			}
			if !found {
				return fmt.Errorf("claimed employee %d must appear in partner scoped list", poolEmpID)
			}

			// Claiming must also authorize the detail endpoint that the partner UI
			// opens after a successful request-access action.
			var detail EmployeeDetailedResponse
			if _, err := partner.GetInto(fmt.Sprintf("/api/v1/employees/%d", poolEmpID), &detail); err != nil {
				return fmt.Errorf("claimed employee detail: %w", err)
			}
			if detail.ID != poolEmpID {
				return fmt.Errorf("claimed employee detail ID = %d, want %d", detail.ID, poolEmpID)
			}
			return nil
		})

		reporter.RunTest(flowEmployee, "Self-release: partner removes claimed employee from scoped list", func() error {
			if poolEmpID == 0 {
				return fmt.Errorf("no pool employee ID")
			}
			var me UserResponse
			if _, err := partner.GetInto("/api/v1/auth/me", &me); err != nil {
				return fmt.Errorf("partner identity: %w", err)
			}

			// The scoped list must annotate the claimed row as claimed — the
			// frontend remove affordance keys off it.
			var scoped []EmployeeResponse
			if _, err := partner.GetInto("/api/v1/employees?pageSize=100&sortBy=created_at&sortOrder=desc", &scoped); err != nil {
				return fmt.Errorf("scoped list: %w", err)
			}
			claimedSeen := false
			for _, emp := range scoped {
				if emp.ID == poolEmpID {
					if emp.IsClaimed == nil || !*emp.IsClaimed {
						return fmt.Errorf("claimed employee %d must carry is_claimed=true on the scoped list", poolEmpID)
					}
					claimedSeen = true
					break
				}
			}
			if !claimedSeen {
				return fmt.Errorf("claimed employee %d missing from scoped list before release", poolEmpID)
			}

			// Release: DELETE own access succeeds and drops the employee from
			// the scoped list while the global pool keeps it.
			if _, _, err := partner.Delete(fmt.Sprintf("/api/v1/employees/%d/users/%d", poolEmpID, me.ID)); err != nil {
				return fmt.Errorf("self-release: %w", err)
			}
			if _, err := partner.GetInto("/api/v1/employees?pageSize=100&sortBy=created_at&sortOrder=desc", &scoped); err != nil {
				return fmt.Errorf("scoped list after release: %w", err)
			}
			for _, emp := range scoped {
				if emp.ID == poolEmpID {
					return fmt.Errorf("released employee %d must leave the scoped list", poolEmpID)
				}
			}

			var pool []EmployeeResponse
			if _, err := partner.GetInto("/api/v1/employees?scope=global&pageSize=100&sortBy=created_at&sortOrder=desc", &pool); err != nil {
				return fmt.Errorf("global pool after release: %w", err)
			}
			stillPooled := false
			for _, emp := range pool {
				if emp.ID == poolEmpID {
					stillPooled = true
					break
				}
			}
			if !stillPooled {
				return fmt.Errorf("released employee %d must stay in the global pool", poolEmpID)
			}

			// No-row contract: releasing again is a silent 200 no-op.
			if _, _, err := partner.Delete(fmt.Sprintf("/api/v1/employees/%d/users/%d", poolEmpID, me.ID)); err != nil {
				return fmt.Errorf("idempotent self-release: %w", err)
			}

			// Re-claim to leave the partner scoped list as earlier tests found it.
			var resp APIResponse
			if _, err := partner.PostInto(fmt.Sprintf("/api/v1/employees/%d/request-access", poolEmpID), map[string]string{}, &resp); err != nil {
				return fmt.Errorf("re-claim after release: %w", err)
			}
			return nil
		})
	}

	reporter.RunTest(flowEmployee, "Edge: update non-existent employee", func() error {
		newName := "Ghost"
		body := UpdateEmployeeRequest{Fullname: &newName}
		_, statusCode, _ := admin.Put(fmt.Sprintf("/api/v1/employees/%d", nonexistentID), body)
		if statusCode < 400 {
			return fmt.Errorf("expected error updating non-existent employee, got HTTP %d", statusCode)
		}
		return nil
	})

	reporter.RunTest(flowEmployee, "Edge: delete non-existent employee", func() error {
		_, statusCode, _ := admin.Delete(fmt.Sprintf("/api/v1/employees/%d", nonexistentID))
		if statusCode < 400 {
			return fmt.Errorf("expected error deleting non-existent employee, got HTTP %d", statusCode)
		}
		return nil
	})

	// PAYSUB-90: quanly composes "Nhân viên của tôi" per project — claim a
	// whole project's team (instant self-grant, no approval), idempotent
	// re-claim, release. Ketoan/giamdoc are denied at the route policy.
	quanly, errQuanly := loginSaoKeRole(client, "quanly")
	ketoan, errKetoan := loginSaoKeRole(client, "ketoan")
	if errQuanly != nil || errKetoan != nil {
		reporter.Skip(flowEmployee, "Project claim role matrix", "partner role logins unavailable")
	} else {
		// Find a project with at least one assigned employee.
		var projects []ProjectResponse
		if _, err := admin.GetInto("/api/v1/projects?pageSize=20", &projects); err != nil || len(projects) == 0 {
			reporter.Skip(flowEmployee, "Project claim role matrix", "no projects discovered")
		} else {
			claimed := false
			for _, p := range projects {
				var assigned []struct {
					EmployeeID uint `json:"employee_id"`
				}
				if _, err := admin.GetInto(fmt.Sprintf("/api/v1/projects/%d/employees", p.ID), &assigned); err != nil || len(assigned) == 0 {
					continue
				}
				projID := p.ID
				// Release removes every grant the quanly holds on the project,
				// not only the freshly claimed rows — grants from earlier runs
				// (or a restored database) surface as already_managed at claim
				// time and are released too. Track the full managed total.
				var firstClaimTotal int

				reporter.RunTest(flowEmployee, "Project claim: quanly claims project team instantly", func() error {
					var first struct {
						Claimed         int `json:"claimed"`
						AlreadyManaged  int `json:"already_managed"`
					}
					if _, err := quanly.PostInto(fmt.Sprintf("/api/v1/projects/%d/claim", projID), nil, &first); err != nil {
						return fmt.Errorf("claim: %w", err)
					}
					if first.Claimed+first.AlreadyManaged == 0 {
						return fmt.Errorf("claim touched no employees")
					}
					firstClaimTotal = first.Claimed + first.AlreadyManaged

					// The claimed employees are visible in the scoped view.
					var mine []struct {
						ID uint `json:"id"`
					}
					if _, err := quanly.GetInto("/api/v1/employees?pageSize=50", &mine); err != nil {
						return fmt.Errorf("read mine view: %w", err)
					}
					seen := 0
					for _, emp := range mine {
						for _, a := range assigned {
							if emp.ID == a.EmployeeID {
								seen++
							}
						}
					}
					if seen != len(assigned) {
						return fmt.Errorf("scoped view holds %d/%d project employees", seen, len(assigned))
					}

					// Re-claim is idempotent: no duplicate grants, counted as managed.
					var second struct {
						Claimed        int `json:"claimed"`
						AlreadyManaged int `json:"already_managed"`
					}
					if _, err := quanly.PostInto(fmt.Sprintf("/api/v1/projects/%d/claim", projID), nil, &second); err != nil {
						return fmt.Errorf("re-claim: %w", err)
					}
					if second.Claimed != 0 || second.AlreadyManaged != first.Claimed+first.AlreadyManaged {
						return fmt.Errorf("re-claim not idempotent: claimed=%d already=%d", second.Claimed, second.AlreadyManaged)
					}
					return nil
				})

				// PAYSUB-155: the claimed project enters the "Dự án của tôi"
				// composition (scope=mine) and every quanly list row carries
				// the per-user is_claimed/can_open flags.
				reporter.RunTest(flowEmployee, "Project view scope: claimed project lists in mine with flags", func() error {
					var mineProjects []struct {
						ID        uint  `json:"id"`
						IsClaimed *bool `json:"is_claimed"`
						CanOpen   *bool `json:"can_open"`
					}
					if _, err := quanly.GetInto("/api/v1/projects?scope=mine&pageSize=100", &mineProjects); err != nil {
						return fmt.Errorf("read scope=mine: %w", err)
					}
					found := false
					for _, p := range mineProjects {
						if p.ID != projID {
							continue
						}
						if p.IsClaimed == nil || !*p.IsClaimed {
							return fmt.Errorf("project %d in mine list without is_claimed=true", projID)
						}
						if p.CanOpen == nil {
							return fmt.Errorf("project %d mine row missing can_open", projID)
						}
						found = true
					}
					if !found {
						return fmt.Errorf("claimed project %d missing from scope=mine list", projID)
					}

					var scopedProjects []struct {
						ID        uint  `json:"id"`
						IsClaimed *bool `json:"is_claimed"`
					}
					if _, err := quanly.GetInto("/api/v1/projects?pageSize=100", &scopedProjects); err != nil {
						return fmt.Errorf("read scoped list: %w", err)
					}
					for _, p := range scopedProjects {
						if p.ID == projID && (p.IsClaimed == nil || !*p.IsClaimed) {
							return fmt.Errorf("project %d scoped row missing is_claimed=true", projID)
						}
					}
					return nil
				})

				reporter.RunTest(flowEmployee, "Project release: quanly releases project team", func() error {
					resp, statusCode, err := quanly.Delete(fmt.Sprintf("/api/v1/projects/%d/claim", projID))
					if err != nil {
						return fmt.Errorf("release: %w", err)
					}
					if statusCode != 200 {
						return fmt.Errorf("release: want 200, got HTTP %d", statusCode)
					}
					// Grants only exist for employees this quanly actually
					// claimed — self-created employees are managed without a
					// row, so a team of own creations releases zero rows.
					var result struct {
						Released int `json:"released"`
					}
					if len(resp.Data) > 0 {
						if err := json.Unmarshal(resp.Data, &result); err != nil {
							return fmt.Errorf("decode release result: %w", err)
						}
					}
					if result.Released != firstClaimTotal {
						return fmt.Errorf("released %d, want %d (every grant row the quanly held on the project)", result.Released, firstClaimTotal)
					}
					return nil
				})

				// PAYSUB-155: after release the project leaves the mine
				// composition; any remaining list row flips is_claimed to
				// false.
				reporter.RunTest(flowEmployee, "Project view scope: released project leaves mine", func() error {
					var mineProjects []struct {
						ID        uint `json:"id"`
						IsClaimed *bool `json:"is_claimed"`
					}
					if _, err := quanly.GetInto("/api/v1/projects?scope=mine&pageSize=100", &mineProjects); err != nil {
						return fmt.Errorf("read scope=mine after release: %w", err)
					}
					for _, p := range mineProjects {
						if p.ID == projID {
							return fmt.Errorf("released project %d still listed in scope=mine", projID)
						}
					}

					var scopedProjects []struct {
						ID        uint  `json:"id"`
						IsClaimed *bool `json:"is_claimed"`
					}
					if _, err := quanly.GetInto("/api/v1/projects?pageSize=100", &scopedProjects); err != nil {
						return fmt.Errorf("read scoped list after release: %w", err)
					}
					for _, p := range scopedProjects {
						if p.ID == projID && p.IsClaimed != nil && *p.IsClaimed {
							return fmt.Errorf("released project %d still is_claimed=true", projID)
						}
					}
					return nil
				})

				// PAYSUB-155: scope=mine is quanly-only — other partner roles
				// get the plain list without the per-user flags.
				reporter.RunTest(flowEmployee, "Project view scope: ketoan list has no per-user flags", func() error {
					var ketoanProjects []struct {
						ID        uint  `json:"id"`
						IsClaimed *bool `json:"is_claimed"`
						CanOpen   *bool `json:"can_open"`
					}
					_, err := ketoan.GetInto("/api/v1/projects?scope=mine&pageSize=20", &ketoanProjects)
					if err != nil {
						return fmt.Errorf("ketoan scope=mine: %w", err)
					}
					for _, p := range ketoanProjects {
						if p.IsClaimed != nil || p.CanOpen != nil {
							return fmt.Errorf("ketoan project %d carries per-user flags", p.ID)
						}
					}
					return nil
				})

				reporter.RunTest(flowEmployee, "Project claim denied for ketoan", func() error {
					_, statusCode, err := ketoan.Post(fmt.Sprintf("/api/v1/projects/%d/claim", projID), nil)
					if err != nil {
						return err
					}
					if statusCode != 403 {
						return fmt.Errorf("ketoan claim: want 403, got HTTP %d", statusCode)
					}
					return nil
				})

				claimed = true
				break
			}
			if !claimed {
				reporter.Skip(flowEmployee, "Project claim role matrix", "no project with assigned employees")
			}
		}
	}

	// --- PAYSUB-134: view management — "Xóa khỏi danh sách của tôi" removes
	// ANY row of the view (created and project-visible rows included), the
	// exclusion is per-user only (access and other lists are untouched), and
	// "Gỡ dự án"/"+ Thêm dự án" remove and re-add a whole team. ---
	viewQuanly, errViewQuanly := loginSaoKeRole(client, "quanly")
	if errViewQuanly != nil {
		reporter.Skip(flowEmployee, "View management", fmt.Sprintf("login quanly: %v", errViewQuanly))
	} else {
		defer execPayrollSQL("DELETE FROM employee_view_hidden")

		var me struct {
			ID uint `json:"id"`
		}
		if _, err := viewQuanly.GetInto("/api/v1/auth/me", &me); err != nil || me.ID == 0 {
			reporter.Skip(flowEmployee, "View management", fmt.Sprintf("auth/me: %v", err))
		} else {
			reporter.RunTest(flowEmployee, "View remove: quanly drops ANY row from own view; access intact", func() error {
				var scoped []EmployeeResponse
				if _, err := viewQuanly.GetInto("/api/v1/employees?pageSize=100", &scoped); err != nil {
					return fmt.Errorf("scoped list: %w", err)
				}
				if len(scoped) == 0 {
					return fmt.Errorf("view is empty — nothing to remove")
				}
				target := scoped[0]

				if _, statusCode, err := viewQuanly.Delete(fmt.Sprintf("/api/v1/employees/%d/users/%d", target.ID, me.ID)); err != nil {
					return fmt.Errorf("remove from view: %w", err)
				} else if statusCode != 200 {
					return fmt.Errorf("remove from view: want 200, got HTTP %d", statusCode)
				}

				var after []EmployeeResponse
				if _, err := viewQuanly.GetInto("/api/v1/employees?pageSize=100", &after); err != nil {
					return fmt.Errorf("scoped list after remove: %w", err)
				}
				for _, emp := range after {
					if emp.ID == target.ID {
						return fmt.Errorf("employee %d still in the view after remove", target.ID)
					}
				}

				// The exclusion is a view filter, not an access change: the
				// row survives in the global pool and remains readable.
				var pool []EmployeeResponse
				if _, err := viewQuanly.GetInto("/api/v1/employees?scope=global&pageSize=100", &pool); err != nil {
					return fmt.Errorf("global pool: %w", err)
				}
				poolSeen := false
				for _, emp := range pool {
					if emp.ID == target.ID {
						poolSeen = true
						break
					}
				}
				if !poolSeen {
					return fmt.Errorf("removed row %d vanished from the global pool — access must stay intact", target.ID)
				}

				// Re-add ("yêu cầu quản lý lại từ 'Tất cả NV'") restores the row.
				var resp APIResponse
				if _, err := viewQuanly.PostInto(fmt.Sprintf("/api/v1/employees/%d/request-access", target.ID), map[string]string{}, &resp); err != nil {
					return fmt.Errorf("re-add: %w", err)
				}
				var back []EmployeeResponse
				if _, err := viewQuanly.GetInto("/api/v1/employees?pageSize=100", &back); err != nil {
					return fmt.Errorf("scoped list after re-add: %w", err)
				}
				for _, emp := range back {
					if emp.ID == target.ID {
						return nil
					}
				}
				return fmt.Errorf("employee %d did not return to the view after re-add", target.ID)
			})

			reporter.RunTest(flowEmployee, "View release: 'Gỡ dự án' drops the team; '+ Thêm dự án' re-adds it", func() error {
				var projects []ProjectResponse
				if _, err := admin.GetInto("/api/v1/projects?pageSize=20", &projects); err != nil {
					return fmt.Errorf("projects: %w", err)
				}
				projID, team := uint(0), []uint{}
				for _, p := range projects {
					var assigned []struct {
						EmployeeID uint `json:"employee_id"`
					}
					if _, err := admin.GetInto(fmt.Sprintf("/api/v1/projects/%d/employees", p.ID), &assigned); err != nil || len(assigned) == 0 {
						continue
					}
					projID = p.ID
					for _, a := range assigned {
						team = append(team, a.EmployeeID)
					}
					break
				}
				if projID == 0 {
					return fmt.Errorf("no project with assigned employees")
				}

				var claimResp APIResponse
				if _, err := viewQuanly.PostInto(fmt.Sprintf("/api/v1/projects/%d/claim", projID), nil, &claimResp); err != nil {
					return fmt.Errorf("claim: %w", err)
				}
				if _, statusCode, err := viewQuanly.Delete(fmt.Sprintf("/api/v1/projects/%d/claim", projID)); err != nil {
					return fmt.Errorf("release: %w", err)
				} else if statusCode != 200 {
					return fmt.Errorf("release: want 200, got HTTP %d", statusCode)
				}

				// The whole team leaves the view — including rows membership
				// would otherwise keep (creation, shares, other grants).
				var after []EmployeeResponse
				if _, err := viewQuanly.GetInto("/api/v1/employees?pageSize=100", &after); err != nil {
					return fmt.Errorf("scoped list after release: %w", err)
				}
				inView := map[uint]bool{}
				for _, emp := range after {
					inView[emp.ID] = true
				}
				for _, id := range team {
					if inView[id] {
						return fmt.Errorf("project %d employee %d still in the view after 'Gỡ dự án'", projID, id)
					}
				}

				// "+ Thêm dự án" brings the team back.
				if _, err := viewQuanly.PostInto(fmt.Sprintf("/api/v1/projects/%d/claim", projID), nil, &claimResp); err != nil {
					return fmt.Errorf("re-claim: %w", err)
				}
				var back []EmployeeResponse
				if _, err := viewQuanly.GetInto("/api/v1/employees?pageSize=100", &back); err != nil {
					return fmt.Errorf("scoped list after re-claim: %w", err)
				}
				backIn := map[uint]bool{}
				for _, emp := range back {
					backIn[emp.ID] = true
				}
				for _, id := range team {
					if !backIn[id] {
						return fmt.Errorf("project %d employee %d did not return to the view after '+ Thêm dự án'", projID, id)
					}
				}
				return nil
			})

			reporter.RunTest(flowEmployee, "View exclusion is per-user: admin's list unaffected", func() error {
				var scoped []EmployeeResponse
				if _, err := viewQuanly.GetInto("/api/v1/employees?pageSize=100", &scoped); err != nil || len(scoped) == 0 {
					return fmt.Errorf("scoped list: %v", err)
				}
				target := scoped[0]

				// Count-based (not page membership): the admin list pages at
				// 100 rows and old employees sort beyond page 1.
				var before []EmployeeResponse
				beforeResp, err := admin.GetInto("/api/v1/employees?pageSize=100", &before)
				if err != nil || beforeResp.Pagination == nil {
					return fmt.Errorf("admin list before: %v", err)
				}
				beforeTotal := beforeResp.Pagination.TotalRecords

				if _, statusCode, err := viewQuanly.Delete(fmt.Sprintf("/api/v1/employees/%d/users/%d", target.ID, me.ID)); err != nil || statusCode != 200 {
					return fmt.Errorf("remove from view: %v (HTTP %d)", err, statusCode)
				}

				var after []EmployeeResponse
				afterResp, err := admin.GetInto("/api/v1/employees?pageSize=100", &after)
				if err != nil || afterResp.Pagination == nil {
					return fmt.Errorf("admin list after: %v", err)
				}
				if afterResp.Pagination.TotalRecords != beforeTotal {
					return fmt.Errorf("admin totalRecords moved %d -> %d — view exclusions are per-user",
						beforeTotal, afterResp.Pagination.TotalRecords)
				}

				// The hidden row itself must stay readable for admin.
				if _, statusCode, err := admin.Get(fmt.Sprintf("/api/v1/employees/%d", target.ID)); err != nil || statusCode != 200 {
					return fmt.Errorf("admin lost access to employee %d: %v (HTTP %d)", target.ID, err, statusCode)
				}
				return nil
			})
		}
	}
}
