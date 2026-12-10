package handlers

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"api-server/internal/app/services/billing"
	"api-server/internal/app/services/infrastructure"
	"api-server/internal/constants"
	"api-server/internal/pkg/clock"
	"api-server/internal/transport/http/response"
	"api-server/internal/transport/http/uploadguard"

	"github.com/gin-gonic/gin"
)

const bulkTransferContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

// BulkTransferHandler serves the Chuyển lô bank-file export: the MBank
// eMB_BulkPayment workbook of every approved-but-unpaid timesheet row in the
// picked window, grouped per employee.
type BulkTransferHandler struct {
	bulk  *billing.BulkTransferService
	audit *infrastructure.AuditService
}

func NewBulkTransferHandler(bulk *billing.BulkTransferService, audit *infrastructure.AuditService) *BulkTransferHandler {
	return &BulkTransferHandler{bulk: bulk, audit: audit}
}

// bulkTransferExportRequest is the Chuyển lô dialog payload: the inclusive
// payment window (YYYY-MM-DD) and the optional Bộ lọc nâng cao selections.
type bulkTransferExportRequest struct {
	FromDate    string `json:"from_date" binding:"required"`
	ToDate      string `json:"to_date" binding:"required"`
	ProjectIDs  []uint `json:"project_ids"`
	EmployeeIDs []uint `json:"employee_ids"`
}

// Export streams the MBank workbook for the request window.
func (h *BulkTransferHandler) Export(c *gin.Context) {
	var req bulkTransferExportRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Thiếu hoặc sai dữ liệu: from_date, to_date (YYYY-MM-DD)")
		return
	}
	from, to, err := parseBulkTransferWindow(req.FromDate, req.ToDate)
	if err != nil {
		response.BadRequest(c, err.Error())
		return
	}

	data, err := h.bulk.Export(c.Request.Context(), billing.BulkTransferRequest{
		FromDate:    from,
		ToDate:      to,
		ProjectIDs:  req.ProjectIDs,
		EmployeeIDs: req.EmployeeIDs,
	})
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}

	// One part streams as the xlsx itself; a window split over the per-file
	// cap streams as one ZIP bundling the numbered part-workbooks so the
	// payer downloads everything in one click.
	payload := []byte(nil)
	contentType := bulkTransferContentType
	if len(data.Files) > 1 {
		payload, err = zipBulkTransferFiles(data.Files)
		if err != nil {
			response.InternalServerError(c, "không nén được các file chuyển lô")
			return
		}
		contentType = "application/zip"
	} else if len(data.Files) == 1 {
		payload = data.Files[0].Workbook
	}

	// The filename is ASCII (MBank_<day><Mon>.xlsx/.zip) so the plain
	// attachment form is always valid; escape defensively anyway.
	disposition := fmt.Sprintf("attachment; filename=%s", data.Filename)
	if encoded := url.PathEscape(data.Filename); encoded != data.Filename {
		disposition = fmt.Sprintf("attachment; filename*=UTF-8''%s", encoded)
	}
	c.Header("Content-Disposition", disposition)
	h.auditExport(c, "bulk_transfer_export", data.RowCount, data.Filename)
	c.Data(http.StatusOK, contentType, payload)
}

// zipBulkTransferFiles bundles the part-workbooks of a split export into one
// ZIP so the download stays a single file.
func zipBulkTransferFiles(files []billing.BulkTransferFile) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, f := range files {
		w, err := zw.Create(f.Filename)
		if err != nil {
			return nil, fmt.Errorf("zip member %s: %w", f.Filename, err)
		}
		if _, err := w.Write(f.Workbook); err != nil {
			return nil, fmt.Errorf("zip member %s: %w", f.Filename, err)
		}
	}
	if err := zw.Close(); err != nil {
		return nil, fmt.Errorf("close zip: %w", err)
	}
	return buf.Bytes(), nil
}

// ImportResult ingests one uploaded bank result file: every row whose
// "Nội dung chuyển khoản" carries a minted VFIC code marks its timesheets
// paid. The uploadguard reads the file BEFORE any other body access so the
// request cap holds (same ordering as the billing upload endpoint).
func (h *BulkTransferHandler) ImportResult(c *gin.Context) {
	data, _, ok := uploadguard.Receive(c, true)
	if !ok {
		return
	}
	result, err := h.bulk.ImportResult(c.Request.Context(), data)
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}
	response.Success(c, result, "đã nhập kết quả chuyển lô")
}

// parseBulkTransferWindow validates the YYYY-MM-DD inclusive payment window.
func parseBulkTransferWindow(fromDate, toDate string) (time.Time, time.Time, error) {
	loc := clock.DefaultLocation
	from, err := time.ParseInLocation("2006-01-02", fromDate, loc)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("from_date phải có dạng YYYY-MM-DD")
	}
	to, err := time.ParseInLocation("2006-01-02", toDate, loc)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("to_date phải có dạng YYYY-MM-DD")
	}
	return from, to, nil
}

// GetRecipients returns the persisted Chuyển lô mailing list.
func (h *BulkTransferHandler) GetRecipients(c *gin.Context) {
	recipients, err := h.bulk.GetRecipients(c.Request.Context())
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "success", "data": recipients})
}

// bulkTransferRecipientsRequest is the PUT /payrolls/bulk-transfer-recipients body.
type bulkTransferRecipientsRequest struct {
	Recipients []string `json:"recipients"`
	CC         []string `json:"cc"`
}

// SaveRecipients validates and persists the Chuyển lô mailing list. Empty
// lists are allowed (sending enforces ≥1 To recipient on its own).
func (h *BulkTransferHandler) SaveRecipients(c *gin.Context) {
	var req bulkTransferRecipientsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "danh sách người nhận không hợp lệ")
		return
	}
	if err := h.bulk.SaveRecipients(c.Request.Context(), &billing.BulkTransferRecipients{
		Recipients: req.Recipients,
		CC:         req.CC,
	}, c.GetUint(constants.CtxUserID)); err != nil {
		response.BadRequest(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "success", "data": billing.BulkTransferRecipients{
		Recipients: req.Recipients,
		CC:         req.CC,
	}})
}

// bulkTransferEmailRequest is the POST /payrolls/bulk-transfer-email body:
// the same window/filters as the export plus the To/CC lists for this send.
type bulkTransferEmailRequest struct {
	FromDate    string   `json:"from_date" binding:"required"`
	ToDate      string   `json:"to_date" binding:"required"`
	ProjectIDs  []uint   `json:"project_ids"`
	EmployeeIDs []uint   `json:"employee_ids"`
	Recipients  []string `json:"recipients"`
	CC          []string `json:"cc"`
}

// SendEmail builds the MBank workbook for the window and mails it. The dev
// sandbox provider captures the message in-process; production uses the
// configured provider.
func (h *BulkTransferHandler) SendEmail(c *gin.Context) {
	var req bulkTransferEmailRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "yêu cầu gửi chuyển lô không hợp lệ")
		return
	}
	from, to, err := parseBulkTransferWindow(req.FromDate, req.ToDate)
	if err != nil {
		response.BadRequest(c, err.Error())
		return
	}
	if _, err := h.bulk.SendEmail(c.Request.Context(), billing.BulkTransferRequest{
		FromDate:    from,
		ToDate:      to,
		ProjectIDs:  req.ProjectIDs,
		EmployeeIDs: req.EmployeeIDs,
	}, req.Recipients, req.CC); err != nil {
		response.HandleDomainError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "success", "data": gin.H{
		"message": "Email chuyển lô đã được gửi",
	}})
}

// auditExport emits the file-export audit event non-blocking. The request
// context dies with the handler, so the goroutine carries a background one.
func (h *BulkTransferHandler) auditExport(c *gin.Context, dataType string, recordCount int, filename string) {
	if h.audit == nil {
		return
	}
	auditSvc := h.audit
	go func() {
		_ = auditSvc.LogFileExport(context.Background(), dataType, recordCount, filename)
	}()
}
