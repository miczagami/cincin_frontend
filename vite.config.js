/**
 * Vite config. The service worker (offline caching and push) is src/sw.js.
 */

import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { sentryVitePlugin } from '@sentry/bundler-plugins/vite';
import { policyForBuild } from './build/contentSecurityPolicy.js';
import { sentryBuildErrorHandler } from './build/sentryBuildErrors.js';

const CSP_HEADER = 'Content-Security-Policy-Report-Only';

/**
 * Adds the CSP to the built _headers file (public/_headers, which Sevalla applies at the edge) as
 * a rule for every path. Sevalla matches the requested path, so deep links answered by the SPA
 * fallback in _redirects get it too. See documentation/CONTENT-SECURITY-POLICY.md.
 */
function contentSecurityPolicyHeader(policy) {
  const header = `${CSP_HEADER}: ${policy}`;
  return {
    name: 'content-security-policy-header',
    apply: 'build',
    // An installed app's worker serves every page from its precached index.html, with the headers it
    // was fetched with. A fingerprint of the header makes index.html change with it, so the worker
    // fetches it again, with the new header, whenever the policy (or report-only/enforcing) changes.
    transformIndexHtml: () => [{
      tag: 'meta',
      attrs: { name: 'cincin-csp', content: createHash('sha256').update(header).digest('base64') },
      injectTo: 'head',
    }],
    writeBundle({ dir }) {
      const headersFile = path.join(dir, '_headers');
      const rules = fs.readFileSync(headersFile, 'utf8'); // public/_headers, copied in
      fs.writeFileSync(headersFile, `${rules.trimEnd()}\n\n/*\n  ${header}\n`);
    },
  };
}

/**
 * Source maps for Sentry (src/services/errorMonitoring.js): the Sentry plugin gives each script
 * and its map a matching debug ID, uploads the maps when SENTRY_AUTH_TOKEN is set (the Sevalla
 * build), and leaves them out of dist/ either way, so the static site never serves them.
 * `npm run build` then checks dist/ for any map left behind (build/sourceMapCheck.js).
 * CINCIN_KEEP_SOURCE_MAPS=1 keeps the maps in the output, to check them locally; that build
 * fails the check, so it can't be deployed. SENTRY_* are the Sevalla build's own variables, never
 * VITE_*, so the token stays out of the bundle.
 */
function sentrySourceMaps(env) {
  const authToken = process.env.SENTRY_AUTH_TOKEN;
  // The plugin uploads through the Sentry CLI's library, which sends its own telemetry (the org,
  // the project and local paths) to Sentry's account in the US region. Its only off switch is this
  // variable, which it reads when it runs, so setting it here covers every build. The app's data
  // stays in the EU region only.
  process.env.SENTRY_CLI_NO_TELEMETRY = '1';
  return sentryVitePlugin({
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT,
    authToken,
    // The plugin would otherwise report its own errors and timings to Sentry's account. This
    // switches off only the plugin's own client, not the CLI's above.
    telemetry: false,
    // A failed upload warns in the build log and lets the deploy go on (build/sentryBuildErrors.js)
    errorHandler: sentryBuildErrorHandler(),
    // Unset, the plugin names the release after the git commit when it can tell
    release: { name: env.VITE_SENTRY_RELEASE || undefined, create: Boolean(authToken) },
    sourcemaps: { upload: Boolean(authToken), delete: process.env.CINCIN_KEEP_SOURCE_MAPS !== '1' },
    // The app uses neither tracing nor session replay, so their code is left out of the bundle
    bundleSizeOptimizations: {
      excludeDebugStatements: true,
      excludeTracing: true,
      excludeReplayIframe: true,
      excludeReplayShadowDom: true,
      excludeReplayWorker: true,
    },
  });
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const policy = policyForBuild(env, fs.readFileSync('index.html', 'utf8'));
  return {
    plugins: [
      react(),
      contentSecurityPolicyHeader(policy),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'brand/*.svg'],
        manifest: {
          name: 'CinCin — play your palate',
          short_name: 'CinCin',
          description: 'Turn any bottle into a multiplayer guessing game.',
          theme_color: '#241C18',
          background_color: '#241C18',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        // One service worker for offline caching and push: src/sw.js, built by Vite so it
        // can read the VITE_FIREBASE_* build variables
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.js',
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          // Sentry doesn't run in the worker, so it gets no source map (which nothing would remove)
          sourcemap: false,
        },
      }),
      // Last, as the Sentry docs ask, so it sees the final scripts
      sentrySourceMaps(env),
    ],
    // Made for the upload, with no sourceMappingURL comment in the scripts
    build: { sourcemap: 'hidden' },
    // vite preview serves the built app under the same policy as Sevalla, so the pwa tests run under it
    preview: { headers: { [CSP_HEADER]: policy } },
    server: {
      port: 3000,
      proxy: {
        '/api': { target: 'http://localhost:4000', changeOrigin: true },
        '/socket.io': { target: 'http://localhost:4000', changeOrigin: true, ws: true },
      },
    },
    resolve: { alias: { '@': '/src' } },
  };
});
