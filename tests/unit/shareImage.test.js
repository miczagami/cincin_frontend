// How a share card leaves the app (#44, decided in #15): the PNG as a file where the browser can
// share files, with the link in the text; otherwise the link only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareImage } from '../../src/utils/shareImage.js';

const LINK = 'https://app.playcincin.com';
const CARD = { blob: new Blob(['png'], { type: 'image/png' }), fileName: 'cincin-season-results.png', title: 'Club Results', text: 'Sam is Champion!', link: LINK };

/** A browser's share API that records what it was asked to share. */
function browser({ canShareFiles, share = true, clipboard = true }) {
  const shared = [];
  const copied = [];
  return {
    shared,
    copied,
    nav: {
      ...(share && { share: async (data) => { shared.push(data); } }),
      canShare: ({ files }) => canShareFiles && files.every((f) => f instanceof File),
      ...(clipboard && { clipboard: { writeText: async (text) => { copied.push(text); } } }),
    },
  };
}

test('where the browser can share files, the card goes as a PNG with the link in its text', async () => {
  const { nav, shared } = browser({ canShareFiles: true });
  assert.equal(await shareImage(CARD, nav), 'image');
  assert.equal(shared.length, 1);
  const [file] = shared[0].files;
  assert.equal(file.name, 'cincin-season-results.png');
  assert.equal(file.type, 'image/png');
  assert.equal(shared[0].text, `Sam is Champion! ${LINK}`);
  assert.equal(shared[0].url, undefined);
});

test('where the browser can share but not files, only the link goes, with the text as its caption', async () => {
  const { nav, shared } = browser({ canShareFiles: false });
  assert.equal(await shareImage(CARD, nav), 'link');
  assert.deepEqual(shared, [{ title: 'Club Results', text: 'Sam is Champion!', url: LINK }]);
});

test('a browser with no canShare shares the link only', async () => {
  const { nav, shared } = browser({ canShareFiles: true });
  delete nav.canShare;
  assert.equal(await shareImage(CARD, nav), 'link');
  assert.equal(shared[0].files, undefined);
});

test('a browser with no share sheet copies the text and link', async () => {
  const { nav, copied } = browser({ canShareFiles: false, share: false });
  assert.equal(await shareImage(CARD, nav), 'copied');
  assert.deepEqual(copied, [`Sam is Champion! ${LINK}`]);
});

test('closing the share sheet is not a failure', async () => {
  const { nav } = browser({ canShareFiles: true });
  nav.share = async () => { throw Object.assign(new Error('Share canceled'), { name: 'AbortError' }); };
  assert.equal(await shareImage(CARD, nav), 'cancelled');
});

test('a share that fails for another reason says so', async () => {
  const { nav } = browser({ canShareFiles: true });
  nav.share = async () => { throw Object.assign(new Error('The file could not be read'), { name: 'DataError' }); };
  await assert.rejects(shareImage(CARD, nav), { name: 'DataError' });
});

test('a card that could not be drawn shares the link only, with the text as its caption', async () => {
  const { nav, shared } = browser({ canShareFiles: true });
  assert.equal(await shareImage({ ...CARD, blob: null }, nav), 'link');
  assert.deepEqual(shared, [{ title: 'Club Results', text: 'Sam is Champion!', url: LINK }]);
});
