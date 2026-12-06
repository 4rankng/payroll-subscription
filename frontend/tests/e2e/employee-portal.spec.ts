import { test, expect, type Page } from "@playwright/test";

// Service-worker fetches bypass Playwright's page routes, particularly in
// WebKit. This synthetic suite must never send fixture tokens to the live API.
test.use({ serviceWorkers: "block" });

const json = (data: unknown) => ({ status: "success", data });
const EMPLOYEE_TEST_DATE = new Date("2026-07-10T12:00:00+07:00");

function employeeToken(): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(EMPLOYEE_TEST_DATE.getTime() / 1000);
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    exp: now + 3600,
    user_id: 77,
    username: "employee.mobile",
    role: "nhanvien",
    sub: "77",
    nbf: now - 1,
    iat: now,
    jti: "employee-portal-e2e",
  })}.test-signature`;
}

const paymentSetting = json({ id: 1, key: 'bulk_transfer_payment_percentage', value: '0.70' });

const regularTimesheets = {
  ...json([{
    id: 81,
    date: '2026-07-09',
    project: { id: 10, name: 'Dự án kiểm thử', code: 'QA', client_name: 'Khách hàng kiểm thử' },
    hours_worked: 8,
    amount: 12_345_678,
    paid_amount: 2_345_678,
    timesheet_status: 'approved',
    payment_status: 'pending',
    payment_date: null,
    approved_at: null,
    approved_by: null,
    created_at: '2026-07-09T00:00:00+07:00',
  }]),
  pagination: { page: 1, pageSize: 50, totalPages: 1, totalRecords: 1 },
};

async function mockEmployeePortal(page: Page) {
  // Keep July payroll fixtures deterministic while allowing time-based UI to run.
  await page.clock.install({ time: EMPLOYEE_TEST_DATE });
  await page.addInitScript((token) => {
    localStorage.setItem("auth_token", token);
    localStorage.setItem("userRole", "nhanvien");
    localStorage.setItem("userName", "Nguyễn Thị Nhân Viên Có Tên Rất Dài");
  }, employeeToken());

  // Keep the suite isolated from live services and fail loudly when the portal
  // gains an API dependency that is not represented by a synthetic fixture.
  await page.route("**/api/v1/**", (route) => {
    throw new Error(`Unexpected employee portal API request: ${route.request().url()}`);
  });

  await page.route("**/api/v1/auth/me", (route) => route.fulfill({
    json: json({ id: 77, username: "employee.mobile", fullname: "Nguyễn Thị Nhân Viên Có Tên Rất Dài", role: "nhanvien", must_change_password: false }),
  }));
  await page.route("**/api/v1/me/ad-banner", (route) => route.fulfill({ json: json(null) }));

  // The advance-payment hint reads the bulk-transfer percentage setting.
  await page.route("**/api/v1/settings/key/bulk_transfer_payment_percentage", (route) => route.fulfill({ json: paymentSetting }));

  // Flexible-schedule advance quota: drives the "Có thể ứng" wallet card the
  // dashboard suite asserts on every test.
  await page.route("**/api/v1/me/check-in-advance", (route) => route.fulfill({
    json: json({
      forMonth: "2026-07",
      maxAdvanceAmount: 5_000_000,
      completedAmount: 1_000_000,
      pendingAmount: 0,
      remainingAmount: 4_000_000,
      canRequest: true,
      feePercentage: 2,
      minFee: 10_000,
      hasFlexible: true,
      advancePercentage: 70,
    }),
  }));
  // Monthly payroll dashboard payload (weekly/flexible variants override it).
  await page.route("**/api/v1/me/timesheet*", (route) => route.fulfill({ json: regularTimesheets }));

  await page.route("**/api/v1/me", (route) => route.fulfill({
    json: json({
      id: 77,
      fullname: "Nguyễn Thị Nhân Viên Có Tên Rất Dài",
      username: "employee.mobile",
      payment_schedule: "flexible",
      check_in_enabled: false,
      bank: {
        id: 1,
        branch_name: "Ngân hàng Thương mại Cổ phần Ngoại thương Việt Nam",
        branch_code: "VCB",
      },
      bank_account_number: "123456789012345678901234567890",
      bank_account_name: "NGUYEN THI NHAN VIEN CO TEN RAT DAI",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-07-01T00:00:00Z",
    }),
  }));

  await page.route("**/api/v1/me/advance-payment", (route) => route.fulfill({
    json: json({
      forMonth: "2026-07",
      maxAdvanceAmount: 5_000_000,
      completedAmount: 1_000_000,
      pendingAmount: 0,
      remainingAmount: 4_000_000,
      canRequest: true,
      feePercentage: 2,
      minFee: 10_000,
      hasFlexible: true,
      quotas: [{
        forMonth: "2026-07",
        maxAdvanceAmount: 5_000_000,
        completedAmount: 1_000_000,
        pendingAmount: 0,
        remainingAmount: 4_000_000,
      }],
    }),
  }));
  await page.route("**/api/v1/me/check-in-advance", (route) => route.fulfill({
    json: json({
      forMonth: "2026-07",
      maxAdvanceAmount: 5_000_000,
      completedAmount: 1_000_000,
      pendingAmount: 0,
      remainingAmount: 4_000_000,
      canRequest: true,
      feePercentage: 2,
      minFee: 10_000,
      hasFlexible: true,
      quotas: [{
        forMonth: "2026-07",
        maxAdvanceAmount: 5_000_000,
        completedAmount: 1_000_000,
        pendingAmount: 0,
        remainingAmount: 4_000_000,
      }],
    }),
  }));

  await page.route("**/api/v1/me/advance-payment/history*", (route) => route.fulfill({
    json: {
      ...json([{
        id: 10,
        requestAmount: 1_000_000,
        fee: 20_000,
        netAmount: 980_000,
        status: "COMPLETED",
        forMonth: "2026-07",
        createdAt: "2026-07-03T08:00:00+07:00",
      }]),
      pagination: { page: 1, pageSize: 50, totalPages: 1, totalRecords: 1 },
    },
  }));

  await page.route("**/api/v1/me/advance-payment/calculate-fee", (route) => route.fulfill({
    json: json({ fee: 40_000, netAmount: 1_960_000 }),
  }));

  await page.route("**/api/v1/notifications/unread", (route) => route.fulfill({
    json: json({ notifications: [], count: 0 }),
  }));
  await page.route("**/api/v1/notifications?*", (route) => route.fulfill({
    json: {
      ...json([]),
      pagination: { page: 1, pageSize: 20, totalPages: 0, totalRecords: 0 },
    },
  }));
}

async function clearPersistedEmployeeQueries(page: Page) {
  await page.addInitScript(() => sessionStorage.removeItem("payroll-query-cache"));
  await page.evaluate(() => sessionStorage.removeItem("payroll-query-cache"));
}

test.describe("mobile employee payroll dashboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockEmployeePortal(page);
    await page.goto("/employee", { waitUntil: "domcontentloaded" });
    // The salary-advance surface was removed (PAYSUB refactor); the portal is
    // the regular timesheet view for every schedule now.
    await expect(page.getByRole("button", { name: "Ẩn số tiền" })).toBeVisible();
  });

  test("preserves hierarchy and prevents overflow at supported widths", async ({ page }) => {
    for (const viewport of [
      { width: 320, height: 800 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 393, height: 873 },
      { width: 430, height: 932 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole("heading", { name: "Nguyễn Thị Nhân Viên Có Tên Rất Dài" })).toBeVisible();
      await expect(page.getByText("12.345.678 ₫").first()).toBeVisible();
      await expect(page.getByText("123456789012345678901234567890")).toBeVisible();

      const metrics = await page.evaluate(() => {
        const visibleButtons = Array.from(document.querySelectorAll<HTMLElement>("button"))
          .filter((element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return style.visibility !== "hidden" && style.display !== "none" && rect.width > 0 && rect.height > 0;
          })
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return { label: element.getAttribute("aria-label") || element.textContent?.trim(), width: rect.width, height: rect.height };
          });
        return {
          viewportWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          undersized: visibleButtons.filter((button) => button.width < 44 || button.height < 44),
        };
      });

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewportWidth);
      expect(metrics.undersized).toEqual([]);
    }
  });

  test("keeps failed profile chrome non-interactive and retryable", async ({ page }) => {
    await page.unroute("**/api/v1/me");
    // A redacted synthetic null payload exercises the same unresolved-profile
    // chrome deterministically without coupling the test to transport retries.
    await page.route("**/api/v1/me", (route) => route.fulfill({ json: json(null) }));
    await clearPersistedEmployeeQueries(page);
    await page.reload();

    await expect(page.getByRole("heading", { name: "Chưa tải được hồ sơ" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tải lại" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Thông báo" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Menu tài khoản" })).toHaveCount(0);
  });
});

async function mockRegularEmployee(page: Page) {
  await mockEmployeePortal(page);
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: json({
    id: 77,
    fullname: 'Nguyễn Thị Nhân Viên Có Tên Rất Dài',
    username: 'employee.mobile',
    payment_schedule: 'weekly',
    check_in_enabled: false,
    bank: { id: 1, branch_name: 'Ngân hàng kiểm thử' },
    bank_account_number: '123456789012345678901234567890',
    bank_account_name: 'NGUYEN THI NHAN VIEN',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-07-01T00:00:00Z',
  }) }));
  await page.route('**/api/v1/me/timesheet?*', (route) => route.fulfill({ json: regularTimesheets }));
  await page.route('**/api/v1/settings/key/bulk_transfer_payment_percentage', (route) => route.fulfill({ json: paymentSetting }));
}

test.describe('regular employee payroll recovery', () => {
  test('keeps full wage values and accessible account controls at desktop and narrow mobile sizes', async ({ page }) => {
    await mockRegularEmployee(page);
    await page.goto('/employee');
    await expect(page.getByRole('button', { name: 'Ẩn số tiền' })).toBeVisible();
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByText('12.345.678 ₫', { exact: true }).first()).toBeVisible();
      const metrics = await page.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        clipped: Array.from(document.querySelectorAll('h1, [aria-label="Thu nhập tháng"] p, main p, main dd'))
          .filter((element) => element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1)
          .map((element) => element.textContent),
      }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.width);
      expect(metrics.clipped).toEqual([]);
      await page.getByRole('button', { name: 'Menu tài khoản' }).click();
      await page.getByRole('menuitem', { name: 'Đổi mật khẩu' }).click();
      await page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).click();
      await expect(page.getByLabel('Mật khẩu hiện tại', { exact: true })).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText('Nhập mật khẩu hiện tại.', { exact: true })).toBeVisible();
      const buttons = await page.getByRole('dialog').locator('button:visible').evaluateAll((elements) => elements.map((element) => ({ name: element.getAttribute('aria-label') || element.textContent, width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height })));
      expect(buttons.filter((button) => button.width < 44 || button.height < 44)).toEqual([]);
      await page.keyboard.press('Escape');
    }
  });

  // A failed bulk_transfer_payment_percentage no longer errors the panel —
  // EmployeePage treats a setting miss as a configuration gap, not a payroll
  // fetch failure — so only the timesheet dependency is exercised here.
  test('shows a recoverable error instead of empty or paid wages when the timesheet fetch fails', async ({ page }) => {
    await mockRegularEmployee(page);
    const endpoint = '**/api/v1/me/timesheet?*';
    await page.route(endpoint, (route) => route.fulfill({ status: 400, json: { status: 'error', message: 'Dữ liệu tạm thời chưa sẵn sàng' } }));
    await page.goto('/employee');
    const panel = page.locator('#employee-timesheets');
    await expect(panel.getByRole('alert')).toContainText('Chưa tải được bảng công', { timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Ẩn số tiền' })).toHaveCount(0);
    await expect(page.getByText('Chưa có bảng công')).toHaveCount(0);
    await page.route(endpoint, (route) => route.fulfill({ json: regularTimesheets }));
    await panel.getByRole('button', { name: 'Tải lại', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Ẩn số tiền' })).toBeVisible();
    await expect(page.getByText('12.345.678 ₫', { exact: true }).first()).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);
  });
});
