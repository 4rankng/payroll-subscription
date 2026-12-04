<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-06-07 | Updated: 2026-12-04 -->

# timesheet — Timesheet Feature Components

## Purpose

Live components for the timesheet management feature: grouped tables by employee, list views, filters, status badges, BCC (Bảng Chấm Công) upload, upload history, edit-result dialog, bulk reject dialogs, and mobile list/header pieces. (Legacy entry-table, calendar, email-history and old mobile-entry components were removed as dead code in PAYSUB-159; the live entry flow lives under `../sheets/timesheet-entry/`.)

## Key Files

| File | Description |
|------|-------------|
| `BCCUploadModal.tsx` | BCC (Bang Cham Cong) timesheet upload modal |
| `ChuyenLoDialog.tsx` | Chuyen Lo (transfer type) dialog |
| `EmployeeDropdownAdapter.tsx` | Employee dropdown adapter for timesheet filters |
| `NhapKQDialog.tsx` | Import result dialog |
| `RejectUnpaidTimesheetsDialog.tsx` | Bulk reject of unpaid timesheets |
| `useRejectUnpaidTimesheetsDialog.ts` | Hook powering the reject dialog |
| `TimesheetContext.tsx` | React context providing shared timesheet state and actions |
| `TimesheetDisplaySection.tsx` | Conditional display section wrapper |
| `TimesheetEmptyState.tsx` | Empty state when no timesheets found |
| `TimesheetFilters.tsx` | Filter bar (date range, status, employee, project) |
| `TimesheetGroupedTable.tsx` | Timesheet entries grouped by employee (see `components/` for the live implementation) |
| `TimesheetListTable.tsx` | Simplified timesheet list view |
| `TimesheetMobileList.tsx` | Mobile-optimized timesheet list |
| `TimesheetMonthSelector.tsx` | Monthly period selector |
| `TimesheetStatusBadge.tsx` | Status badge with color coding (pending/approved/paid/rejected) |
| `UploadHistorySheet.tsx` | Upload history slide-over panel |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `components/` | Shared timesheet sub-components (`TimesheetGroupedTable.tsx` live impl, `TimesheetEntryCard`, `TimesheetEntryModal`, `useTimesheetEntryForm`, monthly summary, pagination, status info) |
| `mobile/` | Mobile pieces (`EmployeeSelector`, `TimesheetPageHeaderMobile`) |
| `utils/` | `timesheetGrouping`, `timesheetHelpers`, `timesheetStatusColors`, `timesheetStatusHelpers` |

## For AI Agents

### Working In This Directory

- `TimesheetContext.tsx` provides shared state — consume it via `useTimesheetContext()`.
- Timesheet status flow: `pending` -> `approved` -> `paid` (or `rejected` at any stage).
- BCC uploads parse Vietnamese-format Excel files with specific column layouts.
- Mobile components use card-based layouts instead of tables.
- Two `TimesheetGroupedTable.tsx` existed once; only `components/TimesheetGroupedTable.tsx` is live.

### Testing Requirements

- E2E tests in `tests/e2e/timesheet.spec.ts` cover CRUD and approval flows.
- Test file imports with the BCC upload dialog using sample Excel files.

### Common Patterns

- **Grouped table**: Entries grouped by employee, with expand/collapse and subtotals.
- **Import pattern (BCC upload)**: Upload (multipart + Idempotency-Key) -> async job (`timesheet:bcc_import`) -> poll upload history -> per-row error details from `error_detail` metadata.
- **Status badges**: `TimesheetStatusBadge` maps status enum to color and label.

## Dependencies

### Internal
- `../../hooks/api/useTimesheets.ts` for data fetching
- `../../utils/timesheetHelpers.ts` for formatting and display
- `../../lib/queryKeys.ts` for cache keys
- `../ui/` for base components (Table, Dialog, Badge, etc.)

### External
- date-fns, xlsx (SheetJS), react-hook-form

<!-- MANUAL: Any manually added notes below this line are preserved on regeneration -->
