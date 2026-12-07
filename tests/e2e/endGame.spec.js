/**
 * The host ends a game over REST (POST /api/games/:id/end). When that fails, the API leaves the
 * game running, so the host can try again (miczagami/cincin_backend#15): the end-game dialog says
 * so and keeps its End Game button.
 */
import { test, expect } from '@playwright/test';
import { signIn as signInAs, api, toast, BOTTLE_ID } from './helpers';

/** These games are guessed by typing (the flavour wheel, the default, has its own spec). */
const signIn = (browser, email) => signInAs(browser, email, { guessBy: 'type' });

/** Start a pass-the-phone game as the host; `beforeOpen(page, game)` runs before it opens at the host's turn. */
async function hostAtTurn(browser, beforeOpen = async () => {}) {
  const page = await signIn(browser, 'host@test.com');
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await beforeOpen(page, game);
  await page.goto(`/game/play/${game.id}`);
  await page.getByRole('button', { name: /i'm ready/i }).click();
  return { page, game };
}

/** Fail an end as the API answers a fault in production. */
const failEnd = (route) => route.fulfill({ status: 500, json: { error: 'Internal server error' } });

/** Start a pass-the-phone game as the host, with its first end failing; open it at the host's turn. */
function gameWhoseFirstEndFails(browser) {
  return hostAtTurn(browser, async (page) => {
    let ends = 0;
    await page.route('**/api/games/*/end', (route) => {
      ends += 1;
      return ends === 1 ? failEnd(route) : route.continue();
    });
  });
}

const FAILED = "The game couldn't be ended. Please try again.";

/** Open the end-game dialog; returns it and its End Game button. */
async function openEndGame(page) {
  await page.getByRole('button', { name: /^end game$/i }).click();
  const dialog = page.getByRole('dialog', { name: 'End Game?' });
  return { dialog, end: dialog.getByRole('button', { name: /^end game$/i }) };
}

test("a game the host can't end says so in the end-game dialog, and ends on a retry", async ({ browser }) => {
  const { page, game } = await gameWhoseFirstEndFails(browser);
  const { dialog, end } = await openEndGame(page);

  await end.click();

  await expect(dialog.getByText(FAILED)).toBeVisible();
  await expect(page).toHaveURL(/\/game\/play\//);
  await end.click();
  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}`));
});

test('the end-game dialog opened again after a failed end and Cancel starts without the failure', async ({ browser }) => {
  const { page } = await gameWhoseFirstEndFails(browser);
  let { dialog, end } = await openEndGame(page);
  await end.click();
  await expect(dialog.getByText(FAILED)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  ({ dialog, end } = await openEndGame(page));

  await expect(end).toBeVisible();
  await expect(dialog.getByText(FAILED)).toHaveCount(0);
});

test('Escape closes the end-game dialog, and the game goes on', async ({ browser }) => {
  const { page } = await hostAtTurn(browser);
  const { dialog } = await openEndGame(page);

  await page.keyboard.press('Escape');

  await expect(dialog).toHaveCount(0);
  await expect(page.getByPlaceholder('Type a tasting note...')).toBeVisible();
});

test('Tab keeps focus inside the end-game dialog', async ({ browser }) => {
  const { page } = await hostAtTurn(browser);
  const { dialog } = await openEndGame(page);

  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    await expect(dialog.locator(':focus')).toHaveCount(1);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.locator(':focus')).toHaveCount(1);
  }
});

/**
 * Hold the page's animation frames from `hold()` until `release()` runs them, so a test can act
 * before a frame the app asked for, as on a slow device.
 */
async function holdFrames(page) {
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    const waiting = [];
    // Release runs the held frames there and then, so the test sees what they did
    window.__frames = { held: false, release: () => { window.__frames.held = false; waiting.splice(0).forEach((cb) => cb(performance.now())); } };
    window.requestAnimationFrame = (cb) => (window.__frames.held ? waiting.push(cb) : raf(cb));
  });
  return {
    hold: () => page.evaluate(() => { window.__frames.held = true; }),
    release: () => page.evaluate(() => window.__frames.release()),
  };
}

test('focus the host has put on End Game stays there when the dialog\'s first focus comes late', async ({ browser }) => {
  let frames;
  const { page } = await hostAtTurn(browser, async (p) => { frames = await holdFrames(p); });
  await frames.hold();
  const { dialog, end } = await openEndGame(page);
  await end.focus();

  await frames.release();

  await expect(end).toBeFocused();
  await expect(dialog.locator(':focus')).toHaveCount(1);
});

test('after a click on the end-game dialog\'s text, Shift+Tab still keeps focus inside it', async ({ browser }) => {
  const { page } = await hostAtTurn(browser);
  const { dialog } = await openEndGame(page);
  // Text takes no focus: a click on it leaves focus on the page, outside the dialog
  await dialog.getByRole('heading', { name: 'End Game?' }).click();

  await page.keyboard.press('Shift+Tab');

  await expect(dialog.locator(':focus')).toHaveCount(1);
});

/**
 * Hold each end the host asks for until the test lets it go: returns the ends asked for, each of
 * which the test fails or lets through to the API.
 */
function holdEnds(page) {
  const held = [];
  page.route('**/api/games/*/end', (route) => new Promise((release) => held.push({
    fail: async () => { await failEnd(route); release(); },
    pass: async () => { await route.continue(); release(); },
  })));
  return held;
}

/**
 * Start a game as the host with each end held (holdEnds), open the end-game dialog and ask for an
 * end; returns once the API has it.
 */
async function askToEnd(browser) {
  let held;
  const { page, game } = await hostAtTurn(browser, async (p) => { held = holdEnds(p); });
  const { dialog, end } = await openEndGame(page);
  await end.press('Enter');
  await expect.poll(() => held.length).toBe(1);
  return { page, game, dialog, end, held };
}

/** Close the end-game dialog with Escape; returns once it has gone. */
async function escapeDialog(page, dialog) {
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

test('a second failed end is shown afresh: the failure goes while the end is tried again, then comes back', async ({ browser }) => {
  const { dialog, end, held } = await askToEnd(browser);
  await held[0].fail();
  await expect(dialog.getByRole('alert')).toHaveText(FAILED);

  await end.click();

  await expect(dialog.getByRole('alert')).toHaveCount(0);
  const pending = dialog.getByRole('button', { name: 'Ending…' });
  await expect(pending).toBeDisabled();
  await expect.poll(() => held.length).toBe(2);
  await held[1].fail();
  await expect(dialog.getByRole('alert')).toHaveText(FAILED);
  await expect(end).toBeEnabled();
});

test('a double tap on End Game asks the API to end the game once', async ({ browser }) => {
  let held;
  const { page, game } = await hostAtTurn(browser, async (p) => { held = holdEnds(p); });
  const { end } = await openEndGame(page);

  await end.dblclick();

  await expect.poll(() => held.length).toBe(1);
  await held[0].pass();
  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}`));
  expect(held.length).toBe(1);
});

test('an end whose answer is lost on the way back still takes the host to the results', async ({ browser }) => {
  const { page, game } = await hostAtTurn(browser, async (p) => {
    // The end reaches the API, which ends the game, but the connection drops before its answer arrives
    await p.route('**/api/games/*/end', async (route) => {
      await route.fetch();
      await route.abort('connectionreset');
    });
  });
  const { end } = await openEndGame(page);

  await end.click();

  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}`));
});

test('a game ended elsewhere before the host taps End Game takes them to the results', async ({ browser }) => {
  const { page, game } = await hostAtTurn(browser);
  const { end } = await openEndGame(page);
  await api(page, 'POST', `/games/${game.id}/end`);

  await end.click();

  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}`));
});

/** Tab and Shift+Tab several times each: focus stays inside `dialog` after every press. */
async function expectTabToStayIn(page, dialog) {
  for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    await expect(dialog.locator(':focus')).toHaveCount(1);
  }
}

/** Count the guesses the page sends from now on. */
function countGuesses(page) {
  const guesses = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/api\/games\/[^/]+\/guess$/.test(request.url())) guesses.push(request);
  });
  return guesses;
}

test('while its end is pending, the end-game dialog keeps focus, and nothing typed reaches the guess behind it', async ({ browser }) => {
  const { page, dialog, held } = await askToEnd(browser);
  const guesses = countGuesses(page);

  const pending = dialog.getByRole('button', { name: 'Ending…' });
  await expect(pending).toBeFocused();
  await expectTabToStayIn(page, dialog);
  await page.keyboard.type('cherry');
  await page.keyboard.press('Enter');
  await expect(page.getByPlaceholder('Type a tasting note...')).toHaveValue('');
  expect(held.length).toBe(1);
  expect(guesses).toHaveLength(0);
});

test('after a failed end, focus is back on End Game and stays inside the end-game dialog', async ({ browser }) => {
  const { page, dialog, end, held } = await askToEnd(browser);
  const guesses = countGuesses(page);

  await held[0].fail();

  await expect(dialog.getByRole('alert')).toHaveText(FAILED);
  await expect(end).toBeFocused();
  await expectTabToStayIn(page, dialog);
  await page.keyboard.type('cherry');
  await expect(page.getByPlaceholder('Type a tasting note...')).toHaveValue('');
  expect(guesses).toHaveLength(0);
});

test('an end that fails after Escape closed the end-game dialog leaves no failure in it when it opens again', async ({ browser }) => {
  const { page, dialog, held } = await askToEnd(browser);
  await escapeDialog(page, dialog);

  // After a failed end the app asks the game for its state, then settles on the failure
  const stateAsked = page.waitForResponse(/\/api\/games\/[^/]+\/state$/);
  await held[0].fail();
  await stateAsked;
  const reopened = await openEndGame(page);

  await expect(reopened.end).toBeEnabled();
  await expect(reopened.dialog.getByText(FAILED)).toHaveCount(0);
});

const FAILED_TOAST = "The game couldn't be ended. Try again from End Game.";

test('an end that fails after Escape closed the end-game dialog says so in a toast', async ({ browser }) => {
  const { page, dialog, held } = await askToEnd(browser);
  await escapeDialog(page, dialog);

  await held[0].fail();

  await expect(toast(page, FAILED_TOAST)).toHaveCount(1);
  await expect(page).toHaveURL(/\/game\/play\//);
});

test('an end that fails with the end-game dialog open says so in the dialog, with no toast', async ({ browser }) => {
  const { page, dialog, held } = await askToEnd(browser);

  await held[0].fail();

  await expect(dialog.getByRole('alert')).toHaveText(FAILED);
  await expect(toast(page, FAILED_TOAST)).toHaveCount(0);
});

test('an end that fails once the host has opened the end-game dialog again says so in the dialog, with no toast', async ({ browser }) => {
  const { page, dialog, held } = await askToEnd(browser);
  await escapeDialog(page, dialog);
  const reopened = await openEndGame(page);

  await held[0].fail();

  await expect(reopened.dialog.getByRole('alert')).toHaveText(FAILED);
  await expect(toast(page, FAILED_TOAST)).toHaveCount(0);
});

test('a failed end\'s toast goes when the host tries again from End Game, and is not on the results', async ({ browser }) => {
  const { page, game, dialog, held } = await askToEnd(browser);
  await escapeDialog(page, dialog);
  await held[0].fail();
  await expect(toast(page, FAILED_TOAST)).toBeVisible();

  const { end } = await openEndGame(page);
  await end.click();
  await expect.poll(() => held.length).toBe(2);
  await held[1].pass();

  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}`));
  // Gone at once, not when its few seconds are up
  await expect(toast(page, FAILED_TOAST)).toHaveCount(0, { timeout: 500 });
});
