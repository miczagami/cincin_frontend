/**
 * The club screens: creating a club, inviting to it, and opening an invite (#50).
 */
import { test, expect } from '@playwright/test';
import { signIn, api, toast } from './helpers';

/** The seeded club the host runs ("Friday Night Vino", invite code FNV001). */
async function seededClub(page) {
  const clubs = await api(page, 'GET', '/clubs');
  return clubs.find((c) => c.name === 'Friday Night Vino');
}

test("the club screen's Invite copies the invite link and says so, once", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  // A browser with no share sheet, so Invite copies the link
  await page.addInitScript(() => { delete Navigator.prototype.share; });
  await page.goto(`/clubs/${(await seededClub(page)).id}`);

  await page.getByRole('button', { name: 'Invite', exact: true }).click();

  await expect(toast(page, 'Invite link copied!')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await toast(page, 'Invite link copied!').count()).toBe(1);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/clubs\/join\?code=FNV001$/);
});

/** Fill in Create Club with `name`, a member cap (blank for none), and submit it. */
async function createClub(page, { name, memberCap }) {
  await page.goto('/clubs/create');
  await page.getByPlaceholder('e.g. Friday Night Vino').fill(name);
  await page.getByPlaceholder('No limit').fill(memberCap);
  await page.getByRole('button', { name: 'Create Club' }).click();
}

test('a club created with Member Cap left blank has no member cap', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const name = `Open Club ${Date.now()}`;

  await createClub(page, { name, memberCap: '' });

  await expect(toast(page, `${name} created!`)).toBeVisible();
  await expect(page).toHaveURL(/\/clubs\/[^/]+$/);
  const club = await api(page, 'GET', `/clubs/${new URL(page.url()).pathname.split('/').pop()}`);
  expect(club.memberCap).toBeNull();
});

test('a club created with a member cap keeps it', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const name = `Capped Club ${Date.now()}`;

  await createClub(page, { name, memberCap: '8' });

  await expect(toast(page, `${name} created!`)).toBeVisible();
  const club = await api(page, 'GET', `/clubs/${new URL(page.url()).pathname.split('/').pop()}`);
  expect(club.memberCap).toBe(8);
});
