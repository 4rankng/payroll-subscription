package user

import (
	"context"
	"testing"
	"time"

	"api-server/internal/app/dto"
	"api-server/internal/domain"
	"api-server/internal/pkg/clock"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestUpdateUser_Disable_InvalidatesSessions: deactivating an account
// (PRD §5.3 "disable accounts") must kill every existing session exactly like
// a role change — tokens minted before the switch must stop working.
func TestUpdateUser_Disable_InvalidatesSessions(t *testing.T) {
	fakeNow := time.Date(2026, 11, 30, 12, 0, 0, 0, clock.DefaultLocation)
	repo := &fakeRoleRepo{user: &domain.User{ID: 9, Username: "thangvd", Fullname: "Thang", Role: domain.RoleNhanvien, IsActive: true}}
	svc := NewUserService(repo, nil, &fakeRoleEventBus{}, "test-secret", "test-salt", clock.NewFake(fakeNow))

	var notified []uint
	svc.OnSessionsInvalidated = func(_ context.Context, userID uint) {
		notified = append(notified, userID)
	}

	off := false
	resp, err := svc.UpdateUser(context.Background(), 9, dto.UpdateUserRequest{IsActive: &off})
	require.NoError(t, err)
	assert.False(t, resp.IsActive)

	assert.Equal(t, 1, repo.combinedSaves, "a deactivation must use the atomic save+invalidate path")
	assert.Equal(t, 0, repo.fullRowSaves, "the plain full-row save must not be used on a deactivation")
	require.Len(t, repo.invalidBefore, 1, "tokens_invalid_before must be advanced")
	assert.True(t, repo.invalidBefore[0].Equal(fakeNow), "invalidBefore must carry the change instant")
	assert.Equal(t, []uint{9}, notified, "the auth-layer verdict cache must be dropped for the user")
}

// TestUpdateUser_Reenable_KeepsSessions: re-opening a disabled account is an
// ordinary edit — the user simply logs in again, no session revocation.
func TestUpdateUser_Reenable_KeepsSessions(t *testing.T) {
	repo := &fakeRoleRepo{user: &domain.User{ID: 10, Username: "thangvd", Fullname: "Thang", Role: domain.RoleNhanvien}}
	svc := NewUserService(repo, nil, &fakeRoleEventBus{}, "test-secret", "test-salt", nil)

	on := true
	resp, err := svc.UpdateUser(context.Background(), 10, dto.UpdateUserRequest{IsActive: &on})
	require.NoError(t, err)
	assert.True(t, resp.IsActive)

	assert.Equal(t, 1, repo.fullRowSaves, "re-enabling takes the plain update path")
	assert.Equal(t, 0, repo.combinedSaves, "sessions must survive a re-enable")
}
