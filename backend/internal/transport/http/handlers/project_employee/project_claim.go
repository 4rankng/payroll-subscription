package project_employee

import (
	"api-server/internal/constants"
	"api-server/internal/transport/http/helpers"
	"api-server/internal/transport/http/response"

	"github.com/gin-gonic/gin"
)

// ClaimProject gives the requesting quanly management of every actively
// assigned employee of the project (PAYSUB-90): the project's whole team
// enters "Nhân viên của tôi" with no approval step. Idempotent.
func (h *Handler) ClaimProject(c *gin.Context) {
	projectID, ok := helpers.ParseIDParam(c, "id", constants.MsgInvalidProjectIDVN)
	if !ok {
		return
	}

	userID := c.GetUint(constants.CtxUserID)
	userRole := c.GetString(constants.CtxUserRole)

	claimed, alreadyManaged, err := h.employeePermissionService.ClaimProjectEmployees(c.Request.Context(), projectID, userID, userRole)
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}

	response.Success(c, gin.H{
		"claimed":         claimed,
		"already_managed": alreadyManaged,
	}, constants.MsgAccessGrantedSuccessfullyVN)
}

// ReleaseProject removes the requesting quanly's claims on every employee of
// the project (PAYSUB-90): the project's team leaves "Nhân viên của tôi".
// Claims on other projects are untouched.
func (h *Handler) ReleaseProject(c *gin.Context) {
	projectID, ok := helpers.ParseIDParam(c, "id", constants.MsgInvalidProjectIDVN)
	if !ok {
		return
	}

	userID := c.GetUint(constants.CtxUserID)
	userRole := c.GetString(constants.CtxUserRole)

	released, err := h.employeePermissionService.ReleaseProjectEmployees(c.Request.Context(), projectID, userID, userRole)
	if err != nil {
		response.HandleDomainError(c, err)
		return
	}

	response.Success(c, gin.H{"released": released}, constants.MsgAccessRevokedSuccessfullyVN)
}
