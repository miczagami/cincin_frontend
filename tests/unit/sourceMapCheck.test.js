// Unit tests: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { servedSourceMapProblems } from '../../build/sourceMapCheck.js';

/** A build output directory holding `files` ({ relative path: contents }). */
function buildOutput(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cincin-dist-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), contents);
  }
  return dir;
}

test('a build whose maps were uploaded and removed, with no sourceMappingURL left, serves no source maps', (t) => {
  const dir = buildOutput(t, {
    'index.html': '<script type="module" src="/assets/index-abc.js"></script>',
    'assets/index-abc.js': 'console.log(1);\n//# debugId=0b1c2d3e-0000-4000-8000-000000000000\n',
    'sw.js': 'self.addEventListener("fetch",()=>{});',
  });
  assert.deepEqual(servedSourceMapProblems(dir), []);
});

test('a source map left in the build output, at any depth, is named', (t) => {
  const dir = buildOutput(t, { 'assets/index-abc.js': 'console.log(1);', 'assets/index-abc.js.map': '{}', 'sw.mjs.map': '{}' });
  assert.deepEqual(servedSourceMapProblems(dir).sort(), ['assets/index-abc.js.map is a source map', 'sw.mjs.map is a source map']);
});

test('a script that still points browsers at a source map is named', (t) => {
  const dir = buildOutput(t, { 'assets/index-abc.js': 'console.log(1);\n//# sourceMappingURL=index-abc.js.map\n', 'sw.mjs': 'x;\n//# sourceMappingURL=data:application/json;base64,e30=' });
  assert.deepEqual(servedSourceMapProblems(dir).sort(), ['assets/index-abc.js references a source map (sourceMappingURL)', 'sw.mjs references a source map (sourceMappingURL)']);
});
