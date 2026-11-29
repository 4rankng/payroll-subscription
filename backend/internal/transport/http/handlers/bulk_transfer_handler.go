package handlers

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"api-server/internal/app/services/billing"
	"api-server/internal/app/services/infrastructure"
	"api-server/internal/pkg/clock"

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
// payment window (YYYY-MM-DD), the chu kỳ label for the filename and the
// optional Bộ lọc nâng cao selections.
type bulkTransferExportRequest struct {
	FromDate    string `json:"from_date" binding:"required"`
	ToDate      string `json:"to_date" binding:"required"`
	Cycle       string `json:"cycle"`
	ProjectIDs  []uint `json:"project_ids"`
	EmployeeIDs []uint `json:"employee_ids"`
}

// Export streams the MBank workbook for the request window.
func (h *BulkTransferHandler) Export(c *gin.Context) {
	var req bulkTransferExportRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Thiếu hoặc sai dữ liệu: from_date, to_date (YYYY-MM-DD)"})
		return
	}
	loc := clock.DefaultLocation
	from, err := time.ParseInLocation("2006-01-02", req.FromDate, loc)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "from_date phải có dạng YYYY-MM-DD"})
		return
	}
	to, err := time.ParseInLocation("2006-01-02", req.ToDate, loc)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "to_date phải có dạng YYYY-MM-DD"})
		return
	}

	data, err := h.bulk.Export(c.Request.Context(), billing.BulkTransferRequest{
		FromDate:    from,
		ToDate:      to,
		CycleLabel:  req.Cycle,
		ProjectIDs:  req.ProjectIDs,
		EmployeeIDs: req.EmployeeIDs,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	// The filename is ASCII (MBank_<cycle>_<uuid>.xlsx) so the plain
	// attachment form is always valid; escape defensively anyway.
	disposition := fmt.Sprintf("attachment; filename=%s", data.Filename)
	if encoded := url.PathEscape(data.Filename); encoded != data.Filename {
		disposition = fmt.Sprintf("attachment; filename*=UTF-8''%s", encoded)
	}
	c.Header("Content-Disposition", disposition)
	h.auditExport(c, "bulk_transfer_export", data.RowCount, data.Filename)
	c.Data(http.StatusOK, bulkTransferContentType, data.Workbook)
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
