import { test, expect } from '@playwright/test';

/**
 * AUTOMATED BROWSER ACCEPTANCE - live client dashboard (isolated emulator account).
 * Requires: Auth + Firestore emulators on 9099/8089 and the frontend built
 * with VITE_USE_EMULATORS=1 (run via scripts/e2e-dashboard.mjs).
 *
 * Covers: simplified authenticated header, compact status strip, four live
 * widgets, ?view= URL sync + back/forward, single Support/Help trigger,
 * EN/FR/ES labels, mobile drawer focus trap, and profile-menu logout.
 */

const AUTH_HOST = 'http://127.0.0.1:9099';

async function signUpOnEmulator(email: string, password: string) {
  const res = await fetch(
    `${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const data = await res.json();
  if (!res.ok && !(data.error && data.error.message === 'EMAIL_EXISTS')) {
    throw new Error(`signup failed: ${JSON.stringify(data)}`);
  }
}

test.describe('Resumora live client dashboard (isolated emulator account)', () => {
  test('login -> live widgets -> views -> i18n -> mobile drawer -> logout', async ({ page }) => {
    const email = `e2e_${Date.now()}@test.resumora`;
    const password = 'TestPass123!';
    await signUpOnEmulator(email, password);

    await page.goto('/login');
    await page.locator('input[type="email"], input[name="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page
      .getByRole('button', { name: /sign in|log in|connexion|iniciar/i })
      .first()
      .click();

    await expect(page.locator('.rm-dashboard')).toBeVisible({ timeout: 30000 });

    // Simplified authenticated header: brand + language switcher + plan pill + profile menu only.
    const header = page.locator('.site-header');
    await expect(header).toHaveClass(/site-header--auth/);
    await expect(header.locator('.site-plan-pill')).toBeVisible();
    await expect(header.locator('.lang-btn')).toHaveCount(3);
    await expect(header.locator('nav')).toHaveCount(0);
    await expect(header.locator('.header-actions')).toHaveCount(0);
    await expect(header.locator('.site-profile__trigger')).toBeVisible();

    // Old workspace cards and dashboard billing action row are gone.
    await expect(page.locator('.service-card')).toHaveCount(0);
    await expect(page.locator('.rm-grid')).toHaveCount(0);
    await expect(page.locator('.rm-actions')).toHaveCount(0);

    // Compact status strip: four live data points.
    await expect(page.locator('.rm-status__item')).toHaveCount(4);
    for (const label of ['Current Plan', 'Payment', 'Free Edits', 'Downloads Remaining']) {
      await expect(page.locator('.rm-status', { hasText: label })).toBeVisible();
    }
    await expect(page.locator('.rm-status .rm-skeleton')).toHaveCount(0, { timeout: 20000 });

    // Four live widgets with real data/state and one contextual action each.
    await expect(page.locator('.rm-widget')).toHaveCount(4);
    for (const title of [
      'Resume & Downloads',
      'Job Application Assistant',
      'Career Coach',
      'Account & Billing',
    ]) {
      await expect(page.locator('.rm-widget', { hasText: title })).toBeVisible();
    }
    await expect(page.locator('.rm-widget__skeleton')).toHaveCount(0, { timeout: 20000 });
    await expect(page.locator('[data-widget="resume"] .rm-widget__action')).toBeVisible();
    await expect(page.locator('[data-widget="job"] .rm-widget__action')).toBeVisible();
    await expect(page.locator('[data-widget="career"] .rm-widget__action')).toBeVisible();
    await expect(page.locator('[data-widget="account"] .rm-widget__action')).toBeVisible();
    await page.screenshot({ path: 'tests/artifacts/dashboard-en.png', fullPage: true });

    // Widget action -> ?view= resume + active sidebar + workspace content.
    await page.locator('[data-widget="resume"] .rm-widget__action').click();
    await expect(page).toHaveURL(/view=resume/);
    await expect(page.locator('.rm-sidebar__item[data-view="resume"]')).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(page.locator('.account-card h2').filter({ hasText: 'My Resume' })).toBeVisible();
    await expect(page.locator('.account-card', { hasText: 'Edit My Resume' })).toBeVisible();

    // Browser back returns to the dashboard (URL sync preserved).
    await page.goBack();
    await expect(page).not.toHaveURL(/view=resume/);
    await expect(page.locator('.rm-widgets')).toBeVisible();

    // Job widget -> workspace; sidebar -> Career Coach.
    await page.locator('[data-widget="job"] .rm-widget__action').click();
    await expect(page).toHaveURL(/view=job/);
    await expect(page.locator('.rm-sidebar__item[data-view="job"]')).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(page.locator('.account-card h2')).toContainText('Job Application Assistant');

    await page.locator('.rm-sidebar__item[data-view="career"]').click();
    await expect(page).toHaveURL(/view=career/);
    await expect(page.locator('.account-card h2')).toContainText('Career Coach');

    // Account & Billing widget -> canonical Billing & Receipts workspace section.
    await page.locator('.rm-sidebar__item[data-view="dashboard"]').click();
    await expect(page.locator('.rm-widgets')).toBeVisible();
    await page.locator('[data-widget="account"] .rm-widget__action').click();
    await expect(page).toHaveURL(/view=billing/);
    await expect(page.locator('.account-card h2')).toContainText('My Account');
    await expect(page.locator('#rm-payments')).toHaveAttribute('open', '');

    // One floating Support/Help trigger; old harness bubble is gone.
    await expect(page.locator('.client-harness-root')).toHaveCount(0);
    await expect(page.locator('.client-chat__fab')).toHaveCount(1);
    await page.locator('.client-chat__fab').click();
    await expect(page.locator('#client-support-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#client-support-panel')).toHaveCount(0);

    // Language switching via the header keeps the account dashboard mounted.
    await page.locator('.rm-sidebar__item[data-view="dashboard"]').click();
    await expect(page.locator('.rm-widgets')).toBeVisible();

    await header.locator('.lang-btn', { hasText: /Français/i }).click();
    await expect(page).toHaveURL(/\/fr\/account/);
    await expect(page.locator('.rm-widget', { hasText: 'CV et téléchargements' })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.locator('.rm-sidebar__item[data-view="resume"]')).toContainText('Mon CV');
    await page.screenshot({ path: 'tests/artifacts/dashboard-fr.png', fullPage: true });

    await page.locator('.site-header .lang-btn', { hasText: /Español/i }).click();
    await expect(page).toHaveURL(/\/es\/account/);
    await expect(page.locator('.rm-widget', { hasText: 'Currículum y descargas' })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.locator('.rm-sidebar__item[data-view="resume"]')).toContainText(
      'Mi currículum'
    );
    await page.screenshot({ path: 'tests/artifacts/dashboard-es.png', fullPage: true });

    await page.locator('.site-header .lang-btn', { hasText: /English/i }).click();
    await expect(page.locator('.rm-widget', { hasText: 'Resume & Downloads' })).toBeVisible({
      timeout: 30000,
    });

    // Mobile: no horizontal overflow, drawer focus trap + Escape restores trigger focus.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.rm-mobile-menu')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.locator('.rm-mobile-menu').click();
    await expect(page.locator('#rm-sidebar')).toHaveClass(/is-open/);
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => {
        const aside = document.getElementById('rm-sidebar');
        return !!aside && !!document.activeElement && aside.contains(document.activeElement);
      });
      expect(inside).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#rm-sidebar')).not.toHaveClass(/is-open/);
    await expect(page.locator('.rm-mobile-menu')).toBeFocused();
    await page.screenshot({ path: 'tests/artifacts/dashboard-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });

    // Profile menu logout returns to the public state.
    await page.locator('.site-profile__trigger').click();
    await expect(page.locator('#site-profile-menu')).toBeVisible();
    await page.locator('#site-profile-menu button[role="menuitem"]').click();
    await expect(page.locator('.site-header a.nav-login')).toBeVisible({ timeout: 20000 });
  });
});
