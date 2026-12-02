/**
 * Checks that a build output directory serves no source maps: the static site publishes all of
 * `dist/`, and a source map there would hand anyone the app's original source. The maps are
 * made during the build, uploaded to Sentry and left out of the output (vite.config.js).
 *
 * Run by `npm run build`: `node build/sourceMapCheck.js dist` fails the build on any problem.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Every file under `dir`, as a path relative to it with / between its parts. */
function filesUnder(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep).join('/'));
}

/** What in the build output at `dir` would serve a source map, one line each; empty when nothing does. */
export function servedSourceMapProblems(dir) {
  return filesUnder(dir).flatMap((file) => {
    if (file.endsWith('.map')) return [`${file} is a source map`];
    if (/\.(m?js|css)$/.test(file) && /[#@]\s*sourceMappingURL=/.test(fs.readFileSync(path.join(dir, file), 'utf8'))) {
      return [`${file} references a source map (sourceMappingURL)`];
    }
    return [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'dist';
  const problems = servedSourceMapProblems(dir);
  if (problems.length) {
    console.error(`The build in ${dir} would serve source maps:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`No source maps are served from ${dir}.`);
}
