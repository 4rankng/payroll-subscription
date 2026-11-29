package handlers

import (
	"context"
	"os"
	"strconv"
	"strings"
	"time"

	dbExportSvc "api-server/internal/app/services/db_export"
	"api-server/internal/app/services/infrastructure"
	"api-server/internal/constants"
	"api-server/internal/domain"
	"api-server/internal/transport/http/response"

	"github.com/gin-gonic/gin"
)

// ExportsHandler serves the frontend's /exports wire contract
// (frontend/src/config/api.config.ts → exports: base /exports,
// byType /exports/{type}, byId /exports/{id}, download /exports/{id}/download)
// on top of the existing full-database export jobs. Only the "database" export
// type is supported: it runs the same job as POST /api/v1/db-export.
type ExportsHandler struct {
	service      *dbExportSvc.DBExportService
	auditService *infrastructure.AuditService
	users        domain.UserRepository
}

// NewExportsHandler constructs the contract handler. The service instance is
// shared with the legacy /db-export handler so both surfaces see one job list.
func NewExportsHandler(service *dbExportSvc.DBExportService, auditService *infrastructure.AuditService, users domain.UserRepository) *ExportsHandler {
	return &ExportsHandler{service: service, auditService: auditService, users: users}
}

const exportTypeDatabase = "database"

// exportJobIDPrefix is the CreateJob identifier shape ("dbexport-<nanos>"),
// which lets GET /exports/{key} tell a job id from an export type.
const exportJobIDPrefix = "dbexport-"

// exportJobWire is the ExportJob shape documented in
// frontend/src/types/api/import-export.types.ts, served under the platform's
// standard {status, message, data} envelope.
type exportJobWire struct {
	ExportID      string     `json:"exportId"`
	ExportType    string     `json:"exportType"`
	Status        string     `json:"status"`
	Progress      int        `json:"progress"`
	DownloadURL   string     `json:"downloadUrl,omitempty"`
	Filename      string     `json:"filename,omitempty"`
	TotalTables   int        `json:"totalTables,omitempty"`
	Error         string     `json:"error,omitempty"`
	CreatedBy     uint       `json:"createdBy"`
	CreatedByName string     `json:"createdByName"`
	CreatedAt     time.Time  `json:"createdAt"`
	CompletedAt   *time.Time `json:"completedAt,omitempty"`
}

// wireStatus maps the job's internal states onto the contract's BatchStatus
// vocabulary ('processing' | 'completed' | 'failed'): "pending" is folded into
// "processing" because the contract has no pending state.
func wireStatus(status string) string {
	switch status {
	case "completed", "failed":
		return status
	default:
		return "processing"
	}
}

func (h *ExportsHandler) toWire(job *dbExportSvc.ExportJobStatus) exportJobWire {
	wire := exportJobWire{
		ExportID:    job.JobID,
		ExportType:  exportTypeDatabase,
		Status:      wireStatus(job.Status),
		Progress:    job.Progress,
		Filename:    job.Filename,
		TotalTables: job.TotalTables,
		Error:       job.Error,
		CreatedBy:   job.CreatedBy,
		CreatedAt:   job.CreatedAt,
		CompletedAt: job.CompletedAt,
	}
	if job.Status == "completed" {
		wire.DownloadURL = "/api/v1/exports/" + job.JobID + "/download"
	}
	return wire
}

// createdByName resolves the creator's display name; empty when unknown.
func (h *ExportsHandler) createdByName(ctx context.Context, userID uint) string {
	if h.users == nil || userID == 0 {
		return ""
	}
	user, err := h.users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return ""
	}
	return user.Fullname
}

// resolveType validates the export type. Only "database" is supported.
func resolveType(raw string) (string, bool) {
	t := strings.ToLower(strings.TrimSpace(raw))
	return t, t == exportTypeDatabase
}

// CreateExport handles POST /exports (body {"type": "database"}) and
// POST /exports/:type — the two shapes the QA probes and the frontend client
// use. The job runs asynchronously; the response reports it as processing.
func (h *ExportsHandler) CreateExport(c *gin.Context) {
	raw := c.Param("typeOrID")
	if raw == "" {
		var body struct {
			Type string `json:"type"`
		}
		if err := c.ShouldBindJSON(&body); err == nil {
			raw = body.Type
		}
	}
	if _, ok := resolveType(raw); !ok {
		response.BadRequest(c, "Loại xuất chưa được hỗ trợ: chỉ hỗ trợ 'database'")
		return
	}

	userIDVal, exists := c.Get(constants.CtxUserID)
	if !exists {
		response.Unauthorized(c, constants.MsgUserNotAuthenticatedVN)
		return
	}
	userID, ok := userIDVal.(uint)
	if !ok {
		response.Unauthorized(c, constants.MsgUserNotAuthenticatedVN)
		return
	}

	jobID, err := h.service.CreateJob(c.Request.Context(), userID)
	if err != nil {
		response.InternalServerError(c, "Không thể tạo job xuất cơ sở dữ liệu")
		return
	}
	h.service.StartExport(c.Request.Context(), jobID)

	job, err := h.service.GetJob(c.Request.Context(), jobID)
	if err != nil {
		response.InternalServerError(c, "Không thể tải trạng thái job xuất")
		return
	}
	wire := h.toWire(job)
	wire.CreatedByName = h.createdByName(c.Request.Context(), userID)
	response.SuccessCreated(c, wire, "Đã khởi tạo job xuất cơ sở dữ liệu")
}

// ListExports handles GET /exports (optional ?export_type=database filter).
func (h *ExportsHandler) ListExports(c *gin.Context) {
	h.listInto(c, c.Query("export_type"))
}

// GetExport handles GET /exports/:typeOrID — a job id returns that job's
// status; an export type returns the jobs of that type.
func (h *ExportsHandler) GetExport(c *gin.Context) {
	key := c.Param("typeOrID")
	if strings.HasPrefix(key, exportJobIDPrefix) {
		job, err := h.service.GetJob(c.Request.Context(), key)
		if err != nil {
			response.NotFound(c, "Không tìm thấy job xuất")
			return
		}
		wire := h.toWire(job)
		wire.CreatedByName = h.createdByName(c.Request.Context(), job.CreatedBy)
		response.Success(c, wire, "Lấy trạng thái job xuất thành công")
		return
	}
	h.listInto(c, key)
}

// listInto writes the job list, filtered by export type when requested.
func (h *ExportsHandler) listInto(c *gin.Context, exportType string) {
	if exportType != "" {
		if _, ok := resolveType(exportType); !ok {
			response.BadRequest(c, "Loại xuất chưa được hỗ trợ: chỉ hỗ trợ 'database'")
			return
		}
	}

	jobs, err := h.service.ListPendingJobs(c.Request.Context())
	if err != nil {
		response.InternalServerError(c, "Không thể lấy danh sách job xuất")
		return
	}

	// Newest first — ListPendingJobs returns creation order.
	wires := make([]exportJobWire, 0, len(jobs))
	for i := len(jobs) - 1; i >= 0; i-- {
		wire := h.toWire(jobs[i])
		wire.CreatedByName = h.createdByName(c.Request.Context(), jobs[i].CreatedBy)
		wires = append(wires, wire)
	}

	page := 1
	if p, err := strconv.Atoi(c.Query("page")); err == nil && p > 0 {
		page = p
	}
	pageSize := 20
	if ps, err := strconv.Atoi(c.Query("pageSize")); err == nil && ps > 0 && ps <= 100 {
		pageSize = ps
	}
	total := len(wires)
	totalPages := (total + pageSize - 1) / pageSize
	start := (page - 1) * pageSize
	if start > total {
		start = total
	}
	end := start + pageSize
	if end > total {
		end = total
	}

	response.SuccessWithPagination(
		c,
		gin.H{"exports": wires[start:end]},
		"Lấy danh sách job xuất thành công",
		response.Pagination{Page: page, PageSize: pageSize, TotalPages: totalPages, TotalRecords: total},
	)
}

// DownloadExport handles GET /exports/:typeOrID/download — the completed
// export file.
func (h *ExportsHandler) DownloadExport(c *gin.Context) {
	jobID := c.Param("typeOrID")
	job, err := h.service.GetJob(c.Request.Context(), jobID)
	if err != nil {
		response.NotFound(c, "Không tìm thấy job xuất")
		return
	}
	if job.Status != "completed" {
		response.BadRequest(c, "Job xuất chưa hoàn thành")
		return
	}

	filePath, err := h.service.GetFilePath(c.Request.Context(), jobID)
	if err != nil {
		response.NotFound(c, "Không tìm thấy tệp xuất")
		return
	}
	if _, err := os.Stat(filePath); os.IsNotExist(err) {
		response.NotFound(c, "Tệp xuất đã bị xóa")
		return
	}

	// Emit audit event for database export download (non-blocking)
	if h.auditService != nil {
		go func() {
			_ = h.auditService.LogFileExport(c.Request.Context(), "full_database", job.DoneCount, job.Filename)
		}()
	}

	c.Header("Content-Disposition", "attachment; filename=\""+job.Filename+"\"")
	c.Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	c.File(filePath)
}
