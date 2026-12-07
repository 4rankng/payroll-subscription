import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { FilterPill } from '@/components/shared/FilterPill';
import { SearchBar } from '@/components/shared/SearchBar';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Command, CommandInput } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { PaginationControls } from '@/components/ui/pagination-controls';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableDropdown } from '@/components/ui/searchable-dropdown';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TagInput } from '@/components/ui/tag-input';
import { Toggle } from '@/components/ui/toggle';
import { UserSelector } from '@/components/ui/user-selector';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

describe('shared control density', () => {
  it('renders buttons at one height on every device size', () => {
    render(<Button>Nút chung</Button>);
    const el = screen.getByRole('button', { name: 'Nút chung' });
    // Owner directive 2026-10-12, lowered to h-8 by owner 2026-12-02: same
    // component height for all device sizes — h-8 and no breakpoint variant.
    expect(el).toHaveClass('h-8');
    expect(el.className.split(/\s+/).filter((c) => /(^|:)h-/.test(c))).toEqual(['h-8']);
  });

  it('compacts desktop controls', () => {
    render(
      <>
        <Input aria-label="Ô nhập chung" />
        <Select defaultValue="all">
          <SelectTrigger aria-label="Bộ chọn chung">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tất cả</SelectItem>
          </SelectContent>
        </Select>
        <SearchBar searchTerm="" onSearchChange={vi.fn()} placeholder="Tìm kiếm chung" />
        <FilterPill
          value="all"
          onChange={vi.fn()}
          placeholder="Lọc chung"
          options={[{ value: 'active', label: 'Đang hoạt động' }]}
        />
      </>,
    );

    // One height at every device size (owner directive): h-8, no breakpoint.
    expect(screen.getByLabelText('Ô nhập chung')).toHaveClass('h-8');
    expect(screen.getByRole('combobox', { name: 'Bộ chọn chung' })).toHaveClass('h-8');
    expect(screen.getByRole('textbox', { name: 'Tìm kiếm chung' }).parentElement).toHaveClass(
      'h-8',
    );
    // FilterPill renders a non-modal menu trigger (Radix DropdownMenu) rather
    // than a combobox, so outside clicks are never swallowed while it is open.
    expect(screen.getByRole('button', { name: 'Lọc chung' })).toHaveClass(
      'sm:min-h-8',
    );
  });

  // Every composite control family shares the same 32px desktop height as
  // the core controls above.
  it('compacts composite control families at desktop widths', () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <PaginationControls
          pagination={{ page: 1, pageSize: 50, totalPages: 1, totalRecords: 0 }}
          onPageChange={vi.fn()}
          onPageSizeChange={vi.fn()}
        />
        <Toggle aria-label="Bộ chuyển chung">Bật</Toggle>
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">Thẻ chung</TabsTrigger>
          </TabsList>
          <TabsContent value="a" />
        </Tabs>
        <Command label="Ô lệnh chung">
          <CommandInput />
        </Command>
        <SearchableSelect
          value={undefined}
          onChange={vi.fn()}
          options={[{ value: 'a', label: 'A' }]}
          triggerAriaLabel="Bộ chọn tìm chung"
        />
        <SearchableDropdown
          value="all"
          onValueChange={vi.fn()}
          options={[]}
          placeholder="Bộ thả chung"
          searchPlaceholder="Tìm"
          emptyMessage="Trống"
          pillStyle
        />
        <TagInput value={[]} onChange={vi.fn()} placeholder="Thẻ chung" />
        <UserSelector onValueChange={vi.fn()} placeholder="Người dùng chung" />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('button', { name: 'Trang trước' })).toHaveClass('sm:h-8');
    expect(screen.getByRole('combobox', { name: 'Số dòng mỗi trang' })).toHaveClass('sm:h-8');
    expect(screen.getByRole('button', { name: 'Bộ chuyển chung' })).toHaveClass('h-8');
    expect(screen.getByRole('tab', { name: 'Thẻ chung' })).toHaveClass('sm:min-h-8');
    expect(screen.getByRole('combobox', { name: 'Ô lệnh chung' })).toHaveClass('sm:h-8');
    expect(screen.getByRole('combobox', { name: 'Bộ chọn tìm chung' })).toHaveClass('sm:h-8');
    expect(screen.getByRole('combobox', { name: 'Bộ thả chung' })).toHaveClass('h-8');
    expect(screen.getByPlaceholderText('Thẻ chung').parentElement).toHaveClass('sm:min-h-8');
    // UserSelector's infinite query stays pending in jsdom, so the loading
    // placeholder div carries the trigger height contract.
    expect(screen.getByText('Đang tải...').parentElement).toHaveClass('sm:h-8');
  });

  it('uses compact card padding at desktop widths', () => {
    render(
      <Card>
        <CardHeader data-testid="card-header">Tiêu đề</CardHeader>
        <CardContent data-testid="card-content">Nội dung</CardContent>
      </Card>,
    );

    expect(screen.getByTestId('card-header')).toHaveClass('p-3', 'sm:p-4');
    expect(screen.getByTestId('card-content')).toHaveClass('p-3', 'sm:p-4', 'pt-0');
  });

  it('keeps ordinary application copy on the 11px and 12px density scale', () => {
    const variables = readFileSync(resolve(__dirname, '../../styles/variables.css'), 'utf8');
    const baseStyles = readFileSync(resolve(__dirname, '../../styles/base.css'), 'utf8');
    const headingDefaults = baseStyles.slice(0, baseStyles.indexOf('TYPOGRAPHY UTILITY CLASSES'));

    expect(variables).toContain('--text-base: 0.75rem;');
    expect(variables).toContain('--type-body-sm: var(--text-xs);');
    expect(variables).toContain('--type-body: var(--text-sm);');
    expect(headingDefaults).not.toMatch(/h2\s*\{\s*font-size:/);
  });

  it('uses a compact horizontal illustration with contextual employee imagery', () => {
    const { container } = render(
      <EmptyState title="Không có nhân viên trong nhóm này" description="Chọn nhóm khác để tiếp tục quản lý." size="sm" />,
    );

    expect(screen.getByText('Không có nhân viên trong nhóm này')).toHaveClass('text-xs');
    expect(container.querySelector('[data-slot="empty-state"]')).toHaveClass('flex', 'items-center', 'text-left');
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      '/images/empty-states/employees-empty-state-illustration.webp',
    );
  });

  it('maps project and finance empty states to their matching illustrations', () => {
    const { rerender, container } = render(<EmptyState title="Chưa có dự án nào" size="sm" />);
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      '/images/empty-states/projects-empty-state-illustration.webp',
    );

    rerender(<EmptyState title="Không có giao dịch nào" size="sm" />);
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      '/images/empty-states/finance-empty-state-illustration.webp',
    );
  });
});
