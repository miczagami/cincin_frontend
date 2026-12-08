import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The backend the dev server proxies /api to. */
export const API = process.env.VIEWPORT_API ?? 'http://localhost:4000/api';
/** The session and IDs globalSetup made. */
export const FIXTURES_FILE = path.join(ROOT, 'test-results', 'viewport-fixtures.json');
/** Screenshots and findings, one folder per browser and viewport; index.html and report.md on top. */
export const SHOTS_DIR = path.join(ROOT, 'test-results', 'viewports');
