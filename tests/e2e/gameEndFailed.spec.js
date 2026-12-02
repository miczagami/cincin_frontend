/**
 * When the server can't end a multi-device game itself (its rounds ran out, every note was
 * claimed, the host left or the last player opted out), the game stays in progress and the room
 * hears game:end-failed { gameId, error } (miczagami/cincin_backend#15). The host is asked to end
 * it; everyone else waits for them.
 *
 * The server only says so when its own end fails, so these tests pass the event to the page on
 * its socket, as the server would send it, and leave the rest of the socket to the backend.
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE_ID } from './helpers';

/**
 * Pass the page's game socket through to the backend, and let the test send the page server
 * events of its own. `joined` settles once the page has asked to join the game's room, by when the
 * game screen is listening.
 */
async function socketWithServerEvents(page) {
  let client;
  let markJoined;
  const joined = new Promise((resolve) => { markJoined = resolve; });
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    client = ws;
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      server.send(message);
      if (String(message).includes('"game:join"')) markJoined();
    });
    server.onMessage((message) => ws.send(message));
  });
  // A Socket.IO event, framed as Engine.IO message (4) of packet type EVENT (2)
  const emit = (event, payload) => client.send(`42${JSON.stringify([event, payload])}`);
  return { joined, emit };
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
