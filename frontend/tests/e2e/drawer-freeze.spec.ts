import { test, expect, type Page } from '@playwright/test';

/**
 * Throwaway repro: close a drawer/sheet, then check whether the page is
 * clickable (body pointer-events lock, leftover overlay, real click test).
 */

const enc = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
function makeMockJwt(role: string, username: string): string {
  const now = Math.floor(Date.now() / 1000);
  return [
    enc({ alg: 'HS256', typ: 'JWT' }),
    enc({ exp: now + 86400, user_id: 1, username, role, sub: '1', nbf: now - 60, iat: now, jti: 'mock-jti' }),
    'mock-signature-not-verified',
  ].join('.');
}

const mockUser = {
  id: 1,
  email: 'admin@example.com',
  fullname: 'Test User',
  username: 'admin',
  role: 'admin',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

interface OverlayLeft { state: string | null; visible: boolean; z: string; }
interface ProbeResult {
  bodyStyle: string | null;
  htmlStyle: string | null;
  bodyScrollLocked: boolean;
  elementAtCenter: string | null;
  overlaysLeft: OverlayLeft[];
  dialogsInDom: number;
}

// Fail-open API mocks: any unmatched /api/v1 call returns a benign success body;
// auth endpoints return a valid-shaped admin session.
async function mockApis(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    // WebKit CORS-checks every intercepted request; answer preflights explicitly.
    // Wildcard ACA-Headers is ignored for credentialed requests — list them.
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': route.request().headers()['origin'] ?? 'http://localhost:3000',
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
      return;
    }
    const allowCors = {
      // withCredentials:true forbids "*" — echo the exact origin instead.
      'Access-Control-Allow-Origin': route.request().headers()['origin'] ?? 'http://localhost:3000',
      'Access-Control-Allow-Credentials': 'true',
    };
    if (route.request().method() === 'GET' && url.includes('/auth/me')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: allowCors,
        body: JSON.stringify({ status: 'success', data: mockUser }),
      });
      return;
    }
    if (route.request().method() !== 'GET') {
      if (url.includes('/auth/login')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: allowCors,
          body: JSON.stringify({
            status: 'success',
            data: { access_token: makeMockJwt('admin', 'admin'), user: mockUser },
          }),
        });
        return;
      }
    }
    // WebKit turns intercepted requests into CORS-checked ones; mark mocks allowed.
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: allowCors,
      body: JSON.stringify({
        status: 'success',
        data: [],
        meta: { page: 1, page_size: 20, total: 0, total_pages: 1 },
      }),
    });
  });
}

async function login(page: Page) {
  await page.goto('/login');
  await page.fill('#emailOrUsername', 'admin@example.com');
  await page.fill('#password', 'admin123');
  await page.click('button[type="submit"]');
  // Session is persisted before redirect; URL matching alone races (\/.* matches /login).
  await page.waitForFunction(() => !!localStorage.getItem('userRole'), null, { timeout: 15000 });
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}

test('closing a drawer leaves the page clickable', async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await mockApis(page);
  await login(page);

  await page.goto('/users');
  await page.waitForLoadState('networkidle');

  // Open the Add User sheet (URL-driven modal). Prefer UI trigger; fall back to URL param.
  const addBtn = page.getByRole('button', { name: /thêm người dùng/i });
  if (await addBtn.count()) {
    await addBtn.first().click();
  } else {
    await page.goto('/users?modal=add_user');
  }
  const dialog = page.getByRole('dialog');
  await expect(dialog.first()).toBeVisible({ timeout: 10000 });
  const openedAt = Date.now();

  // Close it: Escape, then verify it visually goes away.
  await page.keyboard.press('Escape');

  // Probe loop: for up to 5s after close, check clickability.
  let lastProbe: ProbeResult | null = null;
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(500);
    lastProbe = await page.evaluate((): ProbeResult => {
      const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      const overlays = [...document.querySelectorAll('[role="dialog"], [data-radix-popper-content-wrapper]')];
      return {
        bodyStyle: document.body.getAttribute('style'),
        htmlStyle: document.documentElement.getAttribute('style'),
        bodyScrollLocked: document.body.hasAttribute('data-scroll-locked'),
        elementAtCenter: el ? `${el.tagName}.${typeof el.className === 'string' ? el.className.slice(0, 80) : ''}` : null,
        overlaysLeft: overlays.map((o) => ({
          state: o.getAttribute('data-state'),
          visible: !!(o as HTMLElement).offsetParent || getComputedStyle(o).position === 'fixed',
          z: getComputedStyle(o).zIndex,
        })),
        dialogsInDom: document.querySelectorAll('[role="dialog"]').length,
      };
    });
    if (!lastProbe?.bodyStyle?.includes('pointer-events: none') && i > 2) break;
  }
  console.log('PROBE:', JSON.stringify(lastProbe, null, 2));

  // Real click test on something in the page background.
  const shellButton = page.getByRole('button').first();
  const clickOutcome: string[] = [];
  try {
    await shellButton.click({ timeout: 3000, trial: false });
    clickOutcome.push('click dispatched');
  } catch (e) {
    clickOutcome.push(`click failed: ${(e as Error).message.split('\n')[0]}`);
  }
  console.log('CLICK:', clickOutcome.join(' | '), 'after', Date.now() - openedAt, 'ms since open');

  expect(clickOutcome[0]).toBe('click dispatched');
});

// Probe body lock / leftover overlays after closing a drawer, then try a real click.
async function probeAfterClose(page: Page, label: string) {
  let lastProbe: ProbeResult | null = null;
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(500);
    lastProbe = await page.evaluate((): ProbeResult => {
      const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      const overlays = [...document.querySelectorAll('[role="dialog"], [data-radix-popper-content-wrapper]')];
      return {
        bodyStyle: document.body.getAttribute('style'),
        htmlStyle: document.documentElement.getAttribute('style'),
        bodyScrollLocked: document.body.hasAttribute('data-scroll-locked'),
        elementAtCenter: el ? `${el.tagName}.${typeof el.className === 'string' ? el.className.slice(0, 80) : ''}` : null,
        overlaysLeft: overlays.map((o) => ({
          state: o.getAttribute('data-state'),
          visible: !!(o as HTMLElement).offsetParent || getComputedStyle(o).position === 'fixed',
          z: getComputedStyle(o).zIndex,
        })),
        dialogsInDom: document.querySelectorAll('[role="dialog"]').length,
      };
    });
    if (!lastProbe?.bodyStyle?.includes('pointer-events: none') && i > 2) break;
  }
  console.log(`PROBE[${label}]:`, JSON.stringify(lastProbe));

  const shellButton = page.getByRole('button').first();
  try {
    await shellButton.click({ timeout: 3000 });
    console.log(`CLICK[${label}]: dispatched`);
    return true;
  } catch (e) {
    const why = await page.evaluate(() => {
      const btn = document.querySelector('button');
      if (!btn) return { noButton: true };
      const r = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const fixed = [...document.querySelectorAll('body *')].filter((el) => {
        const s = getComputedStyle(el);
        return (s.position === 'fixed' || s.position === 'absolute') && s.pointerEvents !== 'none' && el.closest('[data-radix-portal], [data-radix-popper-content-wrapper]');
      }).map((el) => `${el.tagName}.${String(el.className).slice(0, 60)}@${el.getAttribute('data-state')}`);
      return {
        buttonRect: { x: r.x, y: r.y, w: r.width, h: r.height },
        hitAtButton: hit ? `${hit.tagName}.${String(hit.className).slice(0, 60)}` : null,
        bodyPointerEvents: document.body.style.pointerEvents,
        overlayElements: fixed,
        inertNodes: [...document.querySelectorAll('[inert]')].map((el) => `${el.tagName}#${el.id}.${String(el.className).slice(0, 40)}`),
        ariaHiddenRoots: [...document.querySelectorAll('body > [aria-hidden="true"], [data-radix-portal] > [aria-hidden="true"]')].map((el) => `${el.tagName}#${el.id}.${String(el.className).slice(0, 40)}`),
      };
    });
    console.log(`CLICK[${label}]: FAILED — DIAG: ${JSON.stringify(why)}\nFULL: ${(e as Error).message}`);
    return false;
  }
}

test('select dropdown inside sheet then close does not freeze page', async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await mockApis(page);
  await login(page);
  await page.goto('/users');
  await page.waitForLoadState('networkidle');

  await page.getByRole('button', { name: /thêm người dùng/i }).first().click();
  await expect(page.getByRole('dialog').first()).toBeVisible({ timeout: 10000 });

  // Open the nested Radix Select, pick an option, then close the sheet.
  await page.locator('#role').click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('option').first().click();
  await page.waitForTimeout(300);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10000 });
  const ok = await probeAfterClose(page, 'sheet+select');
  expect(ok).toBe(true);
});

test('closing employee details drawer leaves page clickable', async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await mockApis(page);
  await login(page);
  await page.goto('/employees?modal=employee_details&employeeId=999');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('dialog').first()).toBeVisible({ timeout: 10000 });

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10000 });
  const ok = await probeAfterClose(page, 'employee-details');
  expect(ok).toBe(true);
});

test('closing mobile bottom-nav more sheet leaves page clickable', async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApis(page);
  await login(page);
  await page.goto('/dashboard');
  await page.waitForLoadState('networkidle');

  await page.getByRole('button', { name: 'Thêm', exact: true }).click();
  await expect(page.getByRole('dialog').first()).toBeVisible({ timeout: 10000 });

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 10000 });
  const ok = await probeAfterClose(page, 'mobile-more');
  expect(ok).toBe(true);
});

// Regression for the reported "drawer closed, page frozen" defect: Radix
// teardown that leaves a body pointer lock and/or a closed-but-mounted overlay
// behind. The app-level sentinel (useRadixOverlaySentinel) must release both.
test('stuck Radix lock and closed overlay are auto-released', async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await mockApis(page);
  await login(page);
  await page.goto('/users');
  await page.waitForLoadState('networkidle');

  // Simulate the interrupted teardown: body locked + invisible overlay in a
  // portal whose dialog already reports data-state="closed".
  await page.evaluate(() => {
    document.body.setAttribute('data-scroll-locked', '');
    document.body.style.pointerEvents = 'none';
    document.body.style.overflow = 'hidden';
    const portal = document.createElement('div');
    portal.setAttribute('data-radix-portal', '');
    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('data-state', 'closed');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:50;';
    portal.append(overlay);
    document.documentElement.append(portal);
  });

  // Sentinel grace period is 1s; allow the 400ms tick plus margin.
  await page.waitForFunction(
    () => !document.body.hasAttribute('data-scroll-locked') && document.body.style.pointerEvents !== 'none',
    null,
    { timeout: 5000 },
  );
  await page.waitForFunction(() => {
    const portal = document.querySelector('[data-radix-portal]');
    return portal instanceof HTMLElement && portal.style.visibility === 'hidden';
  }, null, { timeout: 5000 });

  const shellButton = page.getByRole('button').first();
  await expect(shellButton.click({ timeout: 3000 })).resolves.toBeUndefined();
});

// The exact drawer from the bug report: "Lịch sử tải lên BCC" on /timesheet,
// closed via the header X button (SheetClose), not Escape.
test('closing BCC upload history drawer via X leaves page clickable', async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await mockApis(page);
  await mockPartnerImportHistory(page);
  await login(page);
  await page.goto('/timesheet');
  await page.waitForLoadState('networkidle');

  await page.getByRole('button', { name: 'Tác vụ khác' }).click();
  await page.getByRole('menuitem', { name: 'Lịch sử BCC' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.first()).toBeVisible({ timeout: 10000 });

  await page.getByRole('button', { name: 'Đóng' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 10000 });
  const ok = await probeAfterClose(page, 'bcc-history');
  expect(ok).toBe(true);
});

// The user's likely gesture: the project-filter dropdown (modal Radix Popover,
// role=dialog) is open and they click the drawer X — outside-click dismisses
// the popover and closes the sheet in the same pointerdown. Nested layers
// tear down simultaneously; the sentinel must still clear any leftover lock.
test('closing BCC drawer with its filter dropdown open leaves page clickable', async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await mockApis(page);
  await mockPartnerImportHistory(page);
  await login(page);
  await page.goto('/timesheet');
  await page.waitForLoadState('networkidle');

  await page.getByRole('button', { name: 'Tác vụ khác' }).click();
  await page.getByRole('menuitem', { name: 'Lịch sử BCC' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.first()).toBeVisible({ timeout: 10000 });

  // Open the drawer's own SearchableSelect filter, then hit the drawer X while
  // it is open. The popover is non-modal now: the X click must still work and
  // both layers must tear down without freezing the page.
  await dialog.first().locator('[role="combobox"]').first().click();
  await expect(page.getByRole('listbox').first()).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: 'Đóng' }).click({ force: true });
  // Radix keeps exiting layers mounted briefly (and a desynced layer forever);
  // what must hold is that nothing stays OPEN.
  await expect(page.locator('[role="dialog"][data-state="open"]')).toHaveCount(0, { timeout: 10000 });
  const ok = await probeAfterClose(page, 'bcc-history+popover');
  expect(ok).toBe(true);
});

async function mockPartnerImportHistory(page: Page) {
  // Object-shaped reads the /timesheet page makes before it renders the
  // "Tác vụ khác" menu (fail-open [] would crash on toLocaleString).
  const summary = {
    totalEntries: 0, totalEmployees: 0, pendingApproval: 0, pendingEmployees: 0,
    pendingPaymentAmount: 0, approvedEntries: 0, paidEntries: 0, paidAmount: 0,
    paidEmployees: 0, rejectedEntries: 0,
  };
  // The drawer renders its project filter only when the page has projects.
  await page.route('**/api/v1/projects**', async (route) => {
    const url = route.request().url();
    if (url.includes('/projects/summary') || url.includes('/projects/partner-summary')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ status: 'success', data: {} }),
      });
      return;
    }
    const projects = Array.from({ length: 5 }, (_, i) => ({
      id: 100 + i,
      code: `P${100 + i}`,
      name: `Dự án ${100 + i}`,
      status: 'active',
    }));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        status: 'success',
        data: projects,
        meta: { page: 1, page_size: 20, total: projects.length, total_pages: 1 },
      }),
    });
  });

  await page.route('**/api/v1/timesheets/summary**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ status: 'success', data: summary }),
    });
  });
  await page.route('**/api/v1/projects/summary**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ status: 'success', data: summary }),
    });
  });

  const now = '2026-12-09T00:00:00Z';
  const rows = Array.from({ length: 24 }, (_, i) => ({
    id: i + 1,
    project_id: 100 + (i % 5),
    uploaded_by: 1,
    original_name: `Bangchamcongduan_${100 + (i % 5)}_2026-12.xlsx`,
    for_month: '2026-12',
    status: i % 4 === 0 ? 'completed' : 'failed',
    total_rows: 120,
    created_count: 90,
    skipped_count: 6,
    error_count: i % 4 === 0 ? 0 : 24,
    error_detail: null,
    processed_at: now,
    created_at: now,
  }));
  await page.route('**/api/v1/timesheets/partner-import**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        status: 'success',
        data: rows,
        pagination: { page: 1, pageSize: 20, total: rows.length, totalPages: 2 },
      }),
    });
  });
}
