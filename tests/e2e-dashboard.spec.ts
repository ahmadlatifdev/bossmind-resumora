import { test, expect } from '@playwright/test';

/**
 * AUTOMATED BROWSER ACCEPTANCE - live client dashboard (isolated emulator account).
 * Requires: Auth + Firestore emulators on 9099/8089 and the frontend built
 * with VITE_USE_EMULATORS=1 (run via scripts/e2e-dashboard.mjs).
 *
 * Covers: signed-in dashboard chrome (no public footer), compact status strip,
 * four live widgets on the dashboard overview only, dedicated workspace panels
 * for ?view= without stacked widgets, Career Coach target-role validation plus
 * loading/success/error states, single canonical actions, EN/FR/ES labels,
 * mobile drawer focus trap, and profile-menu logout.
 */

const AUTH_HOST = 'http://127.0.0.1:9099';
const FIRESTORE_HOST = 'http://127.0.0.1:8089';

async function signUpOnEmulator(email: string, password: string): Promise<string> {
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
  if (!data.localId) throw new Error(`signup did not return a uid: ${JSON.stringify(data)}`);
  return String(data.localId);
}

async function seedBusinessUser(uid: string) {
  const body = JSON.stringify({
    fields: {
      planId: { stringValue: 'professional' },
      paid: { booleanValue: true },
      paymentStatus: { stringValue: 'paid' },
      hasActiveSubscription: { booleanValue: true },
    },
  });
  const projects = ['resumora-live', 'demo-resumora'];
  let lastError = '';
  for (const project of projects) {
    const res = await fetch(
      `${FIRESTORE_HOST}/v1/projects/${project}/databases/(default)/documents/users/${uid}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body,
      }
    );
    if (res.ok) return;
    lastError = `${res.status} ${await res.text().catch(() => '')}`;
  }
  throw new Error(`failed to seed Firestore user doc: ${lastError}`);
}

test.describe('Resumora live client dashboard (isolated emulator account)', () => {
  test('paid client dashboard: overview only -> workspaces -> career coach -> i18n -> mobile -> logout', async ({
    page,
  }) => {
    const email = `e2e_${Date.now()}@test.resumora`;
    const password = 'TestPass123!';
    const uid = await signUpOnEmulator(email, password);
    await seedBusinessUser(uid);

    const careerCalls: Array<{
      action?: string;
      inputs?: { targetRole?: string };
      lang?: string;
    }> = [];
    let careerMode: 'success' | 'error' = 'success';

    await page.route('**/api/refund-preview**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ refund_cents: 0 }),
      });
    });
    await page.route('**/api/refunds**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ refunds: [], payments: [] }),
      });
    });
    await page.route('**/api/career-services', async (route) => {
      const payload = route.request().postDataJSON() || {};
      careerCalls.push(payload);
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (careerMode === 'error') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Simulated career service failure' }),
        });
        return;
      }
      const action = String(payload.action || '');
      const role = String(payload.inputs?.targetRole || '');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          code: 'OK',
          source: 'fallback',
          action,
          sections: [{ title: `Prepared for ${role}`, lines: [`${action} ready`] }],
        }),
      });
    });

    await page.goto('/login');
    await page.locator('input[type="email"], input[name="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page
      .getByRole('button', { name: /sign in|log in|connexion|iniciar/i })
      .first()
      .click();

    await expect(page.locator('.rm-dashboard')).toBeVisible({ timeout: 30000 });

    // Signed-in dashboard must not render the public footer.
    await expect(page.locator('.site-footer')).toHaveCount(0);

    // Simplified authenticated header: brand + language switcher + profile menu only (no plan pill).
    const header = page.locator('.site-header');
    await expect(header).toHaveClass(/site-header--auth/);
    await expect(header.locator('.site-plan-pill')).toHaveCount(0);
    await expect(header.locator('.lang-btn')).toHaveCount(3);
    await expect(header.locator('nav')).toHaveCount(0);
    await expect(header.locator('.header-actions')).toHaveCount(0);
    await expect(header.locator('.site-profile__trigger')).toBeVisible();

    // Old workspace cards and dashboard billing action row are gone.
    await expect(page.locator('.service-card')).toHaveCount(0);
    await expect(page.locator('.rm-grid')).toHaveCount(0);
    await expect(page.locator('.rm-actions')).toHaveCount(0);

    // Dashboard overview only: status strip + four live widgets.
    await expect(page.locator('.rm')).toHaveCount(1);
    await expect(page.locator('.rm-status__item')).toHaveCount(4);
    for (const label of ['Current Plan', 'Payment', 'Free Edits', 'Downloads Remaining']) {
      await expect(page.locator('.rm-status', { hasText: label })).toBeVisible();
    }
    await expect(page.locator('.rm-status .rm-skeleton')).toHaveCount(0, { timeout: 20000 });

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

    // Payment status shows only "Paid" (no repeated price; $ is only in Current Plan).
    const paymentItem = page.locator('.rm-status__item').filter({ hasText: 'Payment' });
    await expect(paymentItem).toContainText('Paid');
    await expect(paymentItem.locator('.rm-status__sub')).toHaveCount(0);

    // Widgets are whole-card links (no inner CTA), each with one canonical destination.
    await expect(page.locator('.rm-widget__action')).toHaveCount(0);
    await expect(page.locator('a.rm-widget[data-widget="resume"]')).toHaveAttribute(
      'href',
      /view=resume/
    );
    await expect(page.locator('a.rm-widget[data-widget="job"]')).toHaveAttribute(
      'href',
      /view=job/
    );
    await expect(page.locator('a.rm-widget[data-widget="career"]')).toHaveAttribute(
      'href',
      /view=career/
    );
    await expect(page.locator('a.rm-widget[data-widget="account"]')).toHaveAttribute(
      'href',
      /view=billing/
    );

    // Resume card: unique subtitle, no duplicate downloads/edits allowance rows.
    await expect(page.locator('[data-widget="resume"]')).toContainText(
      'Resume status & last updated'
    );
    await expect(page.locator('[data-widget="resume"]')).not.toContainText('Downloads Remaining');
    await expect(page.locator('[data-widget="resume"]')).not.toContainText('Free Edits');

    // Career card: no duplicated "Generate Interview Questions" next-step label.
    await expect(page.locator('[data-widget="career"]')).not.toContainText(
      'Generate Interview Questions'
    );
    await expect(page.locator('[data-widget="career"]')).toContainText('Target role not set yet');

    // Account & Billing card: unique summary, no duplicate billing CTA / status rows.
    await expect(page.locator('[data-widget="account"] .rm-widget__metrics')).toHaveCount(0);
    await expect(page.locator('[data-widget="account"]')).toContainText(
      'Receipts and payment history'
    );
    await expect(
      page.locator('.rm-main').getByRole('button', { name: 'Billing & Receipts' })
    ).toHaveCount(0);
    await page.screenshot({ path: 'tests/artifacts/dashboard-en.png', fullPage: true });

    // Whole-card link -> ?view=resume: dedicated module, no stacked overview widgets.
    await page.locator('a.rm-widget[data-widget="resume"]').click();
    await expect(page).toHaveURL(/view=resume/);
    await expect(page.locator('.rm-sidebar__item[data-view="resume"]')).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(page.locator('.rm-widgets')).toHaveCount(0);
    await expect(page.locator('.rm-status')).toHaveCount(0);
    await expect(page.locator('.rm')).toHaveCount(0);
    await expect(page.locator('.site-footer')).toHaveCount(0);
    await expect(page.locator('.account-card h2').filter({ hasText: 'My Resume' })).toBeVisible();
    await expect(page.locator('.account-card', { hasText: 'Edit My Resume' })).toBeVisible();

    // Browser back returns to the dashboard overview (URL sync preserved).
    await page.goBack();
    await expect(page).not.toHaveURL(/view=resume/);
    await expect(page.locator('.rm-widgets')).toBeVisible();
    await expect(page.locator('.rm-status__item')).toHaveCount(4);

    // Whole-card link -> dedicated workspace without widget/status stacking.
    await page.locator('a.rm-widget[data-widget="job"]').click();
    await expect(page).toHaveURL(/view=job/);
    await expect(page.locator('.rm-sidebar__item[data-view="job"]')).toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(page.locator('.rm-widgets')).toHaveCount(0);
    await expect(page.locator('.rm-status')).toHaveCount(0);
    await expect(page.locator('.site-footer')).toHaveCount(0);
    await expect(page.locator('.account-card h2')).toContainText('Job Application Assistant');

    // Sidebar -> Career Coach: single dedicated panel only.
    await page.locator('.rm-sidebar__item[data-view="career"]').click();
    await expect(page).toHaveURL(/view=career/);
    await expect(page.locator('.rm-widgets')).toHaveCount(0);
    await expect(page.locator('.rm-status')).toHaveCount(0);
    await expect(page.locator('.rm')).toHaveCount(0);
    await expect(page.locator('.site-footer')).toHaveCount(0);
    await expect(page.locator('.account-card h2')).toHaveCount(1);
    await expect(page.locator('.account-card h2')).toContainText('Career Coach');
    await expect(page.getByRole('button', { name: 'Generate Interview Questions' })).toHaveCount(1);
    for (const tab of ['Interview', 'Career Plan', 'Job Search']) {
      await expect(page.locator('.mode-tabs [role="tab"]', { hasText: tab })).toBeVisible();
    }

    // Missing target role: inline validation, focus, no API call, no job-match error leak.
    const roleInput = page.locator('#rm-career-role');
    await expect(roleInput).toBeVisible();
    await page.getByRole('button', { name: 'Generate Interview Questions' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Enter your target role before running a Career Coach action.'
    );
    await expect(roleInput).toBeFocused();
    await expect(roleInput).toHaveAttribute('aria-invalid', 'true');
    expect(careerCalls.length).toBe(0);
    await expect(page.locator('body')).not.toContainText('Job analysis failed');

    // Valid target role: loading -> success, reactive localStorage activity, no reload.
    const targetRole = 'Senior Product Manager';
    await roleInput.fill(targetRole);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Generate Interview Questions' }).click();
    await expect(
      page.locator('.account-card [role="status"]', {
        hasText: 'Preparing your coaching guidance…',
      })
    ).toBeVisible();
    await expect(page.locator('.job-match-results')).toContainText(`Prepared for ${targetRole}`);
    await expect(page.locator('.job-match-results')).toContainText('interview_questions ready');
    expect(careerCalls.length).toBe(1);
    expect(careerCalls[0].action).toBe('interview_questions');
    expect(careerCalls[0].inputs?.targetRole).toBe(targetRole);
    const activity = await page.evaluate((key) => {
      return JSON.parse(window.localStorage.getItem(key) || 'null');
    }, `resumora_client_activity_v1:${uid}`);
    expect(activity?.targetRole).toBe(targetRole);
    expect(activity?.interviewActions).toContain('interview_questions');

    // Error state: localized Career Coach error (never the job-analysis message).
    careerMode = 'error';
    await page.getByRole('button', { name: 'Generate Interview Answers' }).click();
    await expect(
      page.locator('.account-card [role="status"]', {
        hasText: 'Preparing your coaching guidance…',
      })
    ).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(
      'Career Coach could not complete that request. Please try again.'
    );
    await expect(page.locator('body')).not.toContainText('Job analysis failed');
    expect(careerCalls.length).toBe(2);

    // Tabs remain functional and share the single target-role field.
    careerMode = 'success';
    await page.locator('.mode-tabs [role="tab"]', { hasText: 'Career Plan' }).click();
    await expect(
      page.locator('.mode-tabs [role="tab"]', { hasText: 'Career Plan' })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#rm-career-role')).toHaveValue(targetRole);
    await page.getByRole('button', { name: 'Build My Career Strategy' }).click();
    await expect(page.locator('.job-match-results')).toContainText('career_strategy ready');
    expect(careerCalls[2].action).toBe('career_strategy');
    expect(careerCalls[2].inputs?.targetRole).toBe(targetRole);

    await page.locator('.mode-tabs [role="tab"]', { hasText: 'Job Search' }).click();
    await expect(
      page.locator('.mode-tabs [role="tab"]', { hasText: 'Job Search' })
    ).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Optimize My LinkedIn Profile' }).click();
    await expect(page.locator('.job-match-results')).toContainText('linkedin_optimization ready');
    expect(careerCalls[3].action).toBe('linkedin_optimization');

    // Dashboard reacts to saved activity without a reload.
    await page.locator('.rm-sidebar__item[data-view="dashboard"]').click();
    await expect(page.locator('.rm-widgets')).toBeVisible();
    const careerWidget = page.locator('[data-widget="career"]');
    await expect(careerWidget).toContainText('1/4');
    await expect(careerWidget).toContainText(targetRole);
    await expect(careerWidget).toContainText('Optimize My LinkedIn Profile');

    // Whole-card Account & Billing link -> billing workspace with payments open.
    await page.locator('a.rm-widget[data-widget="account"]').click();
    await expect(page).toHaveURL(/view=billing/);
    await expect(page.locator('.rm-widgets')).toHaveCount(0);
    await expect(page.locator('.site-footer')).toHaveCount(0);
    await expect(page.locator('.account-card h2')).toContainText('My Account');
    await expect(page.locator('#rm-payments')).toHaveAttribute('open', '');

    // Support is a single canonical sidebar entry that opens the unified dialog; no floating FAB.
    await expect(page.locator('.client-harness-root')).toHaveCount(0);
    await expect(page.locator('.client-chat__fab')).toHaveCount(0);
    await page.locator('.rm-sidebar__item[data-view="support"]').click();
    await expect(page.locator('#client-support-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#client-support-panel')).toHaveCount(0);

    // Language switching via the header keeps the account dashboard mounted, footer stays hidden.
    await page.locator('.rm-sidebar__item[data-view="dashboard"]').click();
    await expect(page.locator('.rm-widgets')).toBeVisible();

    await header.locator('.lang-btn', { hasText: /Français/i }).click();
    await expect(page).toHaveURL(/\/fr\/account/);
    await expect(page.locator('.rm-widget', { hasText: 'CV et téléchargements' })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.locator('.site-footer')).toHaveCount(0);
    await expect(page.locator('.rm-sidebar__item[data-view="resume"]')).toContainText('Mon CV');
    await page.screenshot({ path: 'tests/artifacts/dashboard-fr.png', fullPage: true });

    await page.locator('.site-header .lang-btn', { hasText: /Español/i }).click();
    await expect(page).toHaveURL(/\/es\/account/);
    await expect(page.locator('.rm-widget', { hasText: 'Currículum y descargas' })).toBeVisible({
      timeout: 30000,
    });
    await expect(page.locator('.site-footer')).toHaveCount(0);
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
    await expect(page.locator('.site-footer')).toHaveCount(0);
    await page.screenshot({ path: 'tests/artifacts/dashboard-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });

    // Profile menu logout returns to the public state.
    await page.locator('.site-profile__trigger').click();
    await expect(page.locator('#site-profile-menu')).toBeVisible();
    await page.locator('#site-profile-menu button[role="menuitem"]').click();
    await expect(page.locator('.site-header a.nav-login')).toBeVisible({ timeout: 20000 });

    // Public pages still own the global footer (not removed globally).
    await page.goto('/');
    await expect(page.locator('.site-footer')).toHaveCount(1);
    await expect(page.locator('.site-footer')).toBeVisible();
  });
});
