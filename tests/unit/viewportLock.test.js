// Unit tests: npm test
// The app shell follows the visual viewport while the iOS keyboard is up (src/utils/viewportLock.js):
// #root takes the visual viewport's height and top, so the bottom nav and action bars sit above the
// keyboard. Android resizes the layout itself (interactive-widget=resizes-content), and a pinch zoom
// leaves the layout alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockToVisualViewport } from '../../src/utils/viewportLock.js';

/** A stand-in window: a layout viewport `innerHeight` tall and its visual viewport. */
function fakeWindow({ innerHeight = 844, height = 844, offsetTop = 0, scale = 1 } = {}) {
  const listeners = { vv: {}, win: {} };
  const on = (bag) => (type, fn) => { (bag[type] ??= new Set()).add(fn); };
  const off = (bag) => (type, fn) => { bag[type]?.delete(fn); };
  const props = new Map();
  const classes = new Set();
  const field = { tagName: 'INPUT', scrolled: 0, scrollIntoView() { this.scrolled += 1; } };
  const win = {
    innerHeight,
    scrollY: 0,
    scrollTo(x, y) { win.scrollY = y; },
    addEventListener: on(listeners.win),
    removeEventListener: off(listeners.win),
    visualViewport: { height, offsetTop, scale, addEventListener: on(listeners.vv), removeEventListener: off(listeners.vv) },
    document: {
      activeElement: null,
      documentElement: {
        style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
        classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
      },
    },
  };
  const fire = (bag, type) => { for (const fn of bag[type] ?? []) fn(); };
  return {
    win,
    field,
    props,
    locked: () => classes.has('cin-vv-locked'),
    /** The visual viewport changes as the keyboard opens or closes, or the page is zoomed. */
    viewport(changes) { Object.assign(win.visualViewport, changes); fire(listeners.vv, 'resize'); },
    scroll(y) { win.scrollY = y; fire(listeners.win, 'scroll'); },
    listenerCount: () => [...Object.values(listeners.vv), ...Object.values(listeners.win)].reduce((n, s) => n + s.size, 0),
  };
}

test('with no keyboard up the shell keeps its 100dvh height', () => {
  const w = fakeWindow();
  lockToVisualViewport(w.win);
  assert.equal(w.locked(), false);
  assert.equal(w.props.size, 0);
});

test("the iOS keyboard shrinking the visual viewport sizes the shell to what's left of the screen", () => {
  const w = fakeWindow();
  lockToVisualViewport(w.win);
  w.viewport({ height: 508, offsetTop: 120 });
  assert.equal(w.locked(), true);
  assert.equal(w.props.get('--cin-vv-height'), '508px');
  assert.equal(w.props.get('--cin-vv-top'), '120px');
});

test('the focused field is brought into view inside the shell as the keyboard opens', () => {
  const w = fakeWindow();
  w.win.document.activeElement = w.field;
  lockToVisualViewport(w.win);
  w.viewport({ height: 508 });
  assert.equal(w.field.scrolled, 1);
});

test('the keyboard closing lets the shell go back to 100dvh', () => {
  const w = fakeWindow();
  lockToVisualViewport(w.win);
  w.viewport({ height: 508 });
  w.viewport({ height: 844, offsetTop: 0 });
  assert.equal(w.locked(), false);
  assert.equal(w.props.size, 0);
});

test('Android, whose keyboard resizes the layout too, is left to 100dvh', () => {
  const w = fakeWindow();
  lockToVisualViewport(w.win);
  w.win.innerHeight = 508;
  w.viewport({ height: 508 });
  assert.equal(w.locked(), false);
});

test('a pinch zoom leaves the layout alone', () => {
  const w = fakeWindow();
  lockToVisualViewport(w.win);
  w.viewport({ height: 422, scale: 2 });
  assert.equal(w.locked(), false);
});

test("a pan of the page that isn't the keyboard's is undone: the page itself never scrolls", () => {
  const w = fakeWindow();
  lockToVisualViewport(w.win);
  w.scroll(40);
  assert.equal(w.win.scrollY, 0);
});

test('stopping removes the listeners and the lock', () => {
  const w = fakeWindow();
  const stop = lockToVisualViewport(w.win);
  w.viewport({ height: 508 });
  stop();
  assert.equal(w.locked(), false);
  assert.equal(w.listenerCount(), 0);
});

test('without the VisualViewport API nothing is done', () => {
  const stop = lockToVisualViewport({ visualViewport: undefined });
  assert.equal(typeof stop, 'function');
});
