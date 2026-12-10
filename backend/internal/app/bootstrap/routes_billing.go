package bootstrap

import (
	"github.com/gin-gonic/gin"
)

// setupBillingRoutes mounts the subscription billing surface (FR-2/FR-3).
// All routes require authentication; writes additionally require the casbin
// policy (admin wildcard, quanly/ketoan upload transfer results; giamdoc is
// GET-only — PAYSUB-145 ruling 01/12; see configs/casbin_policy.csv).
func setupBillingRoutes(v1 *gin.RouterGroup, container *Container) {
	if container == nil || container.Handlers == nil || container.Handlers.Billing == nil {
		return
	}
	billing := v1.Group("/billing")
	billing.Use(container.Middleware.Auth.Authenticate())
	// Authorize() belongs on the group, not on selected routes: it was attached
	// only to POST /uploads, which left every billing GET reachable by ANY
	// authenticated user (including nhanvien) because casbin was never
	// consulted. The policy already restricts these reads to giamdoc/ketoan/admin.
	billing.Use(container.Middleware.Authorization.Authorize())
	{
		billing.POST("/uploads", container.Handlers.Billing.Upload)
		billing.GET("/uploads", container.Handlers.Billing.ListUploads)
		billing.GET("/ky-paid-records", container.Handlers.Billing.KyPaidRecords)
		billing.GET("/dashboard/paid-series", container.Handlers.Billing.PaidSeries)
		billing.GET("/dashboard/ky-summary", container.Handlers.Billing.KySummary)
		billing.GET("/dashboard/recon-status", container.Handlers.Billing.ReconStatus)
	}
	reports := v1.Group("/billing/reports")
	reports.Use(container.Middleware.Auth.Authenticate())
	reports.Use(container.Middleware.Authorization.Authorize())
	{
		reports.POST("/generate", container.Handlers.Billing.GenerateReport)
		reports.GET("", container.Handlers.Billing.GetReport)
	}

	// Sao kê (PRD §5.8): statement export, recipients and email —
	// ketoan + giamdoc per the casbin policy; every route is casbin-gated.
	saoKe := v1.Group("/billing/saoke")
	saoKe.Use(container.Middleware.Auth.Authenticate())
	{
		saoKe.GET("/export", container.Middleware.Authorization.Authorize(), container.Handlers.SaoKe.Export)
		saoKe.GET("/summary", container.Middleware.Authorization.Authorize(), container.Handlers.SaoKe.Summary)
		saoKe.GET("/recipients", container.Middleware.Authorization.Authorize(), container.Handlers.SaoKe.GetRecipients)
		saoKe.PUT("/recipients", container.Middleware.Authorization.Authorize(), container.Handlers.SaoKe.SaveRecipients)
		saoKe.POST("/email", container.Middleware.Authorization.Authorize(), container.Handlers.SaoKe.SendEmail)
	}
}

// setupPaymentHistoryRoutes mounts the read-only payment history (Lịch sử trả
// lương): the bank-entry ledger of a work month and its per-project Excel
// export. Every route is casbin-gated — quanly / ketoan / giamdoc (admin
// wildcard covers admin; see configs/casbin_policy.csv).
func setupPaymentHistoryRoutes(v1 *gin.RouterGroup, container *Container) {
	if container == nil || container.Handlers == nil || container.Handlers.PaymentHistory == nil {
		return
	}
	payrolls := v1.Group("/payrolls")
	payrolls.Use(container.Middleware.Auth.Authenticate())
	{
		payrolls.GET("/bank-transfer-histories", container.Middleware.Authorization.Authorize(), container.Handlers.PaymentHistory.List)
		payrolls.GET("/bank-transfer-histories/export", container.Middleware.Authorization.Authorize(), container.Handlers.PaymentHistory.Export)
		payrolls.POST("/bulk-transfer-export", container.Middleware.Authorization.Authorize(), container.Handlers.BulkTransfer.Export)
		// Bank result import: the VFIC codes in "Nội dung chuyển khoản" trace
		// each result row back to its paid timesheets.
		payrolls.POST("/bulk-transfer-result", container.Middleware.Authorization.Authorize(), container.Handlers.BulkTransfer.ImportResult)
		payrolls.GET("/bulk-transfer-recipients", container.Middleware.Authorization.Authorize(), container.Handlers.BulkTransfer.GetRecipients)
		payrolls.PUT("/bulk-transfer-recipients", container.Middleware.Authorization.Authorize(), container.Handlers.BulkTransfer.SaveRecipients)
		payrolls.POST("/bulk-transfer-email", container.Middleware.Authorization.Authorize(), container.Handlers.BulkTransfer.SendEmail)
	}
}
