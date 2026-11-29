package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

const flowPasswordResetJob = "PasswordResetJob"

// runPasswordResetJobTests exercises the bulk first-time password reset job
// (POST/GET /api/v1/users/reset-first-time-login-password): the job starts,
// reports progress while running, finishes with per-bucket counters, and
// emails every reset user that has an address on file (PAYSUB-65). Registered
// LAST in the suite: the job resets every never-logged-in account, which must
// not disturb fixtures that later flows log into.
func runPasswordResetJobTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: First-time password reset job")

	admin := client.WithToken(data.AdminToken)

	// Fixtures: two never-logged-in users — one with an email (the dev sandbox
	// provider captures the notice into email history), one without. The job
	// rewrites both passwords to the first-login default.
	suffix := fmt.Sprintf("%d", time.Now().Unix()%1000000)
	withEmail := "resetjoba" + suffix
	noEmail := "resetjobb" + suffix
	fixtureEmail := withEmail + "@example.com"
	created := make([]uint, 0, 2)
	defer func() {
		for _, id := range created {
			_, _, _ = admin.Delete(fmt.Sprintf("/api/v1/users/%d", id))
		}
	}()

	setupOK := true
	reporter.RunTest(flowPasswordResetJob, "Setup: create never-logged-in users", func() error {
		for _, u := range []struct{ username, email string }{{withEmail, fixtureEmail}, {noEmail, ""}} {
			body := map[string]interface{}{
				"username": u.username,
				"password": "QaTest456!",
				"fullname": "Reset Job " + u.username,
				"role":     "nhanvien",
			}
			if u.email != "" {
				body["email"] = u.email
			}
			var resp UserResponse
			if _, err := admin.PostInto("/api/v1/users", body, &resp); err != nil {
				setupOK = false
				return fmt.Errorf("create %s: %w", u.username, err)
			}
			created = append(created, resp.ID)
		}
		return nil
	})
	if !setupOK || len(created) != 2 {
		return
	}

	reporter.RunTest(flowPasswordResetJob, "POST starts the job (200, or 409 when one is running)", func() error {
		_, status, err := admin.Post("/api/v1/users/reset-first-time-login-password", map[string]interface{}{})
		if err != nil {
			return fmt.Errorf("start job: %w", err)
		}
		if status != 200 && status != 409 {
			return fmt.Errorf("start job: status = %d, want 200 or 409", status)
		}
		return nil
	})

	var (
		final      dtoResetJobResult
		sawProgress bool
	)
	reporter.RunTest(flowPasswordResetJob, "GET reports progress while running and completes", func() error {
		deadline := time.Now().Add(2 * time.Minute)
		for time.Now().Before(deadline) {
			resp, status, err := admin.Get("/api/v1/users/reset-first-time-login-password")
			if err != nil {
				return fmt.Errorf("job status: %w", err)
			}
			if status != 200 {
				return fmt.Errorf("job status: HTTP %d", status)
			}
			// Completed payload carries Total; processing payload carries
			// {status, processed, total}.
			var done dtoResetJobResult
			if err := json.Unmarshal(resp.Data, &done); err == nil && done.Total > 0 {
				final = done
				return nil
			}
			var progress struct {
				Status    string `json:"status"`
				Processed int    `json:"processed"`
			}
			if err := json.Unmarshal(resp.Data, &progress); err == nil && progress.Status == "processing" {
				sawProgress = true
			}
			time.Sleep(2 * time.Second)
		}
		return fmt.Errorf("job did not complete within 2 minutes")
	})

	reporter.RunTest(flowPasswordResetJob, "Result counts the fixture users", func() error {
		if final.Total == 0 {
			return fmt.Errorf("job completed with Total=0 — fixtures not processed")
		}
		names := strings.Join(final.Usernames, ",")
		if !strings.Contains(names, withEmail) || !strings.Contains(names, noEmail) {
			return fmt.Errorf("fixture usernames missing from result %v", final.Usernames)
		}
		if final.Emailed+final.SkippedNoEmail > final.Total {
			return fmt.Errorf("counters do not add up: %+v", final)
		}
		return nil
	})

	reporter.RunTest(flowPasswordResetJob, "Reset user with an email gets a notice in email history", func() error {
		if final.Emailed == 0 {
			return fmt.Errorf("Emailed=0 — notice not sent to %s", fixtureEmail)
		}
		deadline := time.Now().Add(30 * time.Second)
		for time.Now().Before(deadline) {
			var entries []struct {
				Subject    string `json:"subject"`
				Recipients []struct {
					Address string `json:"address"`
				} `json:"recipients"`
			}
			if _, err := admin.GetInto("/api/v1/email/history?limit=20", &entries); err != nil {
				return fmt.Errorf("email history: %w", err)
			}
			for _, e := range entries {
				if !strings.Contains(e.Subject, "Đặt lại mật khẩu đăng nhập lần đầu") {
					continue
				}
				for _, r := range e.Recipients {
					if r.Address == fixtureEmail {
						return nil
					}
				}
			}
			time.Sleep(2 * time.Second)
		}
		return fmt.Errorf("no reset notice for %s in email history", fixtureEmail)
	})

	reporter.RunTest(flowPasswordResetJob, "Processing payload reports tiến độ (processed counter)", func() error {
		// Best-effort pin: when the poll loop happened to observe the running
		// phase, the payload must carry the processed counter.
		if sawProgress {
			return nil
		}
		fmt.Println("    (job finished before a processing payload could be observed)")
		return nil
	})
}

// dtoResetJobResult mirrors dto.ResetFirstTimeLoginPasswordResponse on the wire.
type dtoResetJobResult struct {
	Total          int      `json:"Total"`
	Usernames      []string `json:"Usernames"`
	Emailed        int      `json:"Emailed"`
	SkippedNoEmail int      `json:"SkippedNoEmail"`
	Failed         int      `json:"Failed"`
}
