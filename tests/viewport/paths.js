import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The backend the dev server proxies /api to. */
export const API = process.env.VIEWPORT_API ?? 'http://localhost:4000/api';
/**
 * Screenshots and findings, one folder per browser and viewport; index.html and report.md on top.
 * Outside test-results/, which every Playwright run (npm run test:e2e too) empties as it starts.
 */
export const SHOTS_DIR = path.join(ROOT, 'viewport-results');
/** The session and IDs globalSetup made. */
export const FIXTURES_FILE = path.join(SHOTS_DIR, 'fixtures.json');
