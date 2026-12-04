/**
 * Pro that CinCin staff gave a player without payment (the admin dashboard's "comp Pro"): the API
 * answers status "comped", with currentPeriodEnd as the day it ends. There is no billing to manage
 * and nothing to cancel, so the screens say when it ends and offer neither.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

const ENDS = '2027-01-15T10:00:00.000Z';
const COMPED = {
  tier: 'PRO', status: 'comped', plan: null, currentPeriodEnd: ENDS,
  trialUsed: false, trialEligible: true, trialEndsAt: null, isActive: true, emailVerified: true,
};

test('the Subscription screen says Pro is complimentary until it ends, with no billing or cancel', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/subscription/status', (route) => route.fulfill({ json: COMPED }));

  await page.goto('/subscription');

  await expect(page.getByText('Pro (complimentary) — Active')).toBeVisible();
  await expect(page.getByText(`Access until ${new Date(ENDS).toLocaleDateString('en-US')}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage Billing' })).toHaveCount(0);
  await expect(page.getByText('Cancel subscription')).toHaveCount(0);
});

test('Settings shows the complimentary plan and when it ends, with no subscription to manage', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/subscription/status', (route) => route.fulfill({ json: COMPED }));

  await page.goto('/settings');

  await expect(page.getByText('Pro (complimentary)')).toBeVisible();
  await expect(page.getByText('Pro until')).toBeVisible();
  await expect(page.getByText('Manage subscription')).toHaveCount(0);
});
