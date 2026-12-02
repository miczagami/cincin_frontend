// Unit tests: npm run test:unit
// Builds the app (about ten seconds each, two at once) against a Sentry that can't be reached, as in
// an outage
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SENTRY_URL = 'http://127.0.0.1:9/'; // nothing listens there

/**
 * A preload for the build's Node processes that writes each host they reach for to `CINCIN_NETLOG`,
 * one per line, and lets them reach only this machine: were the build to send anything to Sentry,
 * the test would see it, and nothing would leave.
 */
const NETLOG = String.raw`
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const log = (host) => fs.appendFileSync(process.env.CINCIN_NETLOG, host + '\n');
const local = (host) => !host || host === 'localhost' || /^(127\.|::1$|::ffff:127\.)/.test(host);
const refused = (host) => new Error('netlog: ' + host + ' is off limits to the build');

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = typeof args[0] === 'object' && args[0] !== null ? (Array.isArray(args[0]) ? args[0][0] : args[0]) : { host: args[1] };
  const host = options?.host ?? options?.path;
  if (host && !options.path) log(host);
  if (host && !options.path && !local(host)) {
    process.nextTick(() => this.destroy(refused(host)));
    return this;
  }
  return connect.apply(this, args);
};
for (const module of [http, https]) {
  for (const name of ['request', 'get']) {
    const original = module[name];
    module[name] = function (...args) {
      const target = args.find((arg) => typeof arg === 'string' || arg instanceof URL);
      const options = args.find((arg) => typeof arg === 'object' && arg !== null && !(arg instanceof URL));
      const host = target ? new URL(target).hostname : (options?.hostname ?? options?.host);
      if (host) log(String(host).replace(/:\d+$/, ''));
      return original.apply(this, args);
    };
  }
}
if (globalThis.fetch) {
  const fetch = globalThis.fetch;
  globalThis.fetch = function (input, init) {
    const host = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).hostname;
    log(host);
    return local(host) ? fetch.call(this, input, init) : Promise.reject(refused(host));
  };
}
`;

/** Build the app with `env` set; resolves to its exit status, its log and the hosts it reached for. */
function build(t, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cincin-upload-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const preload = path.join(dir, 'netlog.cjs');
  const netlog = path.join(dir, 'hosts.log');
  fs.writeFileSync(preload, NETLOG);
  fs.writeFileSync(netlog, '');
  const outDir = path.join(dir, 'dist');
  const buildEnv = {
    ...process.env,
    SENTRY_AUTH_TOKEN: 'sntrys_not-a-real-token',
    SENTRY_ORG: 'cincin',
    SENTRY_PROJECT: 'cincin-app',
    SENTRY_URL,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require ${preload}`.trim(),
    CINCIN_NETLOG: netlog,
    ...env,
  };
  delete buildEnv.CINCIN_KEEP_SOURCE_MAPS;
  for (const [name, value] of Object.entries(buildEnv)) if (value === undefined) delete buildEnv[name];
  return new Promise((resolve) => {
    const child = spawn('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], { env: buildEnv });
    let log = '';
    child.stdout.on('data', (chunk) => { log += chunk; });
    child.stderr.on('data', (chunk) => { log += chunk; });
    child.on('close', (status) => {
      // The plugin keeps the maps it couldn't upload in a temporary folder, and says where
      for (const [, kept] of log.matchAll(/source maps were kept in (\S+?)\.?\s/g)) fs.rmSync(kept, { recursive: true, force: true });
      const hosts = [...new Set(fs.readFileSync(netlog, 'utf8').split('\n').filter(Boolean))];
      resolve({ status, log, hosts });
    });
  });
}

let withTelemetryOff;
let withConfigAlone;
before(async (t) => {
  [withTelemetryOff, withConfigAlone] = await Promise.all([
    // As a build anywhere should be run: with the Sentry CLI's telemetry switched off from outside too
    build(t, { SENTRY_CLI_NO_TELEMETRY: '1' }),
    // With nothing from outside to switch it off, so only vite.config.js can
    build(t, { SENTRY_CLI_NO_TELEMETRY: undefined, DO_NOT_TRACK: undefined }),
  ]);
});

test('a build whose source map upload fails still succeeds, and its log says the upload failed', () => {
  assert.equal(withTelemetryOff.status, 0, withTelemetryOff.log);
  assert.match(withTelemetryOff.log, /^SENTRY SOURCE MAP UPLOAD FAILED: .+$/m);
});

test('a build that uploads source maps reaches no Sentry host but its own SENTRY_URL, so the CLI sends Sentry no telemetry', () => {
  assert.equal(withConfigAlone.status, 0, withConfigAlone.log);
  const own = new URL(SENTRY_URL).hostname;
  assert.ok(withConfigAlone.hosts.includes(own), `the upload was tried: ${withConfigAlone.hosts.join(', ')}`);
  assert.deepEqual(withConfigAlone.hosts.filter((host) => host !== own && /(^|\.)sentry\.io$/.test(host)), []);
});
