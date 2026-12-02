/**
 * Tapping a notification in the app's list opens the screen its push opens (#49).
 */
import { test, expect } from '@playwright/test';
import { signIn, api, currentUserId } from './helpers';

const heading = (page, name) => page.getByRole('heading', { name });

/** The notification in the list whose text includes `text`, as the button that opens it. */
const notification = (page, text) => page.getByRole('button', { name: new RegExp(text) });

/** A new club of the host's, joined by player3 (Pro, so free to join another club): the host is told. */
async function clubJoinedByPlayer3(browser, host, name) {
  const club = await api(host, 'POST', '/clubs', { name: `${name} ${Date.now()}`, seasonType: 'ROLLING' });
  const member = await signIn(browser, 'player3@test.com');
  await api(member, 'POST', '/clubs/join', { inviteCode: club.inviteCode });
  return { club, member };
}

test("tapping a new-member notification opens the club they joined, as its push does", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club } = await clubJoinedByPlayer3(browser, host, 'Notice Club');
  await host.goto('/notifications');

  await host.getByText(`joined ${club.name}`).click();

  await expect(host).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
  await expect(heading(host, club.name)).toBeVisible();
});

test("tapping a season-ended notification opens that season's results, as its push does", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const club = await api(page, 'POST', '/clubs', { name: `Ended Club ${Date.now()}`, seasonType: 'ROLLING' });
  const [season] = club.seasons;
  await api(page, 'POST', `/clubs/${club.id}/seasons/${season.id}/end`);
  await page.goto('/notifications');

  await page.getByText('has ended!').first().click(); // the newest: the list shows them newest first

  await expect(page).toHaveURL((url) => url.pathname === `/clubs/${club.id}/season-end/${season.id}`);
  await expect(heading(page, 'Season Complete! 🏆')).toBeVisible();
});

test('a notification can be opened from the keyboard: Enter on it opens its screen', async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club } = await clubJoinedByPlayer3(browser, host, 'Keyboard Club');
  await host.goto('/notifications');

  await notification(host, `joined ${club.name}`).focus();
  await host.keyboard.press('Enter');

  await expect(host).toHaveURL((url) => url.pathname === `/clubs/${club.id}`);
});

test('the list shows which notifications are unread, as the API reports them', async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club: readClub } = await clubJoinedByPlayer3(browser, host, 'Read Club');
  const { notifications } = await api(host, 'GET', '/notifications');
  const seen = notifications.find((n) => n.body.endsWith(readClub.name));
  await api(host, 'PATCH', `/notifications/${seen.id}/read`);
  const { club: unreadClub } = await clubJoinedByPlayer3(browser, host, 'Unread Club');

  await host.goto('/notifications');

  await expect(notification(host, `joined ${unreadClub.name}`)).toHaveAccessibleName(/^Unread/);
  await expect(notification(host, `joined ${readClub.name}`)).not.toHaveAccessibleName(/Unread/);
});

test('tapping a notification whose screen is the list marks it read and keeps the player on the list', async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club, member } = await clubJoinedByPlayer3(browser, host, 'Leaving Club');
  await api(host, 'DELETE', `/clubs/${club.id}/members/${await currentUserId(member)}`);
  await member.goto('/notifications');
  const removed = notification(member, 'You have been removed from the club.').first();
  await expect(removed).toHaveAccessibleName(/^Unread/);

  await removed.click();

  await expect(removed).not.toHaveAccessibleName(/Unread/);
  // Still on the list, with no second copy of it in the history: Back leaves the list
  await member.goBack();
  await expect(member).not.toHaveURL(/\/notifications$/);
});

test('a monthly Palate Wrapped notification shows its own icon', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // Sent by a monthly job the test can't run, so the list is answered as the API would answer it
  await page.route('**/api/notifications?*', (route) => route.fulfill({ json: {
    notifications: [{
      id: 'n-wrapped', type: 'monthly_palate_wrapped', title: 'Your Monthly Palate Wrapped is ready!',
      body: 'See how your palate performed in October.', data: { month: 9, year: 2026, appPath: '/palate/wrapped' },
      read: false, createdAt: new Date().toISOString(),
    }],
    total: 1, unreadCount: 1, limit: 20, offset: 0,
  } }));

  await page.goto('/notifications');

  await expect(notification(page, 'Monthly Palate Wrapped')).toContainText('🎨');
});

test('Load More shows the notifications after those the list shows', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // 25 notifications, answered as the API answers a page of them: from `offset`, at most `limit`
  const all = Array.from({ length: 25 }, (_, i) => ({
    id: `n-${i + 1}`, type: 'club_removed', title: `Notice number ${i + 1}.`, body: 'Club news', data: {},
    read: true, createdAt: new Date(Date.now() - i * 60_000).toISOString(),
  }));
  await page.route('**/api/notifications?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('offset')) || 0;
    const limit = Number(params.get('limit')) || 30;
    route.fulfill({ json: { notifications: all.slice(offset, offset + limit), total: all.length, unreadCount: 0, limit, offset } });
  });
  await page.goto('/notifications');
  await expect(notification(page, 'Notice number 20\\.')).toBeVisible();

  await page.getByRole('button', { name: 'Load More' }).click();

  await expect(notification(page, 'Notice number 25\\.')).toBeVisible();
  await expect(notification(page, 'Notice number 1\\.')).toHaveCount(1);
});
