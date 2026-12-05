// Unit tests: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contentSecurityPolicy, policyForBuild } from '../../build/contentSecurityPolicy.js';

/** The policy's sources for `directive`, as a list. */
function sources(policy, directive) {
  const found = policy.split(';').map((part) => part.trim().split(/\s+/)).find(([name]) => name === directive);
  return found ? found.slice(1) : undefined;
}

const PRODUCTION = { apiUrl: 'https://api.playcincin.com', wsUrl: 'https://api.playcincin.com' };

test("the app may call its API and open its socket on the API's own origin", () => {
  const connect = sources(contentSecurityPolicy(PRODUCTION), 'connect-src');
  assert.ok(connect?.includes('https://api.playcincin.com'), `connect-src: ${connect}`);
  assert.ok(connect?.includes('wss://api.playcincin.com'), `connect-src: ${connect}`);
});

test("a build that calls the app's own /api (no VITE_API_URL) allows only the app's own origin to connect", () => {
  // Besides Firebase's and Onfido's, which every build allows
  const others = (source) => !source.includes('googleapis') && !source.includes('onfido.com');
  assert.deepEqual(sources(contentSecurityPolicy({}), 'connect-src')?.filter(others), ["'self'"]);
});

test('a socket on its own host is allowed there, over ws:// when the API is plain http', () => {
  const connect = sources(contentSecurityPolicy({ apiUrl: 'http://192.168.1.20:4000', wsUrl: 'http://sockets.local:4001' }), 'connect-src');
  assert.ok(connect?.includes('http://192.168.1.20:4000'), `connect-src: ${connect}`);
  assert.ok(connect?.includes('ws://sockets.local:4001'), `connect-src: ${connect}`);
});

test("the page's own inline styles are allowed by their hash, and no other inline style is", () => {
  // SHA-256 of the empty string
  const styles = sources(contentSecurityPolicy({ inlineStyles: [''] }), 'style-src');
  assert.ok(styles?.includes("'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='"), `style-src: ${styles}`);
  assert.ok(!styles.includes("'unsafe-inline'"), `style-src: ${styles}`);
});

test('push can register with Firebase: every origin the messaging SDK calls is allowed', () => {
  // Read from the installed SDK, so an upgrade that moves its endpoints shows up here
  const sdk = ['node_modules/@firebase/messaging/dist/esm/index.esm.js', 'node_modules/@firebase/installations/dist/esm/index.esm.js']
    .map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  const calls = [...new Set([...sdk.matchAll(/https:\/\/[a-z0-9.-]+\.googleapis\.com/g)].map(([origin]) => origin))];
  assert.ok(calls.length > 0, 'found no endpoints in the SDK');
  const connect = sources(contentSecurityPolicy({}), 'connect-src');
  assert.deepEqual(calls.filter((origin) => !connect.includes(origin)), []);
});

test("images may come from any https host (bottle and avatar URLs from the API), and from the app's own data: and blob: URLs (scan previews, share cards)", () => {
  const images = sources(contentSecurityPolicy({}), 'img-src');
  for (const source of ["'self'", 'https:', 'data:', 'blob:']) assert.ok(images?.includes(source), `img-src: ${images}`);
});

test('a VITE_API_URL that is not a full URL stops the build with an error that names it', () => {
  assert.throws(() => contentSecurityPolicy({ apiUrl: 'api.playcincin.com' }),
    (error) => ['VITE_API_URL', '"api.playcincin.com"', 'https://'].every((part) => error.message.includes(part)));
});

test('a socket URL given as wss:// also allows its https:// origin, for Socket.io polling', () => {
  const connect = sources(contentSecurityPolicy({ wsUrl: 'wss://api.playcincin.com' }), 'connect-src');
  assert.ok(connect?.includes('https://api.playcincin.com'), `connect-src: ${connect}`);
  assert.ok(connect?.includes('wss://api.playcincin.com'), `connect-src: ${connect}`);
});

test('a host and port with no scheme (localhost:4000) is not a full URL either', () => {
  assert.throws(() => contentSecurityPolicy({ wsUrl: 'localhost:4000' }),
    (error) => ['VITE_WS_URL', '"localhost:4000"'].every((part) => error.message.includes(part)));
  assert.throws(() => contentSecurityPolicy({ apiUrl: 'ftp://api.playcincin.com' }), (error) => error.message.includes('VITE_API_URL'));
});

test("a build's policy follows its own VITE_API_URL and VITE_WS_URL, and allows index.html's inline styles", () => {
  const policy = policyForBuild(
    { VITE_API_URL: 'https://api-preview.example.test', VITE_WS_URL: 'https://ws-preview.example.test' },
    '<html><head><style></style></head></html>',
  );
  const connect = sources(policy, 'connect-src');
  for (const origin of ['https://api-preview.example.test', 'wss://ws-preview.example.test']) assert.ok(connect?.includes(origin), `connect-src: ${connect}`);
  // SHA-256 of the empty <style> block
  assert.ok(sources(policy, 'style-src')?.includes("'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='"));
});

test('an API and socket on the same host list each source once', () => {
  const connect = sources(contentSecurityPolicy(PRODUCTION), 'connect-src');
  assert.deepEqual(connect.filter((source, i) => connect.indexOf(source) !== i), []);
});

test('a URL whose host would rewrite the policy (a ; or , in it) is not a full URL', () => {
  for (const apiUrl of ['https://api.playcincin.com;script-src', 'https://api.a.com,evil.com']) {
    assert.throws(() => contentSecurityPolicy({ apiUrl }), (error) => error.message.includes('VITE_API_URL'), apiUrl);
  }
});

test("a full URL whose host a CSP can't name (an IPv6 address) says that, not that the URL is incomplete", () => {
  assert.throws(() => contentSecurityPolicy({ apiUrl: 'http://[::1]:4000' }),
    (error) => error.message.includes('VITE_API_URL') && error.message.includes("can't appear in a Content-Security-Policy") && !error.message.includes('full URL'));
});

test("a build that reports errors may send them to its Sentry DSN's ingest host", () => {
  const policy = policyForBuild({ VITE_SENTRY_DSN: 'https://0123456789abcdef@o123.ingest.de.sentry.io/4567' }, '<html></html>');
  assert.ok(sources(policy, 'connect-src')?.includes('https://o123.ingest.de.sentry.io'), `connect-src: ${sources(policy, 'connect-src')}`);
});

test('a VITE_SENTRY_DSN that is not a URL stops the build with an error that names it', () => {
  assert.throws(() => policyForBuild({ VITE_SENTRY_DSN: 'o123.ingest.de.sentry.io/4567' }, '<html></html>'),
    (error) => error.message.includes('VITE_SENTRY_DSN'));
});

test("the ID check can load Onfido's SDK and run it: every source Onfido's CSP guide lists is allowed", () => {
  const policy = contentSecurityPolicy({});
  // Read from the installed loader, so an upgrade that loads the SDK from elsewhere shows up here
  const loader = fs.readFileSync('node_modules/onfido-sdk-ui/Onfido.js', 'utf8');
  const [sdkOrigin] = loader.match(/https:\/\/sdk\.onfido\.com/) ?? [];
  assert.ok(sdkOrigin, 'found no SDK URL in the loader');
  assert.ok(sources(policy, 'script-src')?.includes(sdkOrigin), `script-src: ${sources(policy, 'script-src')}`);
  const guide = {
    'script-src': ['https://sdk.onfido.com', 'https://assets.onfido.com'],
    'style-src': ['https://sdk.onfido.com'],
    'font-src': ['https://sdk.onfido.com'],
    'frame-src': ['https://sdk.onfido.com'],
    'connect-src': ['https://api.onfido.com', 'https://api.eu.onfido.com', 'https://api.us.onfido.com', 'https://api.ca.onfido.com', 'wss://*.onfido.com'],
  };
  for (const [directive, needed] of Object.entries(guide)) {
    assert.deepEqual(needed.filter((source) => !sources(policy, directive)?.includes(source)), [], directive);
  }
});

test("listing script-src keeps the app's own scripts and frames allowed, as default-src did", () => {
  const policy = contentSecurityPolicy({});
  assert.ok(sources(policy, 'script-src')?.includes("'self'"));
  assert.ok(sources(policy, 'frame-src')?.includes("'self'"));
  assert.ok(!sources(policy, 'script-src').includes("'unsafe-inline'"));
});
