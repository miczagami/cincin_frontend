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

/** The club join calls the page sends from now on. */
function joinRequests(page) {
  const joins = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/clubs/join') joins.push(request);
  });
  return joins;
}

test("a member who opens their club's invite is told they're in it and taken to it, with no join", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com'); // a Friday Night Vino member, on the free tier
  const club = await seededClub(page);
  const joins = joinRequests(page);

  await page.goto('/clubs/join?code=FNV001');

  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
  await expect(toast(page, "You're already in Friday Night Vino.")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await toast(page, "You're already in Friday Night Vino.").count()).toBe(1);
  expect(joins).toHaveLength(0);
});

/** The club detail requests (GET /api/clubs/:id) the page sends while it is still on the invite. */
function clubDetailsReadOnInvite(page) {
  const reads = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET' && /^\/api\/clubs\/[^/]+$/.test(pathname) && new URL(page.url()).pathname === '/clubs/join') {
      reads.push(pathname);
    }
  });
  return reads;
}

test("opening an invite to one of the player's clubs reads no club's detail to find it", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com'); // a Pro player in several clubs
  await api(page, 'POST', '/clubs', { name: `Another Club ${Date.now()}`, seasonType: 'ROLLING' });
  const club = await seededClub(page);
  const reads = clubDetailsReadOnInvite(page);

  await page.goto('/clubs/join?code=FNV001');

  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
  expect(reads).toEqual([]);
});

test("an API whose club list has no invite codes still takes a member to their club, reading each club's detail", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com'); // a Friday Night Vino member
  const club = await seededClub(page);
  // The club list as an API from before it carried invite codes sends it
  await page.route('**/api/clubs', async (route) => {
    const response = await route.fetch();
    const clubs = (await response.json()).map(({ inviteCode, ...rest }) => rest);
    await route.fulfill({ response, json: clubs });
  });
  const reads = clubDetailsReadOnInvite(page);

  await page.goto('/clubs/join?code=FNV001');

  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
  await expect(toast(page, "You're already in Friday Night Vino.")).toBeVisible();
  expect(reads).toContain(`/api/clubs/${club.id}`);
});

test("while the app checks whether an invite is to one of the player's clubs, Join waits", async ({ browser }) => {
  const page = await signIn(browser, 'player4@test.com'); // in no club
  // The player's club list is slow to come, until the test lets it through
  let holding = true;
  const heldClubLists = [];
  await page.route('**/api/clubs', async (route) => {
    if (holding) await new Promise((resolve) => { heldClubLists.push(resolve); });
    await route.continue();
  });

  await page.goto('/clubs/join?code=FNV001');

  const join = page.getByRole('button', { name: 'Join', exact: true });
  await expect(page.getByPlaceholder('e.g. A7K3M2')).toHaveValue('FNV001');
  await expect(join).toBeDisabled();
  holding = false;
  heldClubLists.forEach((letThrough) => letThrough());
  await expect(join).toBeEnabled();
});

test('a join the server refuses says why, once', async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { inviteCode } = await api(host, 'POST', '/clubs', { name: `Second Club ${Date.now()}`, seasonType: 'ROLLING' });
  const page = await signIn(browser, 'player2@test.com'); // already in a club, on the free tier
  await page.goto(`/clubs/join?code=${inviteCode}`);

  await page.getByRole('button', { name: 'Join', exact: true }).click();

  const refusal = page.getByText('Free users can belong to 1 Cellar Club');
  await expect(refusal.first()).toBeVisible();
  expect(await refusal.count()).toBe(1);
});

test('leaving an invite while the app checks it leaves the Clubs tab free to join with', async ({ browser }) => {
  const page = await signIn(browser, 'player4@test.com'); // in no club
  // The club list the check reads doesn't come while the player is on the invite
  let holding = true;
  await page.route('**/api/clubs', (route) => (holding ? undefined : route.continue()));
  await page.goto('/clubs/join?code=FNV001');
  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeDisabled();

  holding = false;
  await page.getByRole('navigation').getByText('Clubs').click();
  await page.getByRole('button', { name: 'Join Club' }).click();
  await page.getByPlaceholder('e.g. A7K3M2').fill('ZZZ999');

  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeEnabled();
});

test('the club screen, opened from a link, has a back arrow to the Clubs list', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const club = await seededClub(page);
  await page.goto(`/clubs/${club.id}`);

  await page.getByRole('button', { name: '← Clubs' }).click();

  await expect(page).toHaveURL((url) => url.pathname === '/clubs');
  await expect(page.getByRole('heading', { name: 'Cellar Clubs' })).toBeVisible();
});

/** A new club of the host's whose first season has ended; returns the club and that season. */
async function clubWithEndedSeason(page, { name = `Ended Club ${Date.now()}`, seasonName } = {}) {
  const club = await api(page, 'POST', '/clubs', { name, seasonName, seasonType: 'ROLLING' });
  const [season] = club.seasons;
  await api(page, 'POST', `/clubs/${club.id}/seasons/${season.id}/end`);
  return { club, season };
}

test("season results, opened from a link, have a back arrow to that season's club", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const { club, season } = await clubWithEndedSeason(page);
  await page.goto(`/clubs/${club.id}/season-end/${season.id}`);
  await expect(page.getByText('Final Standings')).toBeVisible();

  await page.getByRole('button', { name: '← Club' }).click();

  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
  await expect(page.getByRole('heading', { name: club.name })).toBeVisible();
});

test("a link to a season the club doesn't have has a back arrow to the club", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const club = await seededClub(page);
  await page.goto(`/clubs/${club.id}/season-end/no-such-season`);
  await expect(page.getByText("We couldn't find that season's results.")).toBeVisible();

  await page.getByRole('button', { name: '← Club' }).click();

  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
});

test("End Season, opened from a link, has a back arrow to the club", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const club = await api(page, 'POST', '/clubs', { name: `Rolling Club ${Date.now()}`, seasonType: 'ROLLING' });
  await page.goto(`/clubs/${club.id}/season-end`);
  await expect(page.getByText('End Current Season?')).toBeVisible();

  await page.getByRole('button', { name: '← Club' }).click();

  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
});

test("What's Next? has a back arrow to the season's results", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const { club, season } = await clubWithEndedSeason(page);
  await page.goto(`/clubs/${club.id}/season-end/${season.id}`);
  await page.getByRole('button', { name: "What's Next?" }).click();
  await expect(page.getByText('New Season (Same Settings)')).toBeVisible();

  await page.getByRole('button', { name: '← Results' }).click();

  await expect(page.getByText('Final Standings')).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}/season-end/${season.id}`);
});

test('season results, opened from a link, name the club and the season', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const { club } = await clubWithEndedSeason(page, { seasonName: 'Harvest Season' });
  const [season] = club.seasons;

  await page.goto(`/clubs/${club.id}/season-end/${season.id}`);

  await expect(page.getByText(new RegExp(`${club.name}.*Harvest Season`))).toBeVisible();
});

test("season results opened while the app still holds another club never name that club", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const { club } = await clubWithEndedSeason(page, { seasonName: 'Harvest Season' });
  const [season] = club.seasons;
  await page.goto(`/clubs/${(await seededClub(page)).id}`);
  await expect(page.getByRole('heading', { name: 'Friday Night Vino' })).toBeVisible();
  // The results' own club is slow to come, until the test lets it through
  let letThrough;
  const held = new Promise((resolve) => { letThrough = resolve; });
  await page.route(`**/api/clubs/${club.id}`, async (route) => { await held; await route.continue(); });

  // In-app navigation, so the app still holds Friday Night Vino
  await page.evaluate((path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, `/clubs/${club.id}/season-end/${season.id}`);

  await expect(page.getByText('Harvest Season')).toBeVisible();
  await expect(page.getByText('Friday Night Vino')).toHaveCount(0);
  letThrough();
  await expect(page.getByText(new RegExp(`${club.name}.*Harvest Season`))).toBeVisible();
});

/** React's warnings that a component passed a prop the DOM doesn't know, logged from now on. */
function unknownPropWarnings(page) {
  const warnings = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('does not recognize the')) warnings.push(msg.text());
  });
  return warnings;
}

test("a rolling club's screen, opened by its admin, logs no unknown-prop warning", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const club = await api(page, 'POST', '/clubs', { name: `Rolling Club ${Date.now()}`, seasonType: 'ROLLING' });
  const warnings = unknownPropWarnings(page);

  await page.goto(`/clubs/${club.id}`);

  await expect(page.getByRole('button', { name: 'End Season & See Results' })).toBeVisible();
  expect(warnings).toEqual([]);
});
