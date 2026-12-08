/**
 * Functions run in the page (page.evaluate), so each is self-contained: no closures over this module.
 */

/**
 * Every element whose box reaches past the viewport's sides, or past the sides of the app shell
 * (.cin-shell) it sits in. An element inside a box that clips or scrolls sideways is listed with
 * that box (`clippedBy`) and doesn't count: the box itself is checked instead. The shell, its scroll
 * area, #root, body and html never excuse an element: content they cut off is still a fault.
 * Also lists boxes that scroll sideways without being meant to ([data-scroll-x] marks those that are).
 */
export function overflowProbe(deviceWidth) {
  const SHELL = new Set(['HTML', 'BODY']);
  const isFrame = (el) => SHELL.has(el.tagName) || el.id === 'root' || el.matches('.cin-stage, .cin-shell, .cin-scroll');
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim()
      ? `.${el.className.trim().split(/\s+/).slice(0, 6).join('.')}` : '';
    const text = (el.innerText || el.getAttribute?.('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${cls}${text ? ` "${text}"` : ''}`;
  };
  // The device's width, not innerWidth: on a phone, content wider than the screen widens the layout
  // viewport (and the page is zoomed out to fit), so innerWidth would grow to excuse it
  const vw = deviceWidth ?? window.innerWidth;
  const offenders = [];
  const scrollers = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    // Visually hidden (sr-only) elements: 1px boxes clipped to nothing
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;

    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1 && !el.closest('[data-scroll-x]')) {
      scrollers.push({ element: describe(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
    }

    const shell = el.closest('.cin-shell');
    const bounds = { left: 0, right: vw };
    if (shell && shell !== el) {
      const s = shell.getBoundingClientRect();
      bounds.left = Math.max(0, s.left);
      bounds.right = Math.min(vw, s.right);
    }
    const past = Math.max(r.right - bounds.right, bounds.left - r.left);
    if (past <= 0.5) continue;

    let clippedBy = null;
    for (let a = el.parentElement; a && !isFrame(a); a = a.parentElement) {
      if (getComputedStyle(a).overflowX !== 'visible') { clippedBy = a; break; }
    }
    // A row meant to scroll sideways (data-scroll-x): its chips are past the edge until scrolled to
    if (clippedBy?.hasAttribute('data-scroll-x')) continue;
    offenders.push({
      element: describe(el),
      left: Math.round(r.left),
      right: Math.round(r.right),
      width: Math.round(r.width),
      bounds: `${Math.round(bounds.left)}–${Math.round(bounds.right)}`,
      clippedBy: clippedBy && describe(clippedBy),
    });
  }
  return {
    innerWidth: vw,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    offenders,
    scrollers,
  };
}

/** Text-entry controls (iOS zooms into any under 16px on focus), with their font sizes. */
export function inputsProbe() {
  const NOT_TEXT = new Set(['checkbox', 'radio', 'range', 'file', 'submit', 'button', 'reset', 'color', 'hidden', 'image']);
  return [...document.querySelectorAll('input, select, textarea')]
    .filter((el) => !(el.tagName === 'INPUT' && NOT_TEXT.has(el.type)))
    .filter((el) => !el.disabled && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0)
    .map((el, index) => ({
      index,
      element: `${el.tagName.toLowerCase()}${el.type ? `[type=${el.type}]` : ''}${el.placeholder ? ` "${el.placeholder}"` : ''}${el.getAttribute('aria-label') ? ` [${el.getAttribute('aria-label')}]` : ''}`,
      fontSize: parseFloat(getComputedStyle(el).fontSize),
    }));
}

/** Focus the nth text-entry control (inputsProbe's order); returns the visual viewport's scale. */
export async function focusAndScale(n) {
  const NOT_TEXT = new Set(['checkbox', 'radio', 'range', 'file', 'submit', 'button', 'reset', 'color', 'hidden', 'image']);
  const el = [...document.querySelectorAll('input, select, textarea')]
    .filter((e) => !(e.tagName === 'INPUT' && NOT_TEXT.has(e.type)))
    .filter((e) => !e.disabled && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0)[n];
  el.focus();
  await new Promise((r) => setTimeout(r, 250));
  const scale = window.visualViewport ? window.visualViewport.scale : 1;
  const focused = document.activeElement === el;
  el.blur();
  return { scale, focused };
}

/**
 * Whether `el` is on screen and on top: its centre inside the viewport and inside every box that
 * clips it, and the element hit there is it (or inside it), not something covering it.
 */
export function onScreen(el) {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + Math.min(r.height / 2, 20);
  const vv = window.visualViewport;
  const viewH = vv ? vv.height + vv.offsetTop : window.innerHeight;
  const inside = r.width > 0 && r.height > 0 && x >= 0 && x <= window.innerWidth && y >= 0 && y <= viewH;
  const hit = inside ? document.elementFromPoint(x, y) : null;
  return {
    inside,
    onTop: Boolean(hit && (hit === el || el.contains(hit) || hit.contains(el) && hit.tagName === 'LABEL')),
    hit: hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ').slice(0, 3).join('.')}` : null,
    rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) },
    viewport: { width: window.innerWidth, height: Math.round(viewH) },
  };
}

/**
 * Interactive elements smaller than 44x44 CSS px. Links inside running text are left out
 * (WCAG 2.5.8's inline exception), and so are elements under aria-hidden/inert or not shown.
 * [data-hit-area] marks an element whose hit area a ::before widens past its box (see .cin-hit).
 */
export function touchTargetsProbe() {
  const MIN = 44;
  const sel = 'button, a[href], [role="button"], [role="switch"], [role="radio"], [role="tab"], [role="checkbox"], [role="link"], input[type="checkbox"], input[type="radio"], select, summary';
  const small = [];
  for (const el of document.querySelectorAll(sel)) {
    if (el.closest('[aria-hidden="true"], [inert]')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || el.disabled) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // Shown only when focused, from above the screen (the skip link)
    if (r.bottom <= 0) continue;
    // The flavour wheel's segments: an arc's bounding box isn't its hit area, and the wheel zooms
    // into a group when tapped (FlavourWheel.jsx), so its rings are left out
    if (el.closest('svg')) continue;
    // A link or button in a line of running text (WCAG 2.5.8's inline exception)
    if (/^(A|BUTTON)$/.test(el.tagName) && /^inline/.test(cs.display) && el.parentElement?.tagName === 'P'
      && [...el.parentElement.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())) continue;
    // A box or radio in a label: the label is what gets tapped
    const label = /^(checkbox|radio)$/.test(el.type) ? el.closest('label') : null;
    const box = label ? label.getBoundingClientRect() : r;
    // A hit area widened past the box: measure the ::before that does it
    let w = box.width;
    let h = box.height;
    const before = getComputedStyle(el, '::before');
    if (el.closest('.cin-hit') === el && before.content !== 'none' && before.position === 'absolute') {
      const px = (v) => parseFloat(v) || 0;
      w = r.width - px(before.left) - px(before.right);
      h = r.height - px(before.top) - px(before.bottom);
    }
    if (w + 0.5 < MIN || h + 0.5 < MIN) {
      const text = (el.innerText || el.getAttribute('aria-label') || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 30);
      small.push({ element: `${el.tagName.toLowerCase()}${text ? ` "${text}"` : ''}`, width: Math.round(w), height: Math.round(h) });
    }
  }
  return small;
}

/**
 * Fixed widths over 320px in the page's own style sheets (rules for width/min-width in px) and in
 * style attributes. max-width caps are fine; so are rules for the app shell, which caps itself.
 */
export function fixedWidthsProbe() {
  const found = [];
  const check = (where, style) => {
    for (const prop of ['width', 'min-width']) {
      const v = style.getPropertyValue(prop);
      const m = /^(-?[\d.]+)px$/.exec(v.trim());
      if (m && Math.abs(parseFloat(m[1])) > 320) found.push(`${where} { ${prop}: ${v} }`);
    }
  };
  const walk = (rules, media) => {
    for (const rule of rules) {
      if (rule.cssRules && !rule.selectorText) walk(rule.cssRules, rule.conditionText || media);
      else if (rule.style) check(`${media ? `@media ${media} ` : ''}${rule.selectorText}`, rule.style);
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules, ''); } catch { /* another origin's sheet (fonts) */ }
  }
  // Recharts' ResponsiveContainer writes the width it measured from its 100%-wide box: it follows the box
  for (const el of document.querySelectorAll('[style]')) {
    if (el.closest('.recharts-responsive-container')) continue;
    check(`<${el.tagName.toLowerCase()} style>`, el.style);
  }
  return found;
}

/** Margins below zero that put an element's box past the viewport's sides. */
export function negativeMarginsProbe() {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    const ml = parseFloat(cs.marginLeft);
    const mr = parseFloat(cs.marginRight);
    if (ml >= 0 && mr >= 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < -0.5 || r.right > window.innerWidth + 0.5)) {
      out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 4).join('.')} margin ${cs.marginLeft} ${cs.marginRight}`);
    }
  }
  return out;
}
