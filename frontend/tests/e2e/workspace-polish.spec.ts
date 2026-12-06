import { test, expect, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });
test.setTimeout(60_000);

const fixtureRow = {
  id: 41, employeeName: 'Nguyễn Thị Nhân Viên Có Tên Rất Dài', employeeCCCD: '012345678901',
  projectName: 'Dự án kiểm thử với tên dài để xác minh bảng trên điện thoại',
  date: '2026-09-17', hours_worked: 8, amount: 123456789,
};

async function mockKetoan(page: Page) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${encode({ alg: 'HS256' })}.${encode({ exp: now + 3600, user_id: 41, username: 'qa.ketoan', role: 'ketoan', sub: '41', nbf: now - 1, iat: now, jti: 'ui-qa' })}.fixture`;
  await page.addInitScript((value) => {
    localStorage.setItem('auth_token', value);
    localStorage.setItem('userRole', 'ketoan');
    localStorage.setItem('userName', 'Kế toán kiểm thử');
    localStorage.setItem('userEmail', 'qa@example.test');
  }, token);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/notifications') {
      await route.fulfill({ json: { status: 'success', data: { notifications: [], count: 0 } } });
      return;
    }
    if (path === '/api/v1/notifications/unread') {
      await route.fulfill({ json: { status: 'success', data: { notifications: [], count: 0 } } });
      return;
    }
    // The auth layer re-syncs the cached profile from /auth/me on load
    // (PAYR-55); the fixture user carries the same accountant role.
    if (path === '/api/v1/auth/me') {
      await route.fulfill({ json: { status: 'success', data: { id: 41, username: 'qa.ketoan', fullname: 'Kế toán kiểm thử', email: 'qa@example.test', role: 'ketoan' } } });
      return;
    }
    if (path === '/api/v1/timesheets' && route.request().method() === 'GET') {
      await route.fulfill({ json: { status: 'success', data: [fixtureRow], pagination: { page: 1, pageSize: 500, totalPages: 1, totalRecords: 1 } } });
      return;
    }
    // The ketoan workspace reads the per-employee grouped list (server-side
    // grouping, one group per employee) — serve the fixture row inside it.
    // Project filter dropdown.
    if (path === '/api/v1/projects' && route.request().method() === 'GET') {
      await route.fulfill({
        json: {
          status: 'success',
          data: [{ id: 7, name: fixtureRow.projectName, project_name: fixtureRow.projectName, status: 'active' }],
          message: 'ok',
        },
      });
      return;
    }
    // Employee filter dropdown.
    if (path === '/api/v1/employees' && route.request().method() === 'GET') {
      await route.fulfill({
        json: {
          status: 'success',
          data: [{ id: 41, fullname: fixtureRow.employeeName, employee_name: fixtureRow.employeeName, cccd: fixtureRow.employeeCCCD, status: 'active' }],
          message: 'ok',
        },
      });
      return;
    }
    // Summary strip counts.
    if (path === '/api/v1/timesheets/summary' && route.request().method() === 'GET') {
      await route.fulfill({
        json: {
          status: 'success',
          data: { totalEntries: 1, totalEmployees: 1, pendingApproval: 1, pendingEmployees: 1, pendingPaymentAmount: fixtureRow.amount, approvedEntries: 0, paidEntries: 0, paidAmount: 0, paidEmployees: 0, rejectedEntries: 0 },
          message: 'ok',
        },
      });
      return;
    }
    // Bank-transfer export streams a file download.
    if (path === '/api/v1/payrolls/bank-transfer-histories/export') {
      await route.fulfill({
        status: 200,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        headers: { 'Content-Disposition': 'attachment; filename="chuyen-khoan.xlsx"' },
        body: 'fixture-xlsx-bytes',
      });
      return;
    }
    if (path === '/api/v1/timesheets/grouped' && route.request().method() === 'GET') {
      await route.fulfill({
        json: {
          status: 'success',
          data: {
            groups: [{
              employee_id: 41,
              employee_name: fixtureRow.employeeName,
              employee_code: 'EMP041',
              entries: [{
                ...fixtureRow,
                status: 'pending_approval',
                project_id: 7,
                paytype: 'Ca ngày',
                employee_id: 41,
              }],
              total_hours: fixtureRow.hours_worked,
              total_amount: fixtureRow.amount,
              aggregated_status: 'pending_approval',
            }],
          },
          message: 'ok',
          pagination: { page: 1, pageSize: 50, totalPages: 1, totalRecords: 1 },
        },
      });
      return;
    }
    throw new Error(`Unexpected ketoan fixture request: ${route.request().method()} ${path}`);
  });
}

async function expectNoPageOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

for (const width of [320, 390, 768, 1023, 1024, 1280]) {
  test(`ketoan workspace controls and transfer export remain usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockKetoan(page);
    await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
    await page.goto('/timesheet', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(fixtureRow.employeeName)).toBeVisible({ timeout: 15_000 });
    await expectNoPageOverflow(page);

    if (width < 768) {
      // Phone: flat grouped cards with pending filter chips. The approval
      // table and transfer workflow switch over at the md breakpoint.
      await expect(page.getByRole('combobox', { name: 'Trạng thái' })).toBeVisible();
      await expect(page.getByRole('button', { name: /1 Chờ duyệt/ })).toBeVisible();
      await expect(page.getByRole('button', { name: new RegExp(fixtureRow.employeeName) })).toBeVisible();
      await expectNoPageOverflow(page);
      return;
    }

    // Desktop: the approval table plus the ketoan transfer workflow.
    const table = page.getByRole('table');
    await expect(table).toBeVisible();
    await expect(table.getByText(fixtureRow.employeeName)).toBeVisible();
    await expect(page.getByRole('button', { name: /Chờ duyệt 1/ })).toBeVisible();

    // Transfer-result upload panel: Kỳ select and the reconcile trigger.
    await expect(page.getByRole('heading', { name: 'Tải lên kết quả chuyển khoản' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tải lên và đối soát' })).toBeVisible();

    // Bank-transfer export streams the file directly (no dialog). Exercising
    // the keyboard contract proves the trigger works and the workspace stays
    // free of overflow through the download handoff.
    const exportTrigger = page.getByRole('button', { name: 'Xuất file chuyển khoản' });
    await exportTrigger.focus();
    const downloadPromise = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBeTruthy();
    await expectNoPageOverflow(page);
  });
}
