package main

import (
	"bytes"
	"fmt"
	"time"
)

const flowDBExport = "DBExport"

// runDBExportTests exercises the frontend /exports contract over the
// full-database export job (PAYSUB-64): create in both wire shapes, status
// polling to completion, list, export-type validation, and the file download.
func runDBExportTests(client *APIClient, data *TestData, reporter *Reporter, cfg *TestConfig) {
	reporter.PrintSection("FLOW: DB export (/exports contract)")

	admin := client.WithToken(data.AdminToken)

	var jobID string
	reporter.RunTest(flowDBExport, "POST /exports {type:database} creates the job", func() error {
		var wire struct {
			ExportID   string `json:"exportId"`
			ExportType string `json:"exportType"`
			Status     string `json:"status"`
		}
		if _, err := admin.PostInto("/api/v1/exports", map[string]interface{}{"type": "database"}, &wire); err != nil {
			return fmt.Errorf("create export: %w", err)
		}
		if wire.ExportID == "" || wire.ExportType != "database" {
			return fmt.Errorf("create export: unexpected payload %+v", wire)
		}
		if wire.Status != "processing" && wire.Status != "completed" {
			return fmt.Errorf("create export: status = %q, want processing|completed", wire.Status)
		}
		jobID = wire.ExportID
		return nil
	})
	if jobID == "" {
		return
	}

	reporter.RunTest(flowDBExport, "POST /exports/database is the path shape", func() error {
		var wire struct {
			ExportID string `json:"exportId"`
		}
		if _, err := admin.PostInto("/api/v1/exports/database", map[string]interface{}{}, &wire); err != nil {
			return fmt.Errorf("create export (path): %w", err)
		}
		if wire.ExportID == "" {
			return fmt.Errorf("create export (path): empty exportId")
		}
		return nil
	})

	reporter.RunTest(flowDBExport, "POST /exports rejects unsupported export types", func() error {
		apiErr, status, err := admin.PostExpectError("/api/v1/exports", map[string]interface{}{"type": "employees"})
		if err != nil {
			return fmt.Errorf("expected 400, got transport error: %w", err)
		}
		if status != 400 {
			return fmt.Errorf("unsupported type: status = %d, want 400 (%v)", status, apiErr)
		}
		return nil
	})

	reporter.RunTest(flowDBExport, "GET /exports/{id} reports progress until completed", func() error {
		deadline := time.Now().Add(2 * time.Minute)
		sawProcessing := false
		for time.Now().Before(deadline) {
			var wire struct {
				ExportID string `json:"exportId"`
				Status   string `json:"status"`
				Progress int    `json:"progress"`
			}
			if _, err := admin.GetInto("/api/v1/exports/"+jobID, &wire); err != nil {
				return fmt.Errorf("export status: %w", err)
			}
			if wire.Status == "processing" {
				sawProcessing = true
			}
			if wire.Status == "completed" {
				if !sawProcessing && wire.Progress != 100 {
					return fmt.Errorf("completed with progress = %d", wire.Progress)
				}
				return nil
			}
			if wire.Status == "failed" {
				return fmt.Errorf("export job failed")
			}
			time.Sleep(2 * time.Second)
		}
		return fmt.Errorf("export job did not complete within 2 minutes")
	})

	reporter.RunTest(flowDBExport, "GET /exports lists the job", func() error {
		var payload struct {
			Exports []struct {
				ExportID string `json:"exportId"`
			} `json:"exports"`
		}
		if _, err := admin.GetInto("/api/v1/exports", &payload); err != nil {
			return fmt.Errorf("list exports: %w", err)
		}
		for _, e := range payload.Exports {
			if e.ExportID == jobID {
				return nil
			}
		}
		return fmt.Errorf("job %s missing from list (%d entries)", jobID, len(payload.Exports))
	})

	reporter.RunTest(flowDBExport, "GET /exports/database is the type shape", func() error {
		var payload struct {
			Exports []struct {
				ExportID   string `json:"exportId"`
				ExportType string `json:"exportType"`
			} `json:"exports"`
		}
		if _, err := admin.GetInto("/api/v1/exports/database", &payload); err != nil {
			return fmt.Errorf("list by type: %w", err)
		}
		if len(payload.Exports) == 0 {
			return fmt.Errorf("type listing empty")
		}
		for _, e := range payload.Exports {
			if e.ExportType != "database" {
				return fmt.Errorf("unexpected exportType %q in type listing", e.ExportType)
			}
		}
		return nil
	})

	reporter.RunTest(flowDBExport, "GET /exports/{id}/download returns the workbook", func() error {
		body, headers, status, err := admin.DownloadGet("/api/v1/exports/" + jobID + "/download")
		if err != nil {
			return fmt.Errorf("download: %w", err)
		}
		if status != 200 {
			return fmt.Errorf("download: HTTP %d", status)
		}
		if len(body) < 4 || !bytes.HasPrefix(body, []byte("PK")) {
			return fmt.Errorf("download: %d bytes, not a zip/xlsx payload", len(body))
		}
		if cd := headers.Get("Content-Disposition"); cd == "" {
			return fmt.Errorf("download: missing Content-Disposition")
		}
		return nil
	})
}
