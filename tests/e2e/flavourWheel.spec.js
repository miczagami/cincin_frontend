/**
 * The flavour wheel (Priority 14): a solo game of the seeded Penfolds guessed on the wheel, from a
 * flavour group (1 point, 2 for a producer's note) to a specific note (2, 3 for a producer's), a
 * claimed note greyed out, and a wrong pick (-1); then the game's notes on the results' wheel.
 * Solo games are played COMPETITIVE, so a note found is claimed.
 */
import { test, expect } from '@playwright/test';
import { signIn, pickBottle } from './helpers';

const segment = (page, label) => page.locator(`[aria-label="${label}"]`);

async function createSolo(page) {
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.getByRole('button', { name: /create game/i }).click();
  await expect(page).toHaveURL(/\/game\/play\//);
}

/** Submit the pick shown in the confirm bar, returning the guess sent. */
async function submitPick(page) {
  const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/games\/[^/]+\/guess$/.test(new URL(r.url()).pathname));
  await page.getByRole('button', { name: /submit guess/i }).click();
  return (await sent).postDataJSON();
}

test('a solo game guessed on the flavour wheel, then its notes on the results wheel', async ({ browser }) => {
  const page = await signIn(browser, 'player3@test.com');
  await pickBottle(page);
  // Casual is the taste level to start with
  await expect(page.getByRole('radio', { name: /^Casual/ })).toHaveAttribute('aria-checked', 'true');
  await createSolo(page);

  // The wheel is the default way to guess
  await expect(page.getByRole('radio', { name: 'Wheel' })).toHaveAttribute('aria-checked', 'true');
  const wheel = page.getByRole('group', { name: 'Wine flavour wheel' });
  await expect(wheel).toBeVisible();
  await expect(page.getByText('Tap a flavour group or a specific note')).toBeVisible();
  // At Casual there are no faults on the wheel
  await expect(segment(page, 'Cork taint, flavour group, 1 point')).toHaveCount(0);

  // A flavour group: 1 point (2, as the note it finds, Rainier cherry, is the producer's)
  await segment(page, 'Red fruit, flavour group, 1 point').click();
  await expect(page.getByText('Red fruit · 1 pt')).toBeVisible();
  await expect(page.getByRole('button', { name: '← All' })).toBeVisible();
  const first = await submitPick(page);
  expect(first).toMatchObject({ guessText: 'Red fruit', flavourNodeId: 'wine-c-red-fruit' });
  await expect(page.getByText('Correct!', { exact: true })).toBeVisible();
  await expect(page.getByText('Your score: 2')).toBeVisible();
  await page.getByRole('button', { name: 'Next Round' }).click();

  // A new turn starts zoomed out, with nothing picked
  await expect(page.getByText('Tap a flavour group or a specific note')).toBeVisible();
  await expect(page.getByRole('button', { name: '← All' })).toHaveCount(0);

  // A specific note: zoom into its group, then pick it, 2 points (a critic's note). Casual's oak has
  // no cedar: that is an Enthusiast's
  await segment(page, 'Oak, flavour group, 1 point').click();
  await expect(segment(page, 'cedar, Oak, 2 points')).toHaveCount(0);
  await segment(page, 'vanilla, Oak, 2 points').click();
  await expect(page.getByText('vanilla · 2 pts')).toBeVisible();
  await submitPick(page);
  await expect(page.getByText('Your score: 4')).toBeVisible();
  await page.getByRole('button', { name: 'Next Round' }).click();

  // The claimed list shows what was guessed ("Red fruit"): that group is greyed out, and a tap on it
  // zooms in but picks nothing
  await expect(page.getByText('Found (2)')).toBeVisible();
  const claimed = segment(page, 'Red fruit, flavour group, already claimed, zoom in');
  await expect(claimed).toHaveAttribute('opacity', '0.3');
  await claimed.click();
  await expect(page.getByRole('button', { name: '← All' })).toBeVisible();
  await expect(page.getByText('Tap a flavour group or a specific note')).toBeVisible();

  // A wrong pick: -1, made from the keyboard: Enter picks, Escape zooms out, arrows step round
  await segment(page, 'strawberry, Red fruit, 2 points').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '← All' })).toHaveCount(0);
  await segment(page, 'cherry, Red fruit, 2 points').focus();
  await page.keyboard.press('ArrowRight');
  await expect(segment(page, 'strawberry, Red fruit, 2 points')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('strawberry · 2 pts')).toBeVisible();
  await submitPick(page);
  await expect(page.getByText('Wrong', { exact: true })).toBeVisible();
  await expect(page.getByText('Your score: 3')).toBeVisible();
  await page.getByRole('button', { name: 'Next Round' }).click();

  // Type is still there, and remembered
  await page.getByRole('radio', { name: 'Type' }).click();
  await expect(page.getByPlaceholder('Type a tasting note...')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Type' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'Wheel' }).click();

  // End the game, and see its notes on the wheel
  await page.getByRole('button', { name: 'End Game' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End Game' }).click();
  await expect(page).toHaveURL(/\/game\/results\//);
  await page.getByRole('button', { name: 'Wheel', exact: true }).click();
  await expect(page.getByRole('group', { name: "Wine flavour wheel: this game's notes" })).toBeVisible();
  await expect(page.getByRole('img', { name: 'cherry, Red fruit, found' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'vanilla, Oak, found' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'strawberry, Red fruit, wrong' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'blackberry, Black fruit, missed' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save wheel poster' })).toBeVisible();
});

// Priority 10: the host's taste level sets what the wheel and the guess box's suggestions offer
test('a game set up at the Expert taste level offers every flavour, faults included', async ({ browser }) => {
  const page = await signIn(browser, 'player3@test.com');
  await pickBottle(page);
  const created = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/games');
  await page.getByRole('radio', { name: /^Expert/ }).click();
  await expect(page.getByRole('radio', { name: /^Expert/ })).toHaveAttribute('aria-checked', 'true');
  await createSolo(page);
  expect((await created).postDataJSON()).toMatchObject({ tasteMode: 'EXPERT' });

  await expect(page.getByRole('group', { name: 'Wine flavour wheel' })).toBeVisible();
  await expect(segment(page, 'Cork taint, flavour group, 1 point')).toBeVisible();
  await segment(page, 'Oak, flavour group, 1 point').click();
  await expect(segment(page, 'cedar, Oak, 2 points')).toBeVisible();

  // Typed, the suggestions are the wine tree's at Expert
  await page.getByRole('radio', { name: 'Type' }).click();
  const suggested = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/scan/taxonomy/search');
  await page.getByPlaceholder('Type a tasting note...').fill('cork');
  const query = new URL((await suggested).url()).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({ drinkType: 'WINE', mode: 'EXPERT' });
  await expect(page.getByRole('button', { name: 'Cork taint' })).toBeVisible();
});
