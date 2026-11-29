package persistence

import (
	"context"

	"api-server/internal/domain"

	"gorm.io/gorm"
)

// EmployeeViewHiddenRepository implements the domain.EmployeeViewHiddenRepository interface
type EmployeeViewHiddenRepository struct {
	*BaseRepository
}

// NewEmployeeViewHiddenRepository creates a new employee view-hidden repository
func NewEmployeeViewHiddenRepository(db *Database) domain.EmployeeViewHiddenRepository {
	return &EmployeeViewHiddenRepository{
		BaseRepository: NewBaseRepository(db),
	}
}

// Hide excludes an employee from one user's view. Idempotent — a row that is
// already hidden stays a single exclusion.
func (r *EmployeeViewHiddenRepository) Hide(ctx context.Context, employeeID, userID uint) error {
	return r.HideMany(ctx, []uint{employeeID}, userID)
}

// HideMany excludes a whole project team from one user's view. Idempotent.
func (r *EmployeeViewHiddenRepository) HideMany(ctx context.Context, employeeIDs []uint, userID uint) error {
	if len(employeeIDs) == 0 {
		return nil
	}
	return r.dbHelper.ExecuteWithRetry(ctx, func(db *gorm.DB) error {
		for _, employeeID := range employeeIDs {
			var count int64
			if err := db.Model(&domain.EmployeeViewHidden{}).
				Where("employee_id = ? AND user_id = ?", employeeID, userID).
				Count(&count).Error; err != nil {
				return r.dbHelper.WrapDatabaseError(err)
			}
			if count > 0 {
				continue
			}
			if err := db.Create(&domain.EmployeeViewHidden{
				EmployeeID: employeeID,
				UserID:     userID,
			}).Error; err != nil {
				return r.dbHelper.WrapDatabaseError(err)
			}
		}
		return nil
	})
}

// Unhide re-admits an employee to one user's view. Idempotent.
func (r *EmployeeViewHiddenRepository) Unhide(ctx context.Context, employeeID, userID uint) error {
	return r.UnhideMany(ctx, []uint{employeeID}, userID)
}

// UnhideMany re-admits a whole project team to one user's view. Idempotent.
func (r *EmployeeViewHiddenRepository) UnhideMany(ctx context.Context, employeeIDs []uint, userID uint) error {
	if len(employeeIDs) == 0 {
		return nil
	}
	return r.dbHelper.ExecuteWithRetry(ctx, func(db *gorm.DB) error {
		if err := db.Where("user_id = ? AND employee_id IN ?", userID, employeeIDs).
			Delete(&domain.EmployeeViewHidden{}).Error; err != nil {
			return r.dbHelper.WrapDatabaseError(err)
		}
		return nil
	})
}

// ListHiddenIDs returns the employee IDs excluded from one user's view.
func (r *EmployeeViewHiddenRepository) ListHiddenIDs(ctx context.Context, userID uint) ([]uint, error) {
	var employeeIDs []uint
	err := r.DB.WithContext(ctx).
		Model(&domain.EmployeeViewHidden{}).
		Where("user_id = ?", userID).
		Pluck("employee_id", &employeeIDs).Error
	if err != nil {
		return nil, r.dbHelper.WrapDatabaseError(err)
	}
	return employeeIDs, nil
}
