<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-06-07 | Updated: 2026-06-07 -->

# ui — shadcn/ui Base Components

## Purpose

Base UI primitive components built on shadcn/ui (which wraps Radix UI). These are the atomic building blocks used throughout the application — buttons, inputs, dialogs, tables, dropdowns, etc. Custom extensions beyond the standard shadcn/ui library include domain-specific selectors (bank, employee, project, user), data table, infinite list, mobile table, and typography components.

## Key Files

| File | Description |
|------|-------------|
| `button.tsx` | Button variants (default, destructive, outline, ghost, link) |
| `input.tsx` | Text input with consistent styling |
| `select.tsx` | Dropdown select with Radix UI primitives |
| `dialog.tsx` | Modal dialog component |
| `sheet.tsx` | Slide-over panel component |
| `table.tsx` | Base table primitives (Table, TableHeader, TableBody, TableRow, TableCell) |
| `data-table.tsx` | Full-featured data table with sorting, filtering, pagination, search |
| `card.tsx` | Card container with header, content, footer sections |
| `badge.tsx` | Status badge with color variants |
| `tabs.tsx` | Tab navigation component |
| `form.tsx` | Form components integrated with react-hook-form |
| `sidebar.tsx` | Collapsible sidebar navigation layout |
| `dropdown-menu.tsx` | Dropdown menu with items, separators, labels |
| `command.tsx` | Command palette component (cmdk) |
| `popover.tsx` | Popover overlay component |
| `tooltip.tsx` | Tooltip hover component |
| `calendar.tsx` | Calendar date picker component |
| `date-range-picker.tsx` | Date range selection with presets |
| `alert-dialog.tsx` | Confirmation dialog with cancel/confirm actions |
| `confirm-dialog.tsx` | Simplified confirm/cancel dialog |
| `searchable-dropdown.tsx` | Dropdown with search/filter functionality |
| `async-searchable-dropdown.tsx` | Async-loaded searchable dropdown |
| `employee-selector.tsx` | Employee picker with search |
| `project-selector.tsx` | Project picker with search |
| `user-selector.tsx` | User picker with search |
| `mobile-table.tsx` | Card-based table layout for mobile |
| `infinite-scroll-container.tsx` | Infinite scroll wrapper with load-more trigger |
| `loading-spinner.tsx` | Animated loading spinner |
| `loading-states.tsx` | Skeleton and loading state presets |
| `error-state.tsx` | Error state display component |
| `user-avatar.tsx` | User avatar with fallback initials |
| `password-strength-indicator.tsx` | Password strength meter |
| `responsive-table.tsx` | Table that adapts to mobile layout |
| `pagination-controls.tsx` | Pagination with page size selector |
| `callout.tsx` | Callout/alert box component |
| `accordion.tsx` | Collapsible accordion sections |
| `collapsible.tsx` | Simple collapsible wrapper |
| `scroll-area.tsx` | Custom scroll area |
| `separator.tsx` | Horizontal/vertical divider |
| `skeleton.tsx` | Loading skeleton placeholder |
| `slider.tsx` | Range slider component |
| `sonner.tsx` | Toast notification component (sonner) |
| `switch.tsx` | Toggle switch component |
| `checkbox.tsx` | Checkbox component |
| `radio-group.tsx` | Radio button group |
| `textarea.tsx` | Multi-line text input |
| `toggle.tsx` | Toggle button component |
| `toggle-group.tsx` | Toggle button group |
| `label.tsx` | Form label component |
| `progress.tsx` | Progress bar component |
| `alert.tsx` | Alert box component |
| `auth-loading.tsx` | Authentication loading state |
| `avatar.tsx` | Avatar image component |
| `auth-loading.tsx` | Auth loading spinner |
| `typography.md` | Typography design system documentation |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `mobile/` | Mobile-specific UI component variants |

## For AI Agents

### Working In This Directory

- These are **base primitives** — do not add domain-specific logic here.
- Do not modify shadcn/ui component APIs without updating all usages.
- Custom selectors (employee, project, user, bank) are acceptable extensions.
- Use `cn()` from `utils.ts` for conditional class merging.
- `typography.tsx` components enforce the design system — use them instead of raw heading tags.

### Testing Requirements

- Visual testing via E2E tests.
- Run `pnpm type-check` after changes.

### Common Patterns

- **Import pattern**: `import { Button } from '@/components/ui/button'`.
- **Variant pattern**: Components use `cva` (class-variance-authority) for variant styling.
- **Composition**: Build complex UI by composing primitives (e.g., Dialog + Button + Form).

## Dependencies

### Internal
- `../../lib/utils.ts` for `cn()` utility

### External
- Radix UI primitives, class-variance-authority, clsx, tailwind-merge, cmdk, sonner, react-hook-form

<!-- MANUAL: Any manually added notes below this line are preserved on regeneration -->
