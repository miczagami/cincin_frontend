// Unit tests: npm run test:unit
// Builds the app once (about ten seconds) against a Sentry that can't be reached, as in an outage
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('a build whose source map upload fails still succeeds, and its log says the upload failed', (t) => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cincin-upload-'));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    SENTRY_AUTH_TOKEN: 'sntrys_not-a-real-token',
    SENTRY_ORG: 'cincin',
    SENTRY_PROJECT: 'cincin-app',
    SENTRY_URL: 'http://127.0.0.1:9/', // nothing listens there
  };
  delete env.CINCIN_KEEP_SOURCE_MAPS;
  const build = spawnSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], { env, encoding: 'utf8' });

  assert.equal(build.status, 0, build.stderr);
  const log = `${build.stdout}\n${build.stderr}`;
  // The plugin keeps the maps it couldn't upload in a temporary folder, and says where
  for (const [, kept] of log.matchAll(/source maps were kept in (\S+?)\.?\s/g)) {
    t.after(() => fs.rmSync(kept, { recursive: true, force: true }));
  }
  assert.match(log, /^SENTRY SOURCE MAP UPLOAD FAILED: .+$/m);
});
