/**
 * A player who must prove their age (backend ADR 0001: here, one who declared a date under their
 * region's age) does it with an ID check in the app. The SDK is a stand-in (./idCheck.js) and the
 * backend's mock provider takes the result at its webhook, as Onfido's would arrive.
 */
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signUp, declareAge, api } from './helpers';
import { standInForOnfido, startIdCheck, sendCheckResult } from './idCheck';
import { CHECK_TIMEOUT_MS } from '../../src/utils/idCheckTiming.js';

const ONFIDO_VERSION = JSON.parse(fs.readFileSync('node_modules/onfido-sdk-ui/package.json', 'utf8')).version;
const UNDER_AGE = { day: '1', month: 'January', year: String(new Date().getFullYear() - 10) };

/** Sign up and declare a date under age: the player is then asked for proof. */
async function signUpAskedForProof(page, name) {
  await standInForOnfido(page.context());
  await signUp(page, { name, email: `${name.toLowerCase().replace(/\W/g, '')}${Date.now()}@test.com` });
  await declareAge(page, UNDER_AGE);
  await expect(page.getByText('We need proof of your age')).toBeVisible();
}

test('a player asked for proof checks their ID in the app, and moves on once Onfido clears it', async ({ page }) => {
  await signUpAskedForProof(page, 'Proof User');
  await expect(page.getByRole('link', { name: 'hello@playcincin.com' })).toBeVisible();

  const consented = page.waitForRequest((request) => request.url().endsWith('/api/consents') && request.method() === 'POST');
  const ref = await startIdCheck(page);
  // Their consent to the check is recorded, with what they were shown, before the check starts
  const consent = (await consented).postDataJSON();
  expect(consent).toMatchObject({ source: 'age_check', consents: [{ type: 'biometric_id_check', version: 'biometric-draft', granted: true, region: 'AU' }] });
  expect(consent.consents[0].wording).toContain('I agree to Onfido checking a photo of my ID');
  // The SDK took the check's token, only the document step, and the installed package's version
  const init = await page.evaluate(() => window.idCheckInit);
  expect(init).toMatchObject({ steps: ['document'], version: ONFIDO_VERSION, mountedInPage: true });
  expect(init.token).toMatch(/^mock_token_/);

  const submitted = page.waitForResponse('**/api/auth/age-verify/submit');
  await page.getByRole('button', { name: 'Upload my ID (stand-in)' }).click();
  expect((await submitted).ok()).toBe(true);
  await expect(page.getByRole('status')).toContainText('Checking your ID');
  expect(await page.evaluate(() => window.idCheckTornDown)).toBe(true);

  await sendCheckResult(page, { ref, dateOfBirth: '1990-01-15' });
  await expect(page).toHaveURL(/\/auth\/notifications/);
  const status = await api(page, 'GET', '/auth/age-verify/status');
  expect(status).toMatchObject({ verified: true, method: 'DOCUMENT_CHECK', proofRequired: false });
});

test("a check Onfido doesn't clear leaves the player unverified, and the app says so once it stops waiting", async ({ page }) => {
  await page.clock.install();
  await signUpAskedForProof(page, 'Consider User');
  const ref = await startIdCheck(page);
  await page.getByRole('button', { name: 'Upload my ID (stand-in)' }).click();
  await expect(page.getByRole('status')).toContainText('Checking your ID');

  // "consider": the result arrives, and the player stays unverified
  await sendCheckResult(page, { ref, dateOfBirth: '1990-01-15', passed: false });
  await page.clock.fastForward(CHECK_TIMEOUT_MS + 5000);

  await expect(page.getByRole('alert')).toContainText("We couldn't confirm your age");
  await expect(page.getByRole('link', { name: 'hello@playcincin.com' })).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/age-verify/);
  const status = await api(page, 'GET', '/auth/age-verify/status');
  expect(status).toMatchObject({ verified: false, proofRequired: true });
});

test('leaving or cancelling the ID check takes the player back, and an SDK error says the check stopped and lets them start again', async ({ page }) => {
  await signUpAskedForProof(page, 'Exit User');
  await startIdCheck(page);
  await page.getByRole('button', { name: 'Leave the ID check (stand-in)' }).click();
  await expect(page.getByRole('button', { name: 'Check my ID' })).toBeVisible();
  expect(await page.evaluate(() => window.idCheckTornDown)).toBe(true);

  // The app's own way out, for an SDK that never loads
  await startIdCheck(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Check my ID' })).toBeVisible();

  await startIdCheck(page);
  await page.getByRole('button', { name: 'Break the ID check (stand-in)' }).click();
  await expect(page.getByRole('alert')).toContainText("The ID check didn't finish");
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Check my ID' })).toBeVisible();
});

test('the ID check needs the player to agree first, and "Not now" starts nothing', async ({ page }) => {
  await signUpAskedForProof(page, 'Consent User');
  await page.getByRole('button', { name: 'Check my ID' }).click();
  await expect(page.getByRole('button', { name: 'Agree and start' })).toBeDisabled();

  let initiated = false;
  page.on('request', (request) => { if (request.url().includes('/age-verify/initiate')) initiated = true; });
  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('We need proof of your age')).toBeVisible();
  expect(initiated).toBe(false);
});
