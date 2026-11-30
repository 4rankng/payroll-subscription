package auth

import (
	"context"
	"log/slog"
	"testing"
	"time"

	"api-server/internal/app/dto"
	"api-server/internal/app/services/user"
	"api-server/internal/domain"

	"github.com/stretchr/testify/require"
)

// PRD §5.3 "disable accounts": a deactivated account holding a CORRECT
// password must be rejected — and told its account is disabled, not "wrong
// password". The check runs after password verification so a wrong-password
// probe cannot enumerate which accounts are disabled.
func TestLogin_DisabledAccountRejected(t *testing.T) {
	repo := &rehashUserRepo{}

	svc := &AuthService{
		userService: user.NewUserService(repo, nil, nil, "hash-secret", "hash-salt", nil),
		logger:      slog.Default(),
		jwtSecret:   "jwt-secret",
		accessTTL:   15 * time.Minute,
	}

	hashed, err := svc.userService.HashNewPassword("Password123!")
	require.NoError(t, err)

	repo.user = &domain.User{
		ID:       2025,
		Username: "qa-disable",
		Role:     domain.RoleNhanvien,
		Password: hashed,
		IsActive: false,
	}

	res, err := svc.Login(context.Background(), dto.LoginRequest{Username: "qa-disable", Password: "Password123!"}, "", "")
	require.Error(t, err)
	require.Nil(t, res)
	require.ErrorContains(t, err, "vô hiệu hóa")
	require.Equal(t, 0, repo.rehashed, "a disabled account must not reach the post-verify healing path")
}
