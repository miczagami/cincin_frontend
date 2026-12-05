/**
 * The ID check in e2e tests. Onfido's SDK token only works on the backend's APP_URL pages, and the
 * mock provider's token isn't one Onfido knows, so the tests never load Onfido's SDK: they answer
 * https://sdk.onfido.com with a stand-in that takes the same options and calls the same callbacks.
 * The mock provider (AGE_VERIFY_PROVIDER=mock) then takes the check's result at its webhook.
 */
import { expect } from '@playwright/test';

/**
 * Onfido.init, as the stand-in SDK: it records its options on window.idCheckInit, and shows
 * buttons that do what a player finishing, leaving or breaking the real SDK would.
 */
const STAND_IN_SDK = `
export const Onfido = {
  init(options) {
    const { token, steps, version, containerEl } = options;
    window.idCheckInit = { token, steps, version, mountedInPage: document.contains(containerEl) };
    const button = (name, act) => {
      const b = document.createElement('button');
      b.textContent = name;
      b.onclick = act;
      containerEl.append(b);
    };
    button('Upload my ID (stand-in)', () => options.onComplete({ document_front: { id: 'stand-in' } }));
    button('Leave the ID check (stand-in)', () => options.onUserExit('user_exit'));
    button('Break the ID check (stand-in)', () => options.onError({ type: 'exception', message: 'stand-in error' }));
    return { tearDown: async () => { window.idCheckTornDown = true; containerEl.replaceChildren(); } };
  },
};`;

/** Answer the SDK's CDN with the stand-in, for every page of `context`. */
export async function standInForOnfido(context) {
  await context.route('https://sdk.onfido.com/**', (route) => route.fulfill({
    body: STAND_IN_SDK,
    contentType: 'text/javascript',
    headers: { 'access-control-allow-origin': '*' },
  }));
}

/**
 * Agree to the ID check on the proof step and start it. Resolves to the check's reference (the
 * mock provider's checkId) once the stand-in SDK is showing.
 */
export async function startIdCheck(page) {
  await page.getByRole('button', { name: 'Check my ID' }).click();
  await page.getByLabel(/I agree to Onfido checking a photo of my ID/).check();
  const initiated = page.waitForResponse('**/api/auth/age-verify/initiate');
  await page.getByRole('button', { name: 'Agree and start' }).click();
  const { checkId } = await (await initiated).json();
  await expect(page.getByRole('button', { name: 'Upload my ID (stand-in)' })).toBeVisible();
  return checkId;
}

/** Onfido's result for check `ref`, as the mock provider takes it at the webhook. */
export async function sendCheckResult(page, { ref, dateOfBirth, passed = true }) {
  const response = await page.request.post('/api/auth/age-verify/webhook', { data: { ref, dateOfBirth, passed } });
  expect(response.ok()).toBe(true);
  return response.json();
}
