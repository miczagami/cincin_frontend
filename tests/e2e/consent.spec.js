/**
 * The agreement step and the notification choices of sign-up (frontend #73, decisions 1–3 in #28).
 *
 * Every sign-up (email, Apple, Google) passes through "Two quick things": the Terms and the Privacy
 * Policy each with their own tick, and an unticked marketing-email box. No account exists until the
 * player agrees. A signed-in player behind on the documents (409 consent_required) sees the step
 * again, anywhere in the app. Marketing push and marketing email are separate switches, off by
 * default, in onboarding and Settings.
 */
import { test, expect } from '@playwright/test';
import {
  PASSWORD, signIn, signUp, fillSignUp, agreeToTerms, declareAge, deviceTokens, api, currentUserId,
  offlineGames, keepOfflineGames, BOTTLE, standInForSignInProviders,
} from './helpers';

const newEmail = (label) => `${label}${Date.now()}@test.com`;
const termsTick = (scope) => scope.getByRole('checkbox', { name: 'I agree to the Terms of Use.' });
const privacyTick = (scope) => scope.getByRole('checkbox', { name: "I've read the Privacy Policy." });
const marketingTick = (scope) => scope.getByRole('checkbox', { name: /tips, new features and offers by email/ });

/** The next request to the API at `path` with `method`, as the app sends it. */
const nextRequest = (page, method, path) => page.waitForRequest((r) => r.method() === method && new URL(r.url()).pathname === `/api${path}`);

test('email sign-up goes through the agreement step, and nothing goes on until both documents are ticked', async ({ page }) => {
  await fillSignUp(page, { name: 'Agreeing Player', email: newEmail('agree') });

  await expect(page.getByRole('heading', { name: 'Two quick things' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Terms of Use in full/ })).toHaveAttribute('href', 'https://playcincin.com/terms');
  await expect(page.getByRole('link', { name: /Privacy Policy in full/ })).toHaveAttribute('href', 'https://playcincin.com/privacy');
  const create = page.getByRole('button', { name: 'Agree and create account' });
  await expect(create).toBeDisabled();
  await termsTick(page).check();
  await expect(create).toBeDisabled();
  await termsTick(page).uncheck();
  await privacyTick(page).check();
  await expect(create).toBeDisabled();
  // No account until the player agrees
  expect(await deviceTokens(page)).toEqual([null, null]);

  await termsTick(page).check();
  const signingUp = nextRequest(page, 'POST', '/auth/signup');
  await create.click();

  const { consents } = (await signingUp).postDataJSON();
  const { versions } = await (await page.request.get('/api/consents/current')).json();
  expect(consents).toEqual([
    { type: 'terms', version: versions.terms, granted: true },
    { type: 'privacy_policy', version: versions.privacy_policy, granted: true },
    // Sent unticked, so the API records that it was offered
    { type: 'marketing_email', version: versions.marketing_email, granted: false },
  ]);
  await expect(page).toHaveURL(/\/auth\/age-verify/);
  expect((await deviceTokens(page))[0]).not.toBeNull();
});

test('the marketing-email box starts unticked, and a tick is sent as given', async ({ page }) => {
  await fillSignUp(page, { name: 'Offers Please', email: newEmail('offers') });
  await expect(marketingTick(page)).not.toBeChecked();

  const signingUp = nextRequest(page, 'POST', '/auth/signup');
  await agreeToTerms(page, { marketingEmail: true });

  expect((await signingUp).postDataJSON().consents.find((c) => c.type === 'marketing_email').granted).toBe(true);
  await expect(page).toHaveURL(/\/auth\/age-verify/);
});

test('Back from the agreement step returns to the form as the player left it', async ({ page }) => {
  const email = newEmail('back');
  await fillSignUp(page, { name: 'Changed Mind', email });

  await page.getByRole('button', { name: /Back/ }).click();

  await expect(page).toHaveURL(/\/auth\/signup/);
  await expect(page.getByPlaceholder('Your name')).toHaveValue('Changed Mind');
  await expect(page.getByPlaceholder('you@example.com')).toHaveValue(email);
});

test('documents that changed while the player read them are shown again, to agree to afresh', async ({ page }) => {
  let refusedOnce = false;
  await page.route('**/api/auth/signup', (route) => {
    if (refusedOnce) return route.continue();
    refusedOnce = true;
    return route.fulfill({ status: 409, json: { error: 'consent_version_stale', details: { required: [{ type: 'terms', version: 'terms-new' }] } } });
  });
  await fillSignUp(page, { name: 'Slow Reader', email: newEmail('stale') });
  await agreeToTerms(page);

  await expect(page.getByText('changed while you were reading')).toBeVisible();
  await expect(termsTick(page)).not.toBeChecked();
  await expect(privacyTick(page)).not.toBeChecked();
  await expect(page).toHaveURL(/\/auth\/agree/);

  await agreeToTerms(page);
  await expect(page).toHaveURL(/\/auth\/age-verify/);
});

for (const provider of ['Apple', 'Google']) {
  test(`a new ${provider} player goes through the agreement step, and their account is made only once they agree`, async ({ page }) => {
    await standInForSignInProviders(page);
    // The API knows nothing of this identity: it answers with a sign-up token (backend#46, #55)
    let signedIn = 0;
    let sent;
    await page.route('**/api/auth/social', (route) => {
      signedIn += 1;
      sent = route.request().postDataJSON();
      return route.fulfill({ json: { needsConsent: true, signupToken: `${provider}-signup-token` } });
    });
    // Finishing the sign-up makes a real account, so the app signs in as it would
    let completed;
    await page.route('**/api/auth/social/complete', async (route) => {
      completed = route.request().postDataJSON();
      const response = await route.fetch({
        url: route.request().url().replace('/auth/social/complete', '/auth/signup'),
        postData: JSON.stringify({ displayName: `${provider} Player`, email: newEmail(provider.toLowerCase()), password: PASSWORD, consents: completed.consents }),
      });
      await route.fulfill({ response });
    });
    await page.goto('/auth/signup');

    await page.getByRole('button', { name: `Continue with ${provider}` }).click();

    await expect(page).toHaveURL(/\/auth\/agree/);
    expect(signedIn).toBe(1);
    // The provider's own ID token, and the name Apple gives outside it (Google's is in its token)
    expect(sent).toEqual({
      provider: provider.toUpperCase(),
      token: `${provider.toLowerCase()}-id-token`,
      ...(provider === 'Apple' && { displayName: 'Apple Player' }),
    });
    expect(await deviceTokens(page)).toEqual([null, null]);
    await expect(page.getByRole('button', { name: 'Agree and create account' })).toBeDisabled();
    await agreeToTerms(page);

    await expect(page).toHaveURL(/\/auth\/age-verify/);
    expect(completed.signupToken).toBe(`${provider}-signup-token`);
    expect(completed.consents.map(({ type, granted }) => [type, granted])).toEqual([
      ['terms', true], ['privacy_policy', true], ['marketing_email', false],
    ]);
  });
}

test("a new Google player who signs in from the login screen goes through the agreement step too", async ({ page }) => {
  await standInForSignInProviders(page);
  await page.route('**/api/auth/social', (route) => route.fulfill({ json: { needsConsent: true, signupToken: 'login-signup-token' } }));
  await page.goto('/auth/login');

  await page.getByRole('button', { name: 'Continue with Google' }).click();

  await expect(page).toHaveURL(/\/auth\/agree/);
  await expect(page.getByRole('heading', { name: 'Two quick things' })).toBeVisible();
});

test('an Apple sign-up whose token has run out says so, and goes back to sign up again', async ({ page }) => {
  await standInForSignInProviders(page);
  await page.route('**/api/auth/social', (route) => route.fulfill({ json: { needsConsent: true, signupToken: 'old-token' } }));
  await page.route('**/api/auth/social/complete', (route) => route.fulfill({ status: 401, json: { error: 'This sign-up has expired. Please sign in again.' } }));
  await page.goto('/auth/signup');
  await page.getByRole('button', { name: 'Continue with Apple' }).click();

  await agreeToTerms(page);

  await expect(page.getByRole('alert').filter({ hasText: 'This sign-up has expired' })).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/signup/);
});

test('the agreement step without a sign-up waiting on it starts again at the form', async ({ page }) => {
  await page.goto('/auth/agree');

  await expect(page).toHaveURL(/\/auth\/signup/);
});

test('a signed-in player behind on the documents is asked to agree again, and goes on once they have', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // The API turns the player's calls away until they agree (backend#40), as it would with the Terms changed
  let agreed = false;
  let refused = 0;
  await page.route('**/api/games/history*', (route) => {
    if (agreed) return route.continue();
    refused += 1;
    return route.fulfill({ status: 409, json: { error: 'consent_required', details: { required: [{ type: 'terms', version: 'terms-new' }] } } });
  });
  await page.route('**/api/consents', (route) => {
    if (route.request().method() === 'POST') agreed = true;
    return route.continue();
  });

  await page.goto('/game/history');

  const step = page.getByRole('dialog', { name: "We've updated our terms" });
  await expect(step).toBeVisible();
  // A player catching up isn't asked about marketing: their switches stay as they set them
  await expect(step.getByRole('checkbox')).toHaveCount(2);
  await expect(step.getByRole('button', { name: 'Agree and continue' })).toBeDisabled();
  const giving = nextRequest(page, 'POST', '/consents');
  await agreeToTerms(step, { button: 'Agree and continue' });

  const given = (await giving).postDataJSON();
  expect(given.source).toBe('consent_step');
  expect(given.consents.map(({ type, granted }) => [type, granted])).toEqual([['terms', true], ['privacy_policy', true]]);
  await expect(step).toBeHidden();
  await expect(page).toHaveURL(/\/game\/history/);
  // The screen reads again what it was refused, and shows it: the host's games, or none on a fresh
  // seed, but not the error it showed while refused
  expect(refused).toBeGreaterThan(0);
  await expect(page.getByRole('list', { name: 'Game History' }).or(page.getByRole('heading', { name: 'No games yet' }))).toBeVisible();
  await expect(page.getByText("Your games couldn't be loaded")).toBeHidden();
});

test('a player who won\'t agree to the changed documents can log out', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/games/history*', (route) => route.fulfill({ status: 409, json: { error: 'consent_required', details: { required: [] } } }));
  await page.goto('/game/history');
  const step = page.getByRole('dialog', { name: "We've updated our terms" });
  await expect(step).toBeVisible();

  await step.getByRole('button', { name: 'Log out' }).click();

  await expect(page).toHaveURL(/\/auth/);
  await expect(step).toBeHidden();
  expect(await deviceTokens(page)).toEqual([null, null]);
});

test("logging out of the agreement step asks before discarding games played offline that haven't synced, and keeps them meanwhile", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const host = await currentUserId(page);
  await keepOfflineGames(page, [{ localId: 'behind-on-terms', hostId: host, bottleName: BOTTLE }]);
  // Behind on the documents, the API turns away the player's calls, their game's sync among them
  const turnedAway = { status: 409, json: { error: 'consent_required', details: { required: [{ type: 'terms', version: 'terms-new' }] } } };
  let syncs = 0;
  await page.route('**/api/games/offline-sync', (route) => { syncs += 1; return route.fulfill(turnedAway); });
  await page.route('**/api/games/history*', (route) => route.fulfill(turnedAway));
  await page.goto('/game/history');
  const step = page.getByRole('dialog', { name: "We've updated our terms" });
  await expect(step).toBeVisible();
  const discard = page.getByRole('dialog', { name: 'Discard 1 unsynced game?' });

  await step.getByRole('button', { name: 'Log out' }).click();
  await expect(discard).toBeVisible();
  await discard.getByRole('button', { name: 'Cancel' }).click();

  // Still signed in, at the step, and the game the API turned away still waits on the device
  await expect(discard).toHaveCount(0);
  await expect(step).toBeVisible();
  expect(syncs).toBeGreaterThan(0);
  expect(await offlineGames(page)).toEqual([{ localId: 'behind-on-terms', hostId: host, refused: false }]);

  await step.getByRole('button', { name: 'Log out' }).click();
  await discard.getByRole('button', { name: 'Log out anyway' }).click();

  await expect(page).toHaveURL(/\/auth/);
  expect(await deviceTokens(page)).toEqual([null, null]);
});

/** Sign up, declare an age, and arrive at the notifications step of onboarding. */
async function onboardingNotifications(page, { name, marketingEmail = false }) {
  await signUp(page, { name, email: newEmail(name.replace(/\W/g, '').toLowerCase()), marketingEmail });
  await declareAge(page);
  await expect(page).toHaveURL(/\/auth\/notifications/);
}

const offersByPush = (page) => page.getByRole('switch', { name: 'Offers and new features by notification' });
const offersByEmail = (page) => page.getByRole('switch', { name: 'Offers and new features by email' });

test('onboarding has marketing push and email as separate switches, both off, and says what is always sent', async ({ page }) => {
  await onboardingNotifications(page, { name: 'Quiet Player' });

  await expect(page.getByRole('heading', { name: 'Games and clubs' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Offers and news/ })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Game invites' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Cellar Club activity' })).toHaveAttribute('aria-checked', 'true');
  await expect(offersByPush(page)).toHaveAttribute('aria-checked', 'false');
  await expect(offersByEmail(page)).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Account, security, age-check and billing messages are always sent.')).toBeVisible();
});

test("onboarding's marketing-email switch starts as the player left the sign-up box, and Next saves only what they changed", async ({ page }) => {
  await onboardingNotifications(page, { name: 'Keen Player', marketingEmail: true });
  await expect(offersByEmail(page)).toHaveAttribute('aria-checked', 'true');
  await expect(offersByPush(page)).toHaveAttribute('aria-checked', 'false');

  await offersByPush(page).click();
  const saving = nextRequest(page, 'PATCH', '/users/me/notifications');
  await page.getByRole('button', { name: 'Next' }).click();

  expect((await saving).postDataJSON()).toEqual({ notifMarketingPush: true, source: 'onboarding' });
  await expect(page).not.toHaveURL(/\/auth/);
  expect(await api(page, 'GET', '/users/me')).toMatchObject({ notifMarketingPush: true, notifMarketingEmail: true });
});

test('Settings has marketing push and email as separate switches, both off for a new player, and keeps a change', async ({ page }) => {
  await onboardingNotifications(page, { name: 'Settings Player' });
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page).not.toHaveURL(/\/auth/);
  await page.goto('/settings');

  const byPush = page.getByRole('switch', { name: 'Offers and news by notification' });
  const byEmail = page.getByRole('switch', { name: 'Offers and news by email' });
  await expect(byPush).toHaveAttribute('aria-checked', 'false');
  await expect(byEmail).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText("These aren't marketing, so they can't be turned off.")).toBeVisible();

  const saving = nextRequest(page, 'PATCH', '/users/me/notifications');
  await byEmail.click();
  expect((await saving).postDataJSON()).toEqual({ notifMarketingEmail: true });
  await expect(byEmail).toHaveAttribute('aria-checked', 'true');

  await page.reload();
  await expect(page.getByRole('switch', { name: 'Offers and news by email' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'Offers and news by notification' })).toHaveAttribute('aria-checked', 'false');
});
