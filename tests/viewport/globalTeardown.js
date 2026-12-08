/**
 * Builds test-results/viewports/index.html (a grid of every route × viewport, per browser, with
 * each screen's findings) and report.md (the findings alone) from what the tests wrote.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SHOTS_DIR } from './paths.js';
import { VIEWPORTS } from './viewports.js';
import { ROUTES } from './routes.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** What is wrong on one screen, as lines of text. */
function findings(r) {
  const out = [];
  if (r.scrollWidth > r.innerWidth) out.push(`scrollWidth ${r.scrollWidth} > innerWidth ${r.innerWidth}`);
  for (const o of r.offenders ?? []) {
    out.push(`${o.clippedBy ? '(clipped) ' : ''}past edge: ${o.element} [${o.left}–${o.right}, bounds ${o.bounds}]${o.clippedBy ? ` in ${o.clippedBy}` : ''}`);
  }
  for (const s of r.scrollers ?? []) out.push(`scrolls sideways: ${s.element} (${s.scrollWidth} > ${s.clientWidth})`);
  for (const i of r.inputs ?? []) {
    if (i.fontSize < 16) out.push(`input font ${i.fontSize}px: ${i.element}`);
    if (i.scale !== undefined && i.scale !== 1) out.push(`zoomed to ${i.scale} on focus: ${i.element}`);
  }
  for (const t of r.smallTargets ?? []) out.push(`target ${t.width}x${t.height}: ${t.element}`);
  for (const f of r.fixedWidths ?? []) out.push(`fixed width: ${f}`);
  for (const m of r.negativeMargins ?? []) out.push(`negative margin: ${m}`);
  if (r.cta && !(r.cta.inside && r.cta.onTop)) out.push(`primary action not reachable: ${JSON.stringify(r.cta.rect)} hit ${r.cta.hit}`);
  if (r.keyboard) {
    if (!r.keyboard.field.inside) out.push('keyboard: focused field out of view');
    for (const b of r.keyboard.bars) if (!b.inside) out.push(`keyboard: bottom bar hidden ${JSON.stringify(b.rect)}`);
  }
  return out;
}

export default async function globalTeardown() {
  if (!fs.existsSync(SHOTS_DIR)) return;
  const browsers = fs.readdirSync(SHOTS_DIR).filter((d) => fs.statSync(path.join(SHOTS_DIR, d)).isDirectory());
  const read = (b, v, r) => {
    const file = path.join(SHOTS_DIR, b, v, `${r}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  };

  let html = `<!doctype html><meta charset="utf-8"><title>Viewport grid</title>
<style>
  body { font: 13px system-ui, sans-serif; background: #111; color: #ddd; margin: 16px; }
  table { border-collapse: collapse; } th, td { border: 1px solid #333; padding: 6px; vertical-align: top; }
  th { position: sticky; top: 0; background: #222; } td.route { position: sticky; left: 0; background: #1a1a1a; font-weight: 600; }
  img { display: block; max-width: 220px; max-height: 260px; background: #000; }
  .bad { outline: 3px solid #e5484d; } ul { margin: 4px 0 0; padding-left: 16px; max-width: 220px; color: #f99; font-size: 11px; }
  h2 { margin-top: 32px; }
</style><h1>Viewport grid</h1><p>Every route × viewport. Red outline: findings (listed under the shot). Click a shot for full size.</p>`;
  let md = '# Viewport findings\n';
  let total = 0;

  for (const b of browsers) {
    html += `<h2>${esc(b)}</h2><table><tr><th>route</th>${VIEWPORTS.map((v) => `<th>${esc(v.name)}</th>`).join('')}</tr>`;
    md += `\n## ${b}\n`;
    for (const route of ROUTES) {
      html += `<tr><td class="route">${esc(route.name)}</td>`;
      for (const v of VIEWPORTS) {
        const r = read(b, v.name, route.name);
        const shot = `${b}/${v.name}/${route.name}.png`;
        if (!r) { html += '<td>—</td>'; continue; }
        const f = findings(r);
        total += f.length;
        if (f.length) md += `\n### ${route.name} @ ${v.name}${r.url !== r.path.split('?')[0] ? ` (at ${r.url})` : ''}\n${f.map((l) => `- ${l}`).join('\n')}\n`;
        html += `<td><a href="${esc(encodeURI(shot))}"><img loading="lazy" class="${f.length ? 'bad' : ''}" src="${esc(encodeURI(shot))}"></a>`
          + (f.length ? `<ul>${f.slice(0, 8).map((l) => `<li>${esc(l)}</li>`).join('')}${f.length > 8 ? `<li>… ${f.length - 8} more</li>` : ''}</ul>` : '')
          + '</td>';
      }
      html += '</tr>';
    }
    html += '</table>';
  }
  if (!total) md += '\nNo findings.\n';
  fs.writeFileSync(path.join(SHOTS_DIR, 'index.html'), html);
  fs.writeFileSync(path.join(SHOTS_DIR, 'report.md'), md);
}
