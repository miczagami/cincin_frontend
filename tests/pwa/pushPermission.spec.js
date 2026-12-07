/**
 * When the app asks for the phone's permission to send notifications (frontend #73, decision 4 A
 * in #28): when the player taps Next on the notifications step of onboarding, and only if a switch
 * sent by push is on. Never as a screen loads, so the prompt always comes with its reason.
 *
 * Runs against the production build: push needs its Firebase config, which only that build has.
 */
import { test, expect } from '@playwright/test';
import { signIn } from '../e2e/helpers';

const PUSH_SWITCHES = [
  'Game invites', 'Cellar Club activity', 'Season reminders', 'Palate Profile updates', 'Weekly digest',
  'Offers and new features by notification',
];

/**
 * The seeded host on the notifications step of onboarding, with the browser's prompt counted (and
 * answered "Don't allow") and their choices kept from the API, so other tests find them unchanged.
 */
async function notificationsStep(browser) {
  const page = await signIn(browser, 'host@test.com');
  await page.addInitScript(() => {
    window.prompts = 0;
    Notification.requestPermission = async () => { window.prompts += 1; return 'denied'; };
  });
  await page.route('**/api/users/me/notifications', (route) => route.fulfill({ json: {} }));
  await page.goto('/auth/notifications');
  await expect(page.getByRole('switch', { name: 'Game invites' })).toBeVisible();
  return page;
}

const prompts = (page) => page.evaluate(() => window.prompts);

/** Set the switch named `name` on or off. */
async function setSwitch(page, name, on) {
  const toggle = page.getByRole('switch', { name });
  if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', String(on));
}

test('the notifications step asks nothing as it loads', async ({ browser }) => {
  const page = await notificationsStep(browser);
  await page.waitForLoadState('networkidle');

  expect(await prompts(page)).toBe(0);
});

test('Next with a push switch on asks for the permission, once', async ({ browser }) => {
  const page = await notificationsStep(browser);
  await setSwitch(page, 'Game invites', true);

  await page.getByRole('button', { name: 'Next' }).click();

  await expect(page).not.toHaveURL(/\/auth/);
  expect(await prompts(page)).toBe(1);
});

test('Next with every push switch off asks nothing, even with offers by email on', async ({ browser }) => {
  const page = await notificationsStep(browser);
  for (const name of PUSH_SWITCHES) await setSwitch(page, name, false);
  await setSwitch(page, 'Offers and new features by email', true);

  await page.getByRole('button', { name: 'Next' }).click();

  await expect(page).not.toHaveURL(/\/auth/);
  expect(await prompts(page)).toBe(0);
});

test('Skip asks nothing', async ({ browser }) => {
  const page = await notificationsStep(browser);

  await page.getByRole('button', { name: 'Skip for now' }).click();

  await expect(page).not.toHaveURL(/\/auth/);
  expect(await prompts(page)).toBe(0);
});
