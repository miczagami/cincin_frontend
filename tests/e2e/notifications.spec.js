/**
 * Tapping a notification in the app's list opens the screen its push opens (#49).
 */
import { test, expect } from '@playwright/test';
import { signIn, api } from './helpers';

const heading = (page, name) => page.getByRole('heading', { name });

test("tapping a new-member notification opens the club they joined, as its push does", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const club = await api(host, 'POST', '/clubs', { name: `Notice Club ${Date.now()}`, seasonType: 'ROLLING' });
  const member = await signIn(browser, 'player3@test.com'); // Pro, so free to join another club
  await api(member, 'POST', '/clubs/join', { inviteCode: club.inviteCode });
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
