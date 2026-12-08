// Unit tests: npm test
// The source rules for a layout locked to the screen (src/styles/global.css, "Viewport lock"): full
// heights are never 100vh alone (dvh/svh, or 100vh only as the fallback line before one), widths
// never 100vw, and Tailwind's h-screen/w-screen (which are 100vh/100vw) aren't used. The viewport
// acceptance test (tests/viewport) checks the rendered result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');

function sources() {
  const files = ['index.html', 'tailwind.config.js'];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (/\.(jsx?|css|html)$/.test(entry.name)) files.push(rel);
    }
  };
  walk('src');
  return files.map((file) => ({ file, lines: fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n') }));
}

/** Lines that break `rule`, as "file:line: text". */
function breaking(rule) {
  const out = [];
  for (const { file, lines } of sources()) {
    lines.forEach((line, i) => { if (rule(line, lines[i + 1] ?? '', file)) out.push(`${file}:${i + 1}: ${line.trim()}`); });
  }
  return out;
}

test('a full height is never 100vh alone: 100vh only as the fallback line before a dvh/svh one', () => {
  assert.deepEqual(breaking((line, next) => {
    // A declaration of 100vh (property: 100vh, or a Tailwind value [100vh]), not prose about it
    if (!/(:\s*|\[)100vh\b/.test(line)) return false;
    // Inline style with both, or a fallback line followed by the dvh/svh line
    if (/\b100[ds]vh\b/.test(line)) return false;
    return !/\b100[ds]vh\b/.test(next);
  }), []);
});

test('no width is set in vw: 100% or clamp() instead', () => {
  assert.deepEqual(breaking((line) => /(width|w-\[)[^;"'`]*\b\d+(\.\d+)?vw\b/i.test(line)), []);
});

test("Tailwind's h-screen, min-h-screen and w-screen (100vh / 100vw) aren't used", () => {
  assert.deepEqual(breaking((line) => /(^|[\s"'`])(min-|max-)?(h|w)-screen\b/.test(line)), []);
});
