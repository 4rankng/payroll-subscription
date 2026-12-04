<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-06-07 | Updated: 2026-06-07 -->

# hooks — Custom React Hooks

## Purpose

Custom React hooks organized into API hooks (TanStack Query), feature-specific hooks, and utility hooks. The `api/` subdirectory contains all data-fetching hooks that wrap TanStack Query's `useQuery` and `useMutation` with service calls. Feature subdirectories contain hooks for specific domains. Root-level hooks are utility hooks used across the application.

## Key Files (Root Level — Utility Hooks)

| File | Description |
|------|-------------|
| `use-infinite-scroll.tsx` | Infinite scroll container hook for virtualized lists |
| `useBreakpoint.ts` | Responsive breakpoint detection |
| `useDebounce.ts` | Generic debounce hook |
| `useDebouncedInput.ts` | Debounced input value with controlled/uncontrolled modes |
| `useModalNavigation.ts` | URL-based modal navigation and deep-linking |
| `usePushNotifications.ts` | Web Push notification subscription management (VAPID) |
| `useNotificationToasts.ts` | Toast notifications from push events |
| `useNotificationPageLoad.ts` | Notification fetching on page load |
| `useTabDeepLink.ts` | URL-based tab state synchronization |
| `useCountUp.ts` | Animated number counter hook |
| `useCanEditProject.ts` | Project edit permission check |
| `useTimesheetStatsConfig.ts` | Timesheet statistics column configuration |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `api/` | TanStack Query API hooks — all data fetching (see `api/AGENTS.md`) |
| `admin/` | Admin-specific hooks |
| `business/` | Business logic hooks |
| `employees/` | Employee domain hooks |
| `partner/` | Partner role hooks |
| `partner-dashboard/` | Partner dashboard data hooks |
| `partner-employees/` | Partner employee hooks |
| `projects/` | Project domain hooks |
| `settings/` | Settings hooks |
| `shared/` | Shared cross-domain hooks |
| `timesheet/` | Timesheet domain hooks |
| `users/` | User management hooks |

## For AI Agents

### Working In This Directory

- **API hooks go in `api/`** — these are the TanStack Query wrappers.
- Feature hooks go in their respective subdirectories.
- Utility hooks (not API-bound) go at the root level.
- All API hooks must use query keys from `src/lib/queryKeys.ts` for cache consistency.
- Mutations must invalidate relevant query keys on success.

### Testing Requirements

- Hooks are tested indirectly through E2E tests and component interaction.
- Run `pnpm type-check` to verify hook type signatures.

### Common Patterns

- **useQuery pattern**: `useQuery({ queryKey: [...], queryFn: () => service.method() })`.
- **useMutation pattern**: `useMutation({ mutationFn, onSuccess: invalidate queries })`.
- **Query key factory**: Use `queryKeys.ts` constants, not inline string arrays.

## Dependencies

### Internal
- `../services/api/` for Axios service modules
- `../lib/queryKeys.ts` for query key constants
- `../types/` for TypeScript interfaces

### External
- TanStack Query v5 (`@tanstack/react-query`)

<!-- MANUAL: Any manually added notes below this line are preserved on regeneration -->
