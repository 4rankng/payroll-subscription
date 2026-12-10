package domain

import (
	"context"
	"regexp"
	"time"

	"api-server/internal/pkg/phone"
	"api-server/internal/pkg/utils"
)

// FieldChange records the before/after values of a single auditable field.
type FieldChange struct {
	Before any `json:"before"`
	After  any `json:"after"`
}

// CompareEmployees compares all auditable fields of two employees and returns
// a map of changed field names to their before/after values.
func CompareEmployees(original, updated *Employee) map[string]FieldChange {
	if original == nil || updated == nil {
		return nil
	}

	changes := make(map[string]FieldChange)

	if original.Fullname != updated.Fullname {
		changes["fullname"] = FieldChange{Before: original.Fullname, After: updated.Fullname}
	}
	if !equalStringPtr(original.Email, updated.Email) {
		changes["email"] = FieldChange{Before: strPtrToStr(original.Email), After: strPtrToStr(updated.Email)}
	}
	if original.CCCD != updated.CCCD {
		changes["cccd"] = FieldChange{Before: original.CCCD, After: updated.CCCD}
	}
	if original.Mobile != updated.Mobile {
		changes["mobile"] = FieldChange{Before: original.Mobile, After: updated.Mobile}
	}

	return changes
}

func equalStringPtr(a, b *string) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}
	return *a == *b
}

func strPtrToStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// Employee represents an employee in the domain
type Employee struct {
	ID                uint       `json:"id" gorm:"primarykey;type:bigint unsigned"`
	Fullname          string     `json:"fullname" gorm:"type:varchar(255);not null"`
	Email             *string    `json:"email" gorm:"type:varchar(255)"`
	CCCD              string     `json:"cccd" gorm:"type:varchar(255);not null;comment:'Citizen ID - Can cuoc cong dan (12 digits)'"`
	Address           string     `json:"address" gorm:"type:text"`
	Mobile            string     `json:"mobile" gorm:"type:varchar(15)"`
	BankID            *uint      `json:"bank_id" gorm:"type:bigint unsigned"`
	BankAccountNumber string     `json:"bank_account_number" gorm:"type:varchar(30)"`
	BankAccountName   string     `json:"bank_account_name" gorm:"type:varchar(255)"`
	DateOfBirth       *time.Time `json:"date_of_birth" gorm:"type:date"`
	UserID            *uint      `json:"user_id" gorm:"type:bigint unsigned;index"`
	CreatedBy         uint       `json:"created_by" gorm:"not null;type:bigint unsigned"`
	CreatedAt         time.Time  `json:"created_at"`
	UpdatedAt         time.Time  `json:"updated_at"`

	// Relationships
	Bank    *Bank `json:"bank,omitempty" gorm:"foreignKey:BankID"`
	Creator User  `json:"creator" gorm:"foreignKey:CreatedBy;references:ID"`
	User    *User `json:"user,omitempty" gorm:"foreignKey:UserID;references:ID"`
}

// ValidateBankingInfo enforces the complete-or-none rule for the optional
// bank capture: providing any bank field requires all three, so a half-filled
// account can never satisfy the missing-bank warning downstream.
func (e *Employee) ValidateBankingInfo() error {
	if e.BankID != nil || e.BankAccountNumber != "" || e.BankAccountName != "" {
		if e.BankID == nil {
			return NewValidationError("bank selection is required when providing banking information")
		}
		if e.BankAccountNumber == "" {
			return NewValidationError("bank account number is required")
		}
		if e.BankAccountName == "" {
			return NewValidationError("bank account name is required")
		}
	}
	return nil
}

// GetAuditEntityType implements Auditable interface
func (e Employee) GetAuditEntityType() string {
	return "employee"
}

// GetAuditEntityID implements Auditable interface
func (e Employee) GetAuditEntityID() uint {
	return e.ID
}

// EmployeeRepository defines the interface for employee persistence operations
type EmployeeRepository interface {
	Create(ctx context.Context, employee *Employee) error
	GetByID(ctx context.Context, id uint) (*Employee, error)
	GetByIDs(ctx context.Context, ids []int64) ([]*Employee, error)
	// GetPositionsByProjectEmployee returns the position label of each given
	// (project, employee) assignment from project_employees. Missing
	// assignments are absent from the map; callers fall back to the schema
	// default ("phổ thông").
	GetPositionsByProjectEmployee(ctx context.Context, pairs []ProjectEmployeePair) (map[ProjectEmployeePair]string, error)
	GetByIDForUpdate(ctx context.Context, id uint) (*Employee, error)
	GetByUserID(ctx context.Context, userID uint) (*Employee, error)
	GetByCCCD(ctx context.Context, cccd string) (*Employee, error)
	// GetByBankAccountNumber resolves a beneficiary by their transferred
	// account number — the bank result formats (MBank statement, OnePay
	// eMB_BulkPayment) carry no CCCD, so this is their matching key.
	GetByBankAccountNumber(ctx context.Context, accountNumber string) (*Employee, error)
	// ListByCCCDs returns employees whose CCCD is in the list. CCCD is globally
	// unique (uq_employees_cccd), so each CCCD matches at most one row; the list
	// shape keeps batch imports honest about that invariant without per-CCCD
	// queries.
	ListByCCCDs(ctx context.Context, cccds []string) ([]*Employee, error)
	// GetByMobile resolves a single employee by mobile number. Duplicate numbers
	// are permitted by the schema, so it fails closed (conflict error) when more
	// than one employee shares the number instead of returning an arbitrary row.
	GetByMobile(ctx context.Context, mobile string) (*Employee, error)
	// ListByMobile returns every employee sharing the mobile number, ordered by
	// id. Used by callers that must react to duplicates instead of resolving one
	// employee.
	ListByMobile(ctx context.Context, mobile string) ([]*Employee, error)
	// ListByMobiles is the batch form of ListByMobile: every employee carrying
	// any of the given numbers. Used by the mobile-backfill import to reject
	// numbers already owned by another employee before writing.
	ListByMobiles(ctx context.Context, mobiles []string) ([]*Employee, error)
	GetByEmail(ctx context.Context, email string) (*Employee, error)
	ExistsByCCCD(ctx context.Context, cccd string) (bool, error)
	ExistsByEmail(ctx context.Context, email string) (bool, error)
	Update(ctx context.Context, employee *Employee) error
	// Delete permanently removes the employee row. Referenced employees (with
	// timesheets or paid-Kỳ rows) fail on the FK RESTRICT per PRD D18.
	Delete(ctx context.Context, id uint) error
	List(ctx context.Context, filters EmployeeFilters) ([]*Employee, error)
	ListWithProjects(ctx context.Context, filters EmployeeFilters) ([]*EmployeeWithProject, error)
	ListWithAllProjects(ctx context.Context, filters EmployeeFilters) ([]*EmployeeWithProjects, error)
	Count(ctx context.Context, filters EmployeeFilters) (int64, error)
	BulkCreate(ctx context.Context, employees []*Employee) error
	GetByProject(ctx context.Context, projectID uint) ([]*Employee, error)
	GetByProjectWithCreatorFilter(ctx context.Context, projectID uint, createdBy *uint) ([]*Employee, error)
	GetEmployeesSummary(ctx context.Context) (*EmployeesSummary, error)
	GetEmployeesSummaryForCreator(ctx context.Context, createdBy uint) (*EmployeesSummary, error)
	GetUnassignedEmployeesAtDate(ctx context.Context, atDate time.Time, filters EmployeeFilters) ([]*Employee, error)
	CountUnassignedEmployeesAtDate(ctx context.Context, atDate time.Time, filters EmployeeFilters) (int64, error)
	GetActiveCountAtDate(ctx context.Context, date time.Time) (int, error)
	GetActiveCountAtDateForCreator(ctx context.Context, date time.Time, createdBy uint) (int, error)
	GetRecentEmployees(ctx context.Context, startDate, endDate time.Time, limit int) ([]*Employee, error)
	GetRecentEmployeesPaginated(ctx context.Context, startDate, endDate time.Time, limit, offset int) ([]*Employee, error)
	CountRecentEmployees(ctx context.Context, startDate, endDate time.Time) (int64, error)
	SearchEmployees(ctx context.Context, search string, limit int) ([]*EmployeeWithProject, error)
	// ListAccessibleIDs returns IDs of all employees accessible to a user
	// (created by them, shared via employee_users, or assigned to their projects).
	// Used to annotate global-pool list rows with is_accessible.
	ListAccessibleIDs(ctx context.Context, userID uint) ([]uint, error)
	// GetEmployeesWithMissingMobile returns employees with no mobile number on
	// file — the data-quality nudge list. filters.AccessibleBy scopes the
	// result to the caller's set (owned, shared, or project-linked).
	GetEmployeesWithMissingMobile(ctx context.Context, filters EmployeeFilters) ([]*EmployeeWithProjects, error)
	CountEmployeesWithMissingMobile(ctx context.Context, filters EmployeeFilters) (int64, error)
	// UpdateColumns performs a targeted update of specific columns for an employee.
	// Used by import flows to update contact info or user_id without a full Save.
	UpdateColumns(ctx context.Context, id uint, columns map[string]any) error
	// GetDuplicateIdentities lists phone numbers and CCCDs carried by more than
	// one employee record. These are the accounts that cannot log in via mobile
	// (identity.Resolver fails closed) and are surfaced to admins as a data-
	// quality report. Read-only; it never merges or picks a winner.
	GetDuplicateIdentities(ctx context.Context) ([]*DuplicateIdentityGroup, error)
}

// EmployeeFilters represents filtering options for employee queries
type EmployeeFilters struct {
	CreatedBy               *uint
	ProjectID               *uint
	ProjectIDs              []uint
	IncludeUnassigned       bool       // With ProjectIDs: OR in employees with no active assignment
	AccessibleBy            *uint      // Filter employees accessible by user (owned or shared)
	SkipAccessibilityFilter bool       // Skip accessibility filter for separate query approach
	Search                  string     // Search in fullname, cccd, email
	Status                  string     // working or unassigned
	FromDate                *time.Time // Filter by created_at >= fromDate
	ToDate                  *time.Time // Filter by created_at <= toDate
	Limit                   int
	Offset                  int
	SortBy                  string
	SortOrder               string
}

// GetStatuses implements common.StatusFilter interface
func (ef *EmployeeFilters) GetStatuses() []string {
	if ef.Status == "" {
		return nil
	}
	return []string{ef.Status}
}

// GetStatusField implements common.StatusFilter interface
func (ef *EmployeeFilters) GetStatusField() string {
	return "status"
}

// GetFromDate implements common.DateRangeFilter interface
func (ef *EmployeeFilters) GetFromDate() *time.Time {
	return ef.FromDate
}

// GetToDate implements common.DateRangeFilter interface
func (ef *EmployeeFilters) GetToDate() *time.Time {
	return ef.ToDate
}

// GetDateField implements common.DateRangeFilter interface
func (ef *EmployeeFilters) GetDateField() string {
	return "created_at"
}

// GetCreatedBy implements common.CreatorFilter interface
func (ef *EmployeeFilters) GetCreatedBy() *uint {
	return ef.CreatedBy
}

// GetCreatorField implements common.CreatorFilter interface
func (ef *EmployeeFilters) GetCreatorField() string {
	return "created_by"
}

// GetSearch implements common.SearchFilter interface
func (ef *EmployeeFilters) GetSearch() string {
	return ef.Search
}

// GetSearchFields implements common.SearchFilter interface
func (ef *EmployeeFilters) GetSearchFields() []string {
	return []string{"fullname", "cccd", "email"}
}

// ValidateFullname validates the employee's fullname
func (e *Employee) ValidateFullname() error {
	if e.Fullname == "" {
		return NewValidationError("fullname is required")
	}
	return nil
}

// ValidateCCCD validates the employee's citizen ID
func (e *Employee) ValidateCCCD() error {
	if e.CCCD == "" {
		return NewValidationError("CCCD is required")
	}

	// Check if all characters are alphanumeric
	matched, _ := regexp.MatchString(`^[a-zA-Z0-9]+$`, e.CCCD)
	if !matched {
		return NewValidationError("CCCD must contain only alphanumeric characters")
	}

	return nil
}

// ValidateEmail validates the employee's email format
func (e *Employee) ValidateEmail() error {
	if e.Email != nil && *e.Email != "" {
		// Basic email validation
		emailRegex := regexp.MustCompile(`^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$`)
		if !emailRegex.MatchString(*e.Email) {
			return NewValidationError("invalid email format")
		}
	}
	return nil
}

// ValidateMobile validates the employee's mobile number
func (e *Employee) ValidateMobile() error {
	if e.Mobile != "" {
		// Check if mobile contains only digits
		matched, _ := regexp.MatchString(`^\d+$`, e.Mobile)
		if !matched {
			return NewValidationError("mobile number must contain only digits")
		}
		// A 12-digit CCCD is never a mobile number: it means the CCCD was typed
		// into the phone field (mis-mapped import column or manual slip). Reject
		// it instead of persisting an unusable contact number.
		if phone.IsCCCDCard(e.Mobile) {
			return NewValidationError("mobile number must not be a CCCD")
		}
	}
	return nil
}

// IsValid validates the entire employee entity
func (e *Employee) IsValid() error {
	if err := e.ValidateFullname(); err != nil {
		return err
	}
	if err := e.ValidateCCCD(); err != nil {
		return err
	}
	if err := e.ValidateEmail(); err != nil {
		return err
	}
	if err := e.ValidateMobile(); err != nil {
		return err
	}
	// Optional bank capture is complete-or-none. Create validates this
	// explicitly alongside the bank-reference lookup; every other write
	// (update) reaches persistence through here, so a partial bank edit can
	// never land.
	if err := e.ValidateBankingInfo(); err != nil {
		return err
	}
	return nil
}

// FormattedFullname returns the stored full name for display in exports and
// reports. It only normalizes whitespace — case, digits and diacritics stay
// verbatim so documents show exactly the name the screen shows ("QA R Digit
// 7 Test" must never come out as "Qa R Digit Test").
func (e *Employee) FormattedFullname() string {
	return utils.NormalizePersonName(e.Fullname)
}

// EmployeesSummary represents aggregated employee metrics for the summary endpoint
type EmployeesSummary struct {
	TotalEmployees          int64 `json:"total_employees"`
	TotalWorkingEmployees   int64 `json:"total_working_employees"`
	EmployeesHiredThisMonth int64 `json:"employees_hired_this_month"`
	SalaryMonthToDate       int64 `json:"salary_month_to_date"`
	PaidMonthToDate         int64 `json:"paid_month_to_date"`
}

// ProjectEmployeePair identifies one project assignment row: the (project,
// employee) slot on project_employees that carries the position label.
type ProjectEmployeePair struct {
	ProjectID  uint
	EmployeeID uint
}

// EmployeeWithProject represents an employee with their current active project information
type EmployeeWithProject struct {
	Employee
	ProjectID         *uint      `json:"project_id,omitempty"`
	ProjectName       *string    `json:"project_name,omitempty"`
	ProjectCode       *string    `json:"project_code,omitempty"`
	ProjectClientName *string    `json:"project_client_name,omitempty"`
	Position          *string    `json:"position,omitempty"`
	StartDate         *time.Time `json:"start_date,omitempty"`
}

// EmployeeWithProjects represents an employee with all their current active projects
type EmployeeWithProjects struct {
	Employee
	CurrentProjects []CurrentProject `json:"current_projects"`
}

// DuplicateIdentityGroup is a diagnostic row describing one phone number or
// CCCD that is carried by more than one employee record.
//
// Such a group is the operator-visible cause of "the admin reset the password
// but the employee still cannot log in": identity.Resolver fails closed on such
// a number (it refuses to pick one of the accounts), so no password reset can
// make that number log in until the records are disambiguated.
type DuplicateIdentityGroup struct {
	// Field is "mobile" or "cccd".
	Field string `json:"field"`
	// Value is the duplicated number.
	Value string `json:"value"`
	// EmployeeIDs are the colliding employee records.
	EmployeeIDs []uint `json:"employee_ids"`
	// UserIDs are the linked accounts, parallel to EmployeeIDs. Zero means the
	// employee has no linked account.
	UserIDs []uint `json:"user_ids"`
	// Count is len(EmployeeIDs).
	Count int `json:"count"`
}

// CurrentProject represents a project assignment for an employee
type CurrentProject struct {
	ProjectID         uint      `json:"project_id"`
	ProjectEmployeeID uint      `json:"project_employee_id"`
	Name              string    `json:"name"`
	Code              string    `json:"code"`
	ClientName        string    `json:"client_name"`
	Position          string    `json:"position"`
	StartDate         time.Time `json:"start_date"`
}
