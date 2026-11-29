package persistence

import (
	"context"
	"fmt"

	"api-server/internal/domain"
	"api-server/internal/infra/persistence/query_builders"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (r *EmployeeRepository) Create(ctx context.Context, employee *domain.Employee) error {
	return r.SafeCreate(ctx, employee)
}

func (r *EmployeeRepository) GetByID(ctx context.Context, id uint) (*domain.Employee, error) {
	var employee domain.Employee
	err := r.queryBuilder.BuildGetByIDQuery(id).First(&employee).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, domain.NewNotFoundError("employee not found")
		}
		return nil, err
	}

	return &employee, nil
}

func (r *EmployeeRepository) GetByIDs(ctx context.Context, ids []int64) ([]*domain.Employee, error) {
	if len(ids) == 0 {
		return []*domain.Employee{}, nil
	}

	var employees []*domain.Employee
	const batchSize = 1000 // Safe batch size to stay under MySQL's 32KB query limit
	queryBuilder := query_builders.NewEmployeeQueryBuilder(r.dbForContext(ctx))

	// Fetch employees in batches to avoid exceeding MySQL max query length
	for i := 0; i < len(ids); i += batchSize {
		end := i + batchSize
		if end > len(ids) {
			end = len(ids)
		}
		batch := ids[i:end]

		var batchEmployees []*domain.Employee
		query := queryBuilder.BuildGetByIDsQuery(ctx, batch)

		err := query.Find(&batchEmployees).Error

		if err != nil {
			return nil, err
		}

		employees = append(employees, batchEmployees...)
	}

	return employees, nil
}

func (r *EmployeeRepository) GetByIDForUpdate(ctx context.Context, id uint) (*domain.Employee, error) {
	var employee domain.Employee
	err := r.dbForContext(ctx).
		Model(&domain.Employee{}).
		Clauses(clause.Locking{Strength: "UPDATE"}).
		Where("id = ?", id).
		First(&employee).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, domain.NewNotFoundError("employee not found")
		}
		return nil, err
	}

	return &employee, nil
}

func (r *EmployeeRepository) GetByUserID(ctx context.Context, userID uint) (*domain.Employee, error) {
	var employee domain.Employee
	err := r.queryBuilder.BuildGetByFieldQuery("user_id", userID).First(&employee).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, domain.NewNotFoundError("employee not found")
		}
		return nil, err
	}

	return &employee, nil
}

func (r *EmployeeRepository) GetByCCCD(ctx context.Context, cccd string) (*domain.Employee, error) {
	var employee domain.Employee
	err := r.queryBuilder.BuildGetByFieldWithoutUserQuery("cccd", cccd).First(&employee).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, domain.NewNotFoundError("employee not found")
		}
		return nil, err
	}

	return &employee, nil
}

// GetByBankAccountNumber resolves the employee owning a transferred bank
// account — the matching key of the bank result formats. Account numbers are
// unique per owner in practice; the lookup returns NotFound when none or the
// column is blank.
func (r *EmployeeRepository) GetByBankAccountNumber(ctx context.Context, accountNumber string) (*domain.Employee, error) {
	var employee domain.Employee
	err := r.queryBuilder.BuildGetByFieldWithoutUserQuery("bank_account_number", accountNumber).First(&employee).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, domain.NewNotFoundError("employee not found")
		}
		return nil, err
	}

	return &employee, nil
}

// maxMobileMatchesPerLookup bounds the rows read by a mobile lookup. The bound
// only needs to exceed 1 for GetByMobile to detect an ambiguous number.
const maxMobileMatchesPerLookup = 10

// ListByMobile returns every active employee sharing the given mobile number,
// ordered by id. The schema allows duplicate numbers, so callers that need one
// specific employee must handle the multi-match case explicitly.
func (r *EmployeeRepository) ListByMobile(ctx context.Context, mobile string) ([]*domain.Employee, error) {
	var employees []*domain.Employee
	err := r.queryBuilder.BuildGetByFieldWithoutUserQuery("mobile", mobile).
		Order("id").
		Limit(maxMobileMatchesPerLookup).
		Find(&employees).Error
	if err != nil {
		return nil, err
	}
	return employees, nil
}

// ListByCCCDs returns active employees whose CCCD is in cccds, ordered by id.
// CCCD is unique among active rows (unique_cccd_deleted_at), so each CCCD
// matches at most one employee; the batch form serves bulk imports.
func (r *EmployeeRepository) ListByCCCDs(ctx context.Context, cccds []string) ([]*domain.Employee, error) {
	if len(cccds) == 0 {
		return nil, nil
	}
	var employees []*domain.Employee
	err := r.DB.WithContext(ctx).Where("cccd IN ?", cccds).Order("id").Find(&employees).Error
	if err != nil {
		return nil, err
	}
	return employees, nil
}

// ListByMobiles returns every active employee carrying any of the given mobile
// numbers, ordered by id. The schema permits duplicate numbers, so callers get
// a list per number and must handle multi-owner data explicitly.
func (r *EmployeeRepository) ListByMobiles(ctx context.Context, mobiles []string) ([]*domain.Employee, error) {
	if len(mobiles) == 0 {
		return nil, nil
	}
	var employees []*domain.Employee
	err := r.DB.WithContext(ctx).Where("mobile IN ?", mobiles).Order("id").Find(&employees).Error
	if err != nil {
		return nil, err
	}
	return employees, nil
}

// GetByMobile resolves exactly one employee by mobile number. When several
// employees share the number it returns a conflict instead of the first row:
// the mobile number is a credential for password reset (Zalo OTP) and login, so
// picking an arbitrary match could hand access to the wrong person.
func (r *EmployeeRepository) GetByMobile(ctx context.Context, mobile string) (*domain.Employee, error) {
	matches, err := r.ListByMobile(ctx, mobile)
	if err != nil {
		return nil, err
	}

	switch len(matches) {
	case 0:
		return nil, domain.NewNotFoundError("employee not found")
	case 1:
		return matches[0], nil
	default:
		return nil, domain.NewConflictError(fmt.Sprintf("mobile %s is shared by %d employees", mobile, len(matches)))
	}
}

// ExistsByCCCD checks if any non-deleted employee exists with the given CCCD.
// It avoids loading full entities and related associations for performance.
func (r *EmployeeRepository) ExistsByCCCD(ctx context.Context, cccd string) (bool, error) {
	var count int64
	err := r.queryBuilder.BuildExistsQuery("cccd", cccd).Count(&count).Error
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

func (r *EmployeeRepository) GetByEmail(ctx context.Context, email string) (*domain.Employee, error) {
	var employee domain.Employee
	err := r.queryBuilder.BuildGetByFieldQuery("email", email).First(&employee).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, domain.NewNotFoundError("employee not found")
		}
		return nil, err
	}

	return &employee, nil
}

// ExistsByEmail checks if any non-deleted employee exists with the given email.
// It avoids loading full entities and related associations for performance.
func (r *EmployeeRepository) ExistsByEmail(ctx context.Context, email string) (bool, error) {
	var count int64
	err := r.queryBuilder.BuildExistsQuery("email", email).Count(&count).Error
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

// Update persists the full employee row.
func (r *EmployeeRepository) Update(ctx context.Context, employee *domain.Employee) error {
	return r.SafeUpdate(ctx, employee)
}

func (r *EmployeeRepository) Delete(ctx context.Context, id uint) error {
	// Use the tx from ctx (mirroring HardDelete): SafeDelete runs on the root
	// DB, which self-deadlocks on the FOR UPDATE lock the surrounding
	// DeleteEmployee transaction holds on this row.
	return r.dbForContext(ctx).Delete(&domain.Employee{}, id).Error
}

func (r *EmployeeRepository) HardDelete(ctx context.Context, id uint) error {
	return r.dbForContext(ctx).
		Unscoped().
		Delete(&domain.Employee{}, id).Error
}

func (r *EmployeeRepository) BulkCreate(ctx context.Context, employees []*domain.Employee) error {
	if len(employees) == 0 {
		return nil
	}

	return r.DB.WithContext(ctx).CreateInBatches(employees, 100).Error
}

// UpdateColumns performs a targeted update of specific columns for an employee.
func (r *EmployeeRepository) UpdateColumns(ctx context.Context, id uint, columns map[string]any) error {
	return r.dbForContext(ctx).
		Model(&domain.Employee{}).
		Where("id = ?", id).
		Updates(columns).Error
}
