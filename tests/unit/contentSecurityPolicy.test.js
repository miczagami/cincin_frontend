// Unit tests: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contentSecurityPolicy, policyForBuild } from '../../build/contentSecurityPolicy.js';
import { GTM_SCRIPT } from '../../src/services/analytics.js';

const GOOGLE_TAGS = 'https://*.googletagmanager.com';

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
  assert.deepEqual(sources(contentSecurityPolicy({}), 'connect-src')?.filter((source) => !source.includes('google')), ["'self'"]);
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

test('a build without Apple or Google sign-in allows neither, and keeps scripts to the app and Google Tag Manager', () => {
  const policy = contentSecurityPolicy(PRODUCTION);
  assert.deepEqual(sources(policy, 'script-src'), ["'self'", GOOGLE_TAGS]);
  assert.equal(sources(policy, 'frame-src'), undefined);
  assert.ok(!policy.includes('accounts.google.com') && !policy.includes('apple'), policy);
});

test("a build with Google sign-in allows Google's script, its button's frame and stylesheet, and its calls", () => {
  const policy = policyForBuild({ VITE_GOOGLE_CLIENT_ID: '123-abc.apps.googleusercontent.com' }, '<html></html>');
  assert.deepEqual(sources(policy, 'script-src'), ["'self'", GOOGLE_TAGS, 'https://accounts.google.com/gsi/client']);
  assert.deepEqual(sources(policy, 'frame-src'), ['https://accounts.google.com/gsi/']);
  assert.ok(sources(policy, 'style-src')?.includes('https://accounts.google.com/gsi/style'), `style-src: ${sources(policy, 'style-src')}`);
  assert.ok(sources(policy, 'connect-src')?.includes('https://accounts.google.com/gsi/'), `connect-src: ${sources(policy, 'connect-src')}`);
  assert.ok(!policy.includes('apple'), policy);
});

test("a build with Apple sign-in allows Apple's script, and nothing of Google's", () => {
  const policy = policyForBuild({ VITE_APPLE_SERVICES_ID: 'com.playcincin.web' }, '<html></html>');
  assert.deepEqual(sources(policy, 'script-src'), ["'self'", GOOGLE_TAGS, 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/']);
  assert.equal(sources(policy, 'frame-src'), undefined);
  assert.ok(!policy.includes('accounts.google.com'), policy);
});

test('analytics may load its container and send what it measures', () => {
  const policy = contentSecurityPolicy(PRODUCTION);
  assert.ok(new URL(GTM_SCRIPT).hostname.endsWith('.googletagmanager.com'));
  assert.ok(sources(policy, 'script-src').includes(GOOGLE_TAGS));
  for (const source of [GOOGLE_TAGS, 'https://*.google-analytics.com', 'https://*.analytics.google.com']) {
    assert.ok(sources(policy, 'connect-src').includes(source), source);
  }
});

test("the policy allows the exact scripts the app loads for sign-in", () => {
  // Read from the app, so a change of script URL shows up here
  const app = fs.readFileSync('src/services/socialSignIn.js', 'utf8');
  const [google, apple] = ['GOOGLE_SCRIPT', 'APPLE_SCRIPT'].map((name) => app.match(new RegExp(`${name} = '([^']+)'`))[1]);
  const allowed = sources(contentSecurityPolicy({ googleClientId: 'id', appleServicesId: 'id' }), 'script-src');
  // A source that ends in / allows every path under it; one that doesn't, only that path
  const allows = (url) => allowed.some((source) => (source.endsWith('/') ? url.startsWith(source) : url === source));
  assert.ok(allows(google), `script-src ${allowed} doesn't allow ${google}`);
  assert.ok(allows(apple), `script-src ${allowed} doesn't allow ${apple}`);
});
