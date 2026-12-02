// Unit tests: npm run test:unit
// Builds the app once (about ten seconds) with its source maps kept, as Sentry's upload sees them
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SourceMap } from 'node:module';
import { servedSourceMapProblems } from '../../build/sourceMapCheck.js';

let outDir;
const scripts = () => fs.readdirSync(path.join(outDir, 'assets')).filter((file) => file.endsWith('.js'));
const read = (file) => fs.readFileSync(path.join(outDir, 'assets', file), 'utf8');

before(() => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cincin-maps-'));
  const env = { ...process.env, CINCIN_KEEP_SOURCE_MAPS: '1' };
  delete env.SENTRY_AUTH_TOKEN; // never upload from a test
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { env, stdio: 'pipe' });
});
after(() => fs.rmSync(outDir, { recursive: true, force: true }));

test('every script carries a debug ID, and its source map the same one, so Sentry can pair them', () => {
  assert.ok(scripts().length > 0);
  const unpaired = scripts().filter((file) => {
    const debugId = read(file).match(/\/\/# debugId=([0-9a-f-]{36})/)?.[1];
    const mapFile = path.join(outDir, 'assets', `${file}.map`);
    const map = fs.existsSync(mapFile) && JSON.parse(fs.readFileSync(mapFile, 'utf8'));
    // The SDK reads the ID from the running script itself, through the snippet the plugin adds
    return !debugId || !map || map.debug_id !== debugId || !read(file).includes(`"sentry-dbid-${debugId}"`);
  });
  assert.deepEqual(unpaired, []);
});

test("a position in the minified bundle maps back to the app's original source file and line", () => {
  // reportError's console line, found in the bundle and looked up in its map
  const file = scripts().find((name) => read(name).includes('[reportError]'));
  assert.ok(file, 'reportError is in the bundle');
  const code = read(file);
  const offset = code.indexOf('[reportError]');
  const lineNumber = code.slice(0, offset).split('\n').length - 1;
  const column = offset - (code.lastIndexOf('\n', offset) + 1);
  const map = new SourceMap(JSON.parse(fs.readFileSync(path.join(outDir, 'assets', `${file}.map`), 'utf8')));
  const original = map.findEntry(lineNumber, column);
  assert.match(original.originalSource ?? '', /src\/services\/errorReporting\.js$/);
  const sourceLine = fs.readFileSync('src/services/errorReporting.js', 'utf8').split('\n').findIndex((line) => line.includes('[reportError]'));
  assert.equal(original.originalLine, sourceLine);
});

test('the scripts point browsers at no source map, and a build that kept its maps fails the deploy check', () => {
  assert.deepEqual(scripts().filter((file) => /sourceMappingURL=/.test(read(file))), []);
  assert.ok(servedSourceMapProblems(outDir).some((problem) => problem.endsWith('is a source map')));
});
