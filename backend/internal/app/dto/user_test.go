package dto

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

// PAYSUB-49: the employee-detail manager picker calls GET /users?role=quanly.
// The binding used to carry a stale role enum (admin/partner/employee), so
// every real role value was rejected with 400 and the picker stayed empty.
func TestListUsersRequestRoleBinding(t *testing.T) {
	gin.SetMode(gin.TestMode)

	validRoles := []string{"admin", "quanly", "ketoan", "giamdoc", "nhanvien"}
	for _, role := range validRoles {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("GET", "/api/v1/users?role="+role+"&page=1&pageSize=20", nil)

		var req ListUsersRequest
		if err := c.ShouldBindQuery(&req); err != nil {
			t.Errorf("role=%q must bind: %v", role, err)
		}
		if req.Role != role {
			t.Errorf("role=%q bound as %q", role, req.Role)
		}
	}

	// Omitted role stays empty (no filter).
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/api/v1/users", nil)
	var req ListUsersRequest
	if err := c.ShouldBindQuery(&req); err != nil {
		t.Errorf("omitted role must bind: %v", err)
	}
	if req.Role != "" {
		t.Errorf("omitted role bound as %q, want empty", req.Role)
	}

	// Unknown role must still be rejected (400 path in the handler).
	c, _ = gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/api/v1/users?role=bogus", nil)
	if err := c.ShouldBindQuery(&req); err == nil {
		t.Error("unknown role must fail binding")
	}
}
