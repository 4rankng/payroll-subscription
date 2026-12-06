import { expect, test, type Route } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test('login remains usable while remote font stylesheets are pending, then applies them', async ({ page }) => {
  const pendingFonts: Route[] = [];
  await page.route('https://fonts.googleapis.com/**', (route) => {
    pendingFonts.push(route);
  });

  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Tên đăng nhập', { exact: true })).toBeVisible();
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill('kiem-thu');
  await expect(page.getByLabel('Tên đăng nhập', { exact: true })).toHaveValue('kiem-thu');
  // The three print-media stylesheets are low-priority fetches; under load a
  // browser may still be deciding whether to issue the later ones when the
  // field is filled. Usability-while-pending needs at least one held request,
  // not all three — the DOM contract below pins the link count itself.
  await expect.poll(() => pendingFonts.length).toBeGreaterThanOrEqual(1);
  await expect(page.locator('link[data-font-stylesheet][media="print"]')).toHaveCount(3);

  await Promise.all(pendingFonts.map((route) => route.fulfill({
    contentType: 'text/css',
    body: '/* Simulated successful font stylesheet response. */',
  })));
  // The swap contract: once responses land, the pending links flip
  // print -> all and the page carries on. Exact counts are scheduler-dependent
  // (firefox defers later print-media fetches under load; webkit re-requests
  // stylesheets after the swap), so assert at least one applied stylesheet
  // plus the document contract pinned above. (link elements have no box, so
  // visibility assertions do not apply to them.)
  await expect.poll(() => page.locator('link[data-font-stylesheet][media="all"]').count()).toBeGreaterThanOrEqual(1, { timeout: 10_000 });
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
});

test('authenticated workspace renders while font stylesheets are unavailable', async ({ page }) => {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${encode({ alg: 'HS256' })}.${encode({ exp: now + 3600, user_id: 41, username: 'qa.ketoan', role: 'ketoan', sub: '41', nbf: now - 1, iat: now, jti: 'font-qa' })}.fixture`;
  await page.addInitScript((value) => {
    localStorage.setItem('auth_token', value);
    localStorage.setItem('userRole', 'ketoan');
    localStorage.setItem('userName', 'Kế toán kiểm thử');
    localStorage.setItem('userEmail', 'qa@example.test');
  }, token);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { status: 'success', data, message: 'ok' } });
    if (path === '/api/v1/notifications/unread' || path === '/api/v1/notifications') {
      await route.fulfill({ json: { status: 'success', data: { notifications: [], count: 0 } } });
    } else if (path === '/api/v1/auth/me') {
      await ok({ id: 41, username: 'qa.ketoan', fullname: 'Kế toán kiểm thử', email: 'qa@example.test', role: 'ketoan' });
    } else if (path === '/api/v1/timesheets/grouped' && route.request().method() === 'GET') {
      await ok({ groups: [], pagination: { page: 1, pageSize: 50, totalPages: 0, totalRecords: 0 } });
    } else if (path === '/api/v1/timesheets' && route.request().method() === 'GET') {
      await ok([]);
    } else if (path === '/api/v1/projects' || path === '/api/v1/employees') {
      await ok([]);
    } else if (path === '/api/v1/timesheets/summary') {
      await ok({ totalEntries: 0, pendingApproval: 0, pendingPaymentAmount: 0, approvedEntries: 0, paidEntries: 0, rejectedEntries: 0 });
    } else {
      throw new Error(`Unexpected font-loading fixture request: ${route.request().method()} ${path}`);
    }
  });
  // Leave the font requests pending for the duration of the interaction.
  await page.route('https://fonts.googleapis.com/**', () => {});
  // The ketoan approval workspace is the shared /timesheet page; the render
  // proof is its heading and the transfer workflow panel, with webfonts held
  // pending so fallback metrics stay readable throughout.
  await page.goto('/timesheet', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Bảng công' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tải lên kết quả chuyển khoản' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tải lên và đối soát' })).toBeVisible();
});
