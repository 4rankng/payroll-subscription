package domain

import (
	"context"
	"time"
)

// EmployeeViewHidden marks one employee as removed from one user's
// "Nhân viên của tôi" view (PAYSUB-134). It is a per-user view exclusion —
// it never touches the employee record, project assignments, or another
// user's view, and it grants nothing: re-adding the row (claim project or
// request-access) clears the exclusion.
type EmployeeViewHidden struct {
	ID         uint      `json:"id" gorm:"primarykey;type:bigint unsigned"`
	EmployeeID uint      `json:"employee_id" gorm:"not null;type:bigint unsigned"`
	UserID     uint      `json:"user_id" gorm:"not null;type:bigint unsigned"`
	CreatedAt  time.Time `json:"created_at"`

	// Relationships
	Employee Employee `json:"employee" gorm:"foreignKey:EmployeeID;references:ID"`
	User     User     `json:"user" gorm:"foreignKey:UserID;references:ID"`
}

func (EmployeeViewHidden) TableName() string {
	return "employee_view_hidden"
}

type EmployeeViewHiddenRepository interface {
	// Hide excludes an employee from one user's view. Idempotent.
	Hide(ctx context.Context, employeeID, userID uint) error
	// HideMany excludes a whole project team from one user's view. Idempotent.
	HideMany(ctx context.Context, employeeIDs []uint, userID uint) error
	// Unhide re-admits an employee to one user's view. Idempotent.
	Unhide(ctx context.Context, employeeID, userID uint) error
	// UnhideMany re-admits a whole project team to one user's view. Idempotent.
	UnhideMany(ctx context.Context, employeeIDs []uint, userID uint) error
	// ListHiddenIDs returns the employee IDs excluded from one user's view.
	ListHiddenIDs(ctx context.Context, userID uint) ([]uint, error)
}
