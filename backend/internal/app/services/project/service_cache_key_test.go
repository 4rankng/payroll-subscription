package project

import (
	"testing"

	"api-server/internal/domain"

	"github.com/stretchr/testify/require"
)

// PAYSUB-155: the list composition scope must be part of the list/count
// microcache keys — "Tất cả" (no filter), the scoped default (AccessibleBy)
// and "Dự án của tôi" (InUserViewOf) would otherwise serve each other's
// cached pages.
func TestGenerateProjectCacheKeysIncludeUserViewScope(t *testing.T) {
	s := &ProjectService{}
	uid := uint(44)

	mine := domain.ProjectFilters{InUserViewOf: &uid, Limit: 20, Offset: 0}
	scoped := domain.ProjectFilters{AccessibleBy: &uid, Limit: 20, Offset: 0}

	mineKey := s.generateProjectListCacheKey(mine)
	scopedKey := s.generateProjectListCacheKey(scoped)
	require.Contains(t, mineKey, ":in_user_view:44")
	require.Contains(t, scopedKey, ":accessible_by:44")
	require.Contains(t, scopedKey, ":limit:20")
	require.NotContains(t, scopedKey, "in_user_view")
	require.NotEqual(t, mineKey, scopedKey)

	// Count keys mirror the list scope and stay pagination-free.
	require.Contains(t, s.generateProjectCountCacheKey(mine), ":in_user_view:44")
	require.Contains(t, s.generateProjectCountCacheKey(scoped), ":accessible_by:44")
	require.NotContains(t, s.generateProjectCountCacheKey(scoped), "limit:")
}
