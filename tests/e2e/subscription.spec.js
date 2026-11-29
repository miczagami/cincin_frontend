/**
 * The Subscription screen: what it tells the player as they subscribe, manage billing, cancel or
 * reactivate, and when Stripe returns them to the app (#53). The backend runs without Stripe here,
 * so checkout is its mock checkout, which makes the player Pro at once.
 */
import { test, expect } from '@playwright/test';
import { signIn, signUp, api, toast, emailedLink, currentUserId } from './helpers';

test.skip(!process.env.BACKEND_LOG, 'set BACKEND_LOG to the backend output file: these players verify their email from its link');

/** A newly signed-up player who has verified their email, as subscribing needs. */
async function newVerifiedPlayer(page, name) {
  await signUp(page, { name, email: `${name.replace(/\W/g, '').toLowerCase()}${Date.now()}@test.com` });
  await page.getByText('[Dev] Skip verification').click();
  await expect(page).toHaveURL(/\/auth\/notifications/);
  await page.goto(await emailedLink(await currentUserId(page), '/auth/verify-email'));
  await expect(page.getByText('Email verified')).toBeVisible();
}

/** A newly signed-up Pro player, subscribed through the backend's mock checkout. */
async function newProPlayer(page, name) {
  await newVerifiedPlayer(page, name);
  await api(page, 'POST', '/subscription/checkout', { plan: 'monthly' });
}

/** Keep the browser on this screen when it leaves for `urlPattern`, and resolve once it tries to. */
function holdNavigationTo(page, urlPattern) {
  page.route(urlPattern, (route) => route.fulfill({ status: 204 })); // a browser stays put on a 204
  return page.waitForRequest(urlPattern);
}

/**
 * The screen has had time to show a toast after the call it was waiting on. A toast that should not
 * show is then counted once, not waited on: it leaves by itself, so waiting would always see it gone.
 */
const settle = (page) => page.waitForTimeout(500);

test('starting checkout says it is redirecting, with no error', async ({ page }) => {
  await newVerifiedPlayer(page, 'Checkout Player');
  await page.goto('/subscription');
  const leaving = holdNavigationTo(page, '**/subscription/success*');

  await page.getByRole('button', { name: /Start 7-Day Free Trial|Subscribe/ }).click();

  await leaving;
  await settle(page);
  await expect(toast(page, 'Redirecting to checkout…')).toHaveCount(1);
  expect(await toast(page, 'Could not start checkout').count()).toBe(0);
});

test('opening the billing portal says so, with no error', async ({ page }) => {
  await newProPlayer(page, 'Portal Player');
  // The portal's answer as it is with Stripe set up (the mock backend refuses, see #53)
  await page.route('**/api/subscription/portal', (route) => route.fulfill({ json: { url: '/settings' } }));
  await page.goto('/subscription');
  const leaving = holdNavigationTo(page, '**/settings');

  await page.getByRole('button', { name: 'Manage Billing' }).click();

  await leaving;
  await settle(page);
  await expect(toast(page, 'Opening billing portal…')).toHaveCount(1);
  expect(await toast(page, 'Could not open billing portal').count()).toBe(0);
});

test('a billing portal the server refuses shows its reason', async ({ page }) => {
  await newProPlayer(page, 'Refused Portal Player');
  await page.route('**/api/subscription/portal', (route) => route.fulfill({ status: 400, json: { error: 'No active subscription to manage.' } }));
  await page.goto('/subscription');

  await page.getByRole('button', { name: 'Manage Billing' }).click();

  await expect(toast(page, 'No active subscription to manage.')).toHaveCount(1);
});

test('cancelling says Pro lasts to the end of the period, with no error', async ({ page }) => {
  await newProPlayer(page, 'Cancelling Player');
  await page.goto('/subscription');

  await page.getByText('Cancel subscription', { exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  await expect(toast(page, 'Subscription cancelled.')).toHaveCount(1);
  await settle(page);
  expect(await toast(page, 'Could not cancel').count()).toBe(0);
});

test('reactivating says Pro continues, with no error', async ({ page }) => {
  await newProPlayer(page, 'Reactivating Player');
  // Set to cancel at the end of the period, as a Stripe subscription is (mock cancel ends it at once)
  await page.route('**/api/subscription/status', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), status: 'canceling' } });
  });
  await page.goto('/subscription');

  await page.getByRole('button', { name: 'Reactivate Subscription' }).click();

  await expect(toast(page, 'Subscription reactivated!')).toHaveCount(1);
  await settle(page);
  expect(await toast(page, 'Could not reactivate').count()).toBe(0);
});

/** How the screen writes the player's period end, which the API sends as `currentPeriodEnd`. */
async function periodEndOnScreen(page) {
  const { currentPeriodEnd } = await api(page, 'GET', '/subscription/status');
  return page.evaluate((date) => new Date(date).toLocaleDateString(), currentPeriodEnd);
}

test("a Pro player's screen says when Pro renews", async ({ page }) => {
  await newProPlayer(page, 'Renewing Player');

  await page.goto('/subscription');

  await expect(page.getByText(`Renews ${await periodEndOnScreen(page)}`)).toBeVisible();
});

test("a cancelling Pro player's screen says until when Pro lasts", async ({ page }) => {
  await newProPlayer(page, 'Leaving Pro Player');
  await page.route('**/api/subscription/status', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), status: 'canceling' } });
  });

  await page.goto('/subscription');

  await expect(page.getByText(`Access until ${await periodEndOnScreen(page)}`)).toBeVisible();
});

test('a Pro player with no billing period on record is shown no renewal date', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com'); // seeded Pro, never through checkout

  await page.goto('/subscription');

  await expect(page.getByText('Pro — Active')).toBeVisible();
  await expect(page.getByText(/Renews|Access until/)).toHaveCount(0);
});

/** The toast with `message`, and how many of it the screen shows once it has had time to show them all. */
async function toastsShown(page, message) {
  await expect(toast(page, message).first()).toBeVisible();
  await settle(page);
  return toast(page, message).count();
}

test('back from checkout, the screen welcomes the player to Pro, once', async ({ page }) => {
  await newVerifiedPlayer(page, 'Welcome Player');
  await page.goto('/subscription');

  await page.getByRole('button', { name: /Start 7-Day Free Trial|Subscribe/ }).click();

  await expect(page).toHaveURL(/\/subscription\/success/);
  expect(await toastsShown(page, 'Subscription activated! Welcome to Pro.')).toBe(1);
  await expect(page.getByText('Pro — Active')).toBeVisible();
});

test('back from a checkout the player cancelled, the screen says they can upgrade any time, once', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');

  await page.goto('/subscription/cancel');

  expect(await toastsShown(page, 'Checkout cancelled — you can upgrade any time.')).toBe(1);
});

// The Subscription screen sits outside the bottom-nav shell, where toasts were once the only ones shown
test('a player who has not verified their email is told to before subscribing, once', async ({ page }) => {
  await signUp(page, { name: 'Unverified Player', email: `unverified${Date.now()}@test.com` });
  await page.getByText('[Dev] Skip verification').click();
  await expect(page).toHaveURL(/\/auth\/notifications/);
  await page.goto('/subscription');

  await page.getByRole('button', { name: /Start 7-Day Free Trial|Subscribe/ }).click();

  expect(await toastsShown(page, 'Please verify your email before subscribing.')).toBe(1);
});
