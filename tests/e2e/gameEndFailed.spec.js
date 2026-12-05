/**
 * When the server can't end a multi-device game itself (its rounds ran out, every note was
 * claimed, the host left or the last player opted out), the game stays in progress and the room
 * hears game:end-failed { gameId, error } (miczagami/cincin_backend#15). The host is asked to end
 * it; everyone else waits for them.
 *
 * The server only says so when its own end fails, so these tests pass the event to the page on
 * its socket, as the server would send it, and leave the rest of the socket to the backend. While
 * the game is in progress the server tells it again to a player who comes back and joins the room
 * (a reload), so the notice survives one (miczagami/cincin_backend#31).
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE_ID } from './helpers';

/**
 * Pass the page's game socket through to the backend, and let the test send the page server
 * events of its own. `joined` settles once the page has asked to join the game's room, by when the
 * game screen is listening; `answered` once the server has answered that first join, by when the
 * events the server sends a joining player (game:player-reconnected among them) have arrived.
 * `tellOnJoin(event, payload)` has every later join, on a page reloaded
 * too, told that event first, as the server tells a player coming back to a game whose end failed.
 * `settledAfterJoin()`, called before a reload, settles once the page has loaded the game's state
 * after the server answered its join: what the page shows then is what it keeps.
 */
async function socketWithServerEvents(page) {
  let client;
  let markJoined;
  let toldOnJoin = null;
  let joinAnswered = false;
  const joined = new Promise((resolve) => { markJoined = resolve; });
  let markAnswered;
  const answered = new Promise((resolve) => { markAnswered = resolve; });
  // A Socket.IO event, framed as Engine.IO message (4) of packet type EVENT (2)
  const frame = (event, payload) => `42${JSON.stringify([event, payload])}`;
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    client = ws;
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const join = String(message).includes('"game:join"');
      if (join) joinAnswered = false;
      if (join && toldOnJoin) ws.send(toldOnJoin);
      server.send(message);
      if (join) markJoined();
    });
    server.onMessage((message) => {
      // An ack (packet type 3): the only one asked for while a page opens is its join's
      if (String(message).startsWith('43')) { joinAnswered = true; markAnswered(); }
      ws.send(message);
    });
  });
  const emit = (event, payload) => client.send(frame(event, payload));
  const tellOnJoin = (event, payload) => { toldOnJoin = frame(event, payload); };
  const settledAfterJoin = () => page.waitForResponse((res) => joinAnswered && /\/api\/games\/[^/]+\/state$/.test(res.url()));
  return { joined, answered, emit, tellOnJoin, settledAfterJoin };
}

/** A multi-device game the host and player 2 are both playing, each on its game screen. */
async function multiDeviceGame(browser) {
  const host = await signIn(browser, 'host@test.com');
  const player = await signIn(browser, 'player2@test.com');
  const game = await api(host, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'MULTI_DEVICE' });
  await api(player, 'POST', '/games/join', { gameCode: game.gameCode });
  await api(host, 'POST', `/games/${game.id}/start`);
  const sockets = {};
  for (const [name, page] of Object.entries({ host, player })) {
    sockets[name] = await socketWithServerEvents(page);
    await page.goto(`/game/play/${game.id}`);
    await sockets[name].joined;
  }
  // The server's answer to a join tells the room game:player-reconnected, which unpauses a game:
  // the events a test sends come after it, as a server's would
  await Promise.all(Object.values(sockets).map((s) => s.answered));
  return { game, host, player, sockets };
}

const HOST_NOTICE = "The game couldn't be finished automatically. End the game to see the results.";

test("after the last round's reveal, a game the server couldn't end asks the host to end it, and End Game takes them to the results", async ({ browser }) => {
  const { game, host, sockets } = await multiDeviceGame(browser);
  // The last round is revealed; the server's end of the game then fails
  sockets.host.emit('game:round-reveal', { roundNumber: 1, claimedThisRound: [], scoreboard: [] });
  await expect(host.getByText('Next round starting soon…')).toBeVisible();

  sockets.host.emit('game:end-failed', { gameId: game.id, error: 'The game could not be ended. Please try again.' });

  await expect(host.getByText(HOST_NOTICE)).toBeVisible();
  await expect(host.getByText('Next round starting soon…')).toHaveCount(0);
  await host.getByRole('button', { name: /^end game$/i }).click();
  await host.getByRole('dialog', { name: 'End Game?' }).getByRole('button', { name: /^end game$/i }).click();
  await expect(host).toHaveURL(new RegExp(`/game/results/${game.id}`));
});

test("a game the server couldn't end tells the other players to wait for the host, with nothing to end", async ({ browser }) => {
  const { game, player, sockets } = await multiDeviceGame(browser);

  sockets.player.emit('game:end-failed', { gameId: game.id, error: 'The game could not be ended. Please try again.' });

  await expect(player.getByText('Waiting for the host to finish the game')).toBeVisible();
  await expect(player.getByText(HOST_NOTICE)).toHaveCount(0);
  await expect(player.getByRole('button', { name: /^end game$/i })).toHaveCount(0);
});

test("on the guessing screen, a game the server couldn't end offers the host End Game once", async ({ browser }) => {
  const { game, host, sockets } = await multiDeviceGame(browser);

  sockets.host.emit('game:end-failed', { gameId: game.id, error: 'The game could not be ended. Please try again.' });

  await expect(host.getByText(HOST_NOTICE)).toBeVisible();
  await expect(host.getByRole('button', { name: /^end game$/i })).toHaveCount(1);
});

test("while the game is paused for its host, a game the server couldn't end has the players wait for the host, not for it to end", async ({ browser }) => {
  const { game, player, sockets } = await multiDeviceGame(browser);
  sockets.player.emit('game:host-disconnected', { gameId: game.id });
  await expect(player.getByText('Game Paused')).toBeVisible();

  sockets.player.emit('game:end-failed', { gameId: game.id, error: 'The game could not be ended. Please try again.' });

  await expect(player.getByText('Waiting for the host to finish the game')).toBeVisible();
  await expect(player.getByText(/Game will end if the host/)).toHaveCount(0);
});

test("a game the server couldn't end leaves no notice on the host's next game", async ({ browser }) => {
  const { game, host, sockets } = await multiDeviceGame(browser);
  sockets.host.emit('game:end-failed', { gameId: game.id, error: 'The game could not be ended. Please try again.' });
  await expect(host.getByText(HOST_NOTICE)).toBeVisible();
  const next = await api(host, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(host, 'POST', `/games/${next.id}/start`);

  // Within the app, as its own links go, so what the app holds of the last game stays
  await host.evaluate((path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, `/game/play/${next.id}`);

  // The next game, a pass-the-phone one, names whose turn it is
  await expect(host.getByText(/'s turn$/)).toBeVisible();
  await expect(host.getByText(HOST_NOTICE)).toHaveCount(0);
});

test("a host who reloads a game the server couldn't end, after their own End failed too, is asked again to end it", async ({ browser }) => {
  const { game, host, sockets } = await multiDeviceGame(browser);
  let ends = 0;
  await host.route('**/api/games/*/end', (route) => {
    ends += 1;
    return ends === 1 ? route.fulfill({ status: 500, json: { error: 'Internal server error' } }) : route.continue();
  });
  const endFailed = { gameId: game.id, error: 'The game could not be ended. Please try again.' };
  sockets.host.emit('game:end-failed', endFailed);
  await host.getByRole('button', { name: /^end game$/i }).click();
  const dialog = host.getByRole('dialog', { name: 'End Game?' });
  await dialog.getByRole('button', { name: /^end game$/i }).click();
  await expect(dialog.getByText("The game couldn't be ended. Please try again.")).toBeVisible();

  // The game is still in progress, so the server tells the host again as they come back
  sockets.host.tellOnJoin('game:end-failed', endFailed);
  const settled = sockets.host.settledAfterJoin();
  await host.reload();
  await settled;

  await expect(host.getByText(HOST_NOTICE)).toBeVisible();
  await host.getByRole('button', { name: /^end game$/i }).click();
  await dialog.getByRole('button', { name: /^end game$/i }).click();
  await expect(host).toHaveURL(new RegExp(`/game/results/${game.id}`));
});

test("a player who reloads a game the server couldn't end still waits for the host, with nothing to end", async ({ browser }) => {
  const { game, player, sockets } = await multiDeviceGame(browser);
  const endFailed = { gameId: game.id, error: 'The game could not be ended. Please try again.' };
  sockets.player.emit('game:end-failed', endFailed);
  await expect(player.getByText('Waiting for the host to finish the game')).toBeVisible();

  sockets.player.tellOnJoin('game:end-failed', endFailed);
  const settled = sockets.player.settledAfterJoin();
  await player.reload();
  await settled;

  await expect(player.getByText('Waiting for the host to finish the game')).toBeVisible();
  await expect(player.getByRole('button', { name: /^end game$/i })).toHaveCount(0);
});
