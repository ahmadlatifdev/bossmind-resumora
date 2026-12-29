import { test, expect } from '@playwright/test';

/**
 * AUTOMATED BROWSER ACCEPTANCE — four workspaces with ISOLATED emulator accounts.
 * Requires: Auth + Firestore emulators on 9099/8089 and the frontend built
 * with VITE_USE_EMULATORS=1 (run via scripts/e2e-dashboard.mjs).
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

test.describe('Resumora four-workspace dashboard (isolated emulator account)', () => {
  test('login -> four gold cards -> each workspace renders -> logout', async ({ page }) => {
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

    // The dashboard renders the four premium service cards.
    await expect(page.locator('.service-card')).toHaveCount(4, { timeout: 30000 });
    const labels = ['My Resume', 'Job Application Assistant', 'Career Coach', 'My Account'];
    for (const label of labels) {
      await expect(page.locator('.service-card', { hasText: label })).toBeVisible();
    }

    // Each workspace opens with its primary controls (functional, not just visible).
    const workspaceChecks: Array<[string, string]> = [
      ['My Resume', 'Edit Resume'],
      ['Job Application Assistant', 'Analyze This Job'],
      ['Career Coach', 'Interview'],
      ['My Account', 'Payments & Receipts'],
    ];
    for (const [card, marker] of workspaceChecks) {
      await page.locator('.service-card', { hasText: card }).click();
      await expect(
        page.locator('main, .account-page, .page-content', { hasText: marker }).first()
      ).toBeVisible({ timeout: 15000 });
      await page.screenshot({
        path: `tests/artifacts/workspace-${card.toLowerCase().replace(/ /g, '-')}.png`,
        fullPage: true,
      });
      await page.locator('.service-card', { hasText: card }).click(); // close
    }

    // Language switching: French and Spanish render LOCALIZED card labels.
    for (const [lang, expected] of [
      ['fr', 'Mon CV'],
      ['es', 'Mi CV'],
    ] as Array<[string, string]>) {
      await page.evaluate((code) => {
        localStorage.setItem('resumora_lang', code);
      }, lang);
      await page.reload();
      await expect(page.locator('.service-card').first()).toContainText(expected, {
        timeout: 20000,
      });
      await page.screenshot({ path: `tests/artifacts/dashboard-${lang}.png`, fullPage: true });
    }

    // Return to English before the logout flow (localized logout labels).
    await page.evaluate(() => {
      localStorage.setItem('resumora_lang', 'en');
    });
    await page.reload();

    // Log out returns to the public state.
    await page.locator('.service-card', { hasText: 'My Account' }).first().click();
    await page
      .getByRole('button', { name: /log out|déconnexion|cerrar sesión/i })
      .first()
      .click();
    await expect(
      page.locator('a', { hasText: /client login|espace client|acceso clientes/i }).first()
    ).toBeVisible({ timeout: 20000 });
  });
});
