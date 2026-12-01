package user

import (
	"context"
	"errors"
	"testing"
	"time"

	"api-server/internal/app/dto"
	"api-server/internal/domain"
	auditctx "api-server/internal/pkg/context"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeGuardRepo serves the lookup/write methods CreateUser and UpdateUser
// touch. It embeds the interface so anything else panics, which is itself the
// assertion.
type fakeGuardRepo struct {
	domain.UserRepository

	user    *domain.User
	created *domain.User
}

func (r *fakeGuardRepo) GetByEmail(_ context.Context, _ string) (*domain.User, error) {
	return nil, domain.NewNotFoundError("no user with email")
}

func (r *fakeGuardRepo) GetByUsername(_ context.Context, _ string) (*domain.User, error) {
	return nil, domain.NewNotFoundError("no user with username")
}

func (r *fakeGuardRepo) Create(_ context.Context, user *domain.User) error {
	r.created = user
	return nil
}

func (r *fakeGuardRepo) GetByID(_ context.Context, id uint) (*domain.User, error) {
	if r.user == nil || r.user.ID != id {
		return nil, domain.NewNotFoundError("user not found")
	}
	c := *r.user
	return &c, nil
}

func (r *fakeGuardRepo) Get(ctx context.Context, id uint) (*domain.User, error) {
	return r.GetByID(ctx, id)
}

func (r *fakeGuardRepo) Update(_ context.Context, user *domain.User) error {
	r.user = user
	return nil
}

func (r *fakeGuardRepo) UpdateUserAndInvalidateSessions(_ context.Context, user *domain.User, _ time.Time) error {
	r.user = user
	return nil
}

func adminGuardService(repo *fakeGuardRepo) *UserService {
	return NewUserService(repo, nil, &fakeRoleEventBus{}, "test-secret", "test-salt", nil)
}

// Only an admin may mint an admin account: a caller holding another
// user-creation role (giamdoc) must not reach the admin role through the API.
func TestCreateUser_RejectsAdminRoleForNonAdminCaller(t *testing.T) {
	repo := &fakeGuardRepo{}
	svc := adminGuardService(repo)

	ctx := auditctx.WithUserRole(context.Background(), string(domain.RoleGiamdoc))
	_, err := svc.CreateUser(ctx, dto.CreateUserRequest{
		Username: "elevate_attempt",
		Password: "TestPass123!",
		Fullname: "Elevate Attempt",
		Role:     string(domain.RoleAdmin),
	})

	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrForbidden), "expected a forbidden error, got %v", err)
	assert.Nil(t, repo.created, "no user must be created")
}

// Background callers (jobs, scripts) carry no caller role; the guard must
// treat them as not-admin.
func TestCreateUser_RejectsAdminRoleWhenCallerRoleMissing(t *testing.T) {
	repo := &fakeGuardRepo{}
	svc := adminGuardService(repo)

	_, err := svc.CreateUser(context.Background(), dto.CreateUserRequest{
		Username: "elevate_attempt_bg",
		Password: "TestPass123!",
		Fullname: "Elevate Attempt Background",
		Role:     string(domain.RoleAdmin),
	})

	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrForbidden), "expected a forbidden error, got %v", err)
	assert.Nil(t, repo.created, "no user must be created")
}

func TestCreateUser_AllowsAdminRoleForAdminCaller(t *testing.T) {
	repo := &fakeGuardRepo{}
	svc := adminGuardService(repo)

	ctx := auditctx.WithUserRole(context.Background(), string(domain.RoleAdmin))
	resp, err := svc.CreateUser(ctx, dto.CreateUserRequest{
		Username: "admin_minted",
		Password: "TestPass123!",
		Fullname: "Admin Minted",
		Role:     string(domain.RoleAdmin),
	})

	require.NoError(t, err)
	assert.Equal(t, string(domain.RoleAdmin), resp.Role)
	require.NotNil(t, repo.created)
	assert.Equal(t, domain.RoleAdmin, repo.created.Role)
}

func TestCreateUser_StillCreatesNonAdminRolesForNonAdminCaller(t *testing.T) {
	repo := &fakeGuardRepo{}
	svc := adminGuardService(repo)

	ctx := auditctx.WithUserRole(context.Background(), string(domain.RoleGiamdoc))
	resp, err := svc.CreateUser(ctx, dto.CreateUserRequest{
		Username: "gd_creates_partner",
		Password: "TestPass123!",
		Fullname: "Giamdoc Creates Partner",
		Role:     string(domain.RoleQuanly),
	})

	require.NoError(t, err)
	assert.Equal(t, string(domain.RoleQuanly), resp.Role)
}

// Promoting a non-admin target to admin is the same elevation as creating an
// admin: a non-admin caller must be rejected and the target unchanged.
func TestUpdateUser_RejectsAdminElevationByNonAdminCaller(t *testing.T) {
	repo := &fakeGuardRepo{user: &domain.User{ID: 7, Username: "cuongnv", Fullname: "Cuong", Role: domain.RoleQuanly}}
	svc := adminGuardService(repo)

	ctx := auditctx.WithUserRole(context.Background(), string(domain.RoleGiamdoc))
	adminRole := string(domain.RoleAdmin)
	_, err := svc.UpdateUser(ctx, 7, dto.UpdateUserRequest{Role: &adminRole})

	require.Error(t, err)
	assert.True(t, errors.Is(err, domain.ErrForbidden), "expected a forbidden error, got %v", err)
	assert.Equal(t, domain.RoleQuanly, repo.user.Role, "target role must be unchanged")
}

// A full-edit payload always carries the current role: a non-admin caller
// editing an existing admin without touching the role must still succeed.
func TestUpdateUser_AllowsEditingAdminWithRoleUnchangedByNonAdminCaller(t *testing.T) {
	repo := &fakeGuardRepo{user: &domain.User{ID: 8, Username: "chief", Fullname: "Chief", Role: domain.RoleAdmin}}
	svc := adminGuardService(repo)

	ctx := auditctx.WithUserRole(context.Background(), string(domain.RoleGiamdoc))
	adminRole := string(domain.RoleAdmin)
	newFullname := "Chief Renamed"
	resp, err := svc.UpdateUser(ctx, 8, dto.UpdateUserRequest{Role: &adminRole, Fullname: &newFullname})

	require.NoError(t, err)
	assert.Equal(t, string(domain.RoleAdmin), resp.Role)
	assert.Equal(t, newFullname, repo.user.Fullname)
	assert.Equal(t, domain.RoleAdmin, repo.user.Role)
}

func TestUpdateUser_AllowsAdminCallerElevation(t *testing.T) {
	repo := &fakeGuardRepo{user: &domain.User{ID: 9, Username: "ann", Fullname: "An", Role: domain.RoleQuanly}}
	svc := adminGuardService(repo)

	ctx := auditctx.WithUserRole(context.Background(), string(domain.RoleAdmin))
	adminRole := string(domain.RoleAdmin)
	resp, err := svc.UpdateUser(ctx, 9, dto.UpdateUserRequest{Role: &adminRole})

	require.NoError(t, err)
	assert.Equal(t, string(domain.RoleAdmin), resp.Role)
	assert.Equal(t, domain.RoleAdmin, repo.user.Role)
}
