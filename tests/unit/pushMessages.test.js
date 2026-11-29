// Unit tests: npm run test:unit
// What the push service logs reaches error reports as breadcrumbs, so it holds no part of a push
// token and no notification's title or body, which can name players
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerPushToken, readForegroundMessage } from '../../src/services/pushMessages.js';

const TOKEN = 'fcm-dQw4w9WgXcQ:APA91bHPRgkF3JUikC4ENAHEeMrd41Zxv3hVZjC9KtT8OvPVGJ-hQMRKRrZuJAEcl7B338qju59zJMjw2DELjzEvxwYv7hH5Ynpc1ODQ0aT4U4OFEeco8ohsN5PjL1iC2dNtk2BvkBbXYzD';
const TITLE = 'Jane Citizen invited you';
const BODY = 'Bob Smith and Jane Citizen are playing at The Vine';

/** Everything `run` writes to the console, as one string. */
async function consoleOf(run) {
  const written = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug'].map((name) => mock.method(console, name, (...args) => { written.push(args); }));
  try {
    await run();
  } finally {
    for (const method of methods) method.mock.restore();
  }
  return JSON.stringify(written);
}

/** The runs of 8 characters of `text`, any of which logged would be part of it. */
const partsOf = (text) => Array.from({ length: text.length - 7 }, (_, i) => text.slice(i, i + 8));

test('registering a push token sends the token and the platform, and logs the platform and no part of the token', async () => {
  const sent = [];
  const logged = await consoleOf(() => registerPushToken(TOKEN, 'android', async (body) => { sent.push(body); }));
  assert.deepEqual(sent, [{ token: TOKEN, platform: 'android' }]);
  assert.match(logged, /android/);
  assert.deepEqual(partsOf(TOKEN).filter((part) => logged.includes(part)), []);
});

test("a foreground message is read with its title, body and type, and only its type is logged", async () => {
  const payload = { notification: { title: TITLE, body: BODY }, data: { type: 'game_invite', title: TITLE, body: BODY, gameId: 'g-42' } };
  let message;
  const logged = await consoleOf(() => { message = readForegroundMessage(payload); });
  assert.deepEqual(message, { title: TITLE, body: BODY, type: 'game_invite', data: payload.data });
  assert.match(logged, /game_invite/);
  assert.deepEqual([...partsOf(TITLE), ...partsOf(BODY)].filter((part) => logged.includes(part)), []);
});

test('a foreground message with no notification is read from its data, and logs none of it', async () => {
  const payload = { data: { title: TITLE, body: BODY } };
  let message;
  const logged = await consoleOf(() => { message = readForegroundMessage(payload); });
  assert.deepEqual(message, { title: TITLE, body: BODY, type: 'general', data: payload.data });
  assert.deepEqual([...partsOf(TITLE), ...partsOf(BODY)].filter((part) => logged.includes(part)), []);
});
