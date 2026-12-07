/**
 * Flavour wheel geometry (Priority 14): pure maths, no React and no DOM, so it can be tested on its
 * own. FlavourWheel.jsx renders what this works out.
 *
 * The tree is the one GET /api/taxonomy/wheel answers: drink → origin groups → clusters →
 * descriptors, each { id, name, level, colour, children }. Nothing here knows any flavour by name.
 *
 * Angles are radians, clockwise from 12 o'clock, as d3-shape's arc() draws them: a point at angle
 * `a` and radius `r` is (r·sin a, −r·cos a) in SVG coordinates (y down).
 */

import { hierarchy, partition } from 'd3-hierarchy';
import { arc as d3Arc } from 'd3-shape';

export const TAU = 2 * Math.PI;

/** Each ring's share of the wheel's radius, from the centre out. They sum to 1. */
export const RING_FRACTIONS = Object.freeze({ hub: 0.18, origin: 0.08, cluster: 0.26, descriptor: 0.48 });

export const PAD_ANGLE = 0.002;
/** A descriptor narrower than this (px, at its outer edge) on the zoomed-out wheel is tapped as its cluster. */
export const MIN_TAP_PX = 24;
/** A label is hidden when the room across it (its arc length at its radius) is under this × its font size. */
export const LABEL_HIDE_FACTOR = 1.1;
/** How much a descriptor's fill is tinted toward white from its cluster's colour. */
export const DESCRIPTOR_TINT = 0.55;
/** Origin groups have no colour of their own. */
export const ORIGIN_FILL = '#3A302A';
/** Rough width of one character as a share of the font size, for fitting labels without measuring. */
const CHAR_WIDTH = 0.56;

export const POINTS = Object.freeze({ CLUSTER: 1, DESCRIPTOR: 2 });

const DEPTH_LEVEL = { 1: 'ORIGIN', 2: 'CLUSTER', 3: 'DESCRIPTOR' };

/** The inner and outer radius of each ring, for a wheel of `radius`. */
export function ringRadii(radius) {
  const hub = radius * RING_FRACTIONS.hub;
  const origin = hub + radius * RING_FRACTIONS.origin;
  const cluster = origin + radius * RING_FRACTIONS.cluster;
  return {
    hub: [0, hub],
    ORIGIN: [hub, origin],
    CLUSTER: [origin, cluster],
    DESCRIPTOR: [cluster, radius],
  };
}

// ─── Colour ───

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `hex` mixed `amount` (0..1) of the way toward white. */
export function tint(hex, amount = DESCRIPTOR_TINT) {
  const rgb = parseHex(hex);
  if (!rgb) return '#DDDDDD';
  const mixed = rgb.map((c) => Math.round(c + (255 - c) * amount));
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** Text colours for a label on a segment: light, or dark where the fill is too light for it. */
export const INK = { LIGHT: '#FFFFFF', DARK: '#1A1A1A' };

function luminance(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two colours, as WCAG works it out (1 to 21). */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The label colour that reads best on `fill`: INK.LIGHT or INK.DARK. */
export function labelInk(fill) {
  return contrastRatio(fill, INK.LIGHT) >= contrastRatio(fill, INK.DARK) ? INK.LIGHT : INK.DARK;
}

// ─── The partition ───

/**
 * Lay the tree out as a sunburst with every descriptor (every leaf) the same angle, and index it.
 * Resolves to { nodes, byId }: one entry per origin group, cluster and descriptor, in drawing order,
 * each { id, name, level, depth, parentId, clusterId, originId, colour, fill, x0, x1, index }.
 * `index` is its place among the nodes of its ring. Pure and deterministic: memoise it per tree.
 */
export function partitionWheel(tree) {
  const nodes = [];
  const byId = new Map();
  if (!tree || !Array.isArray(tree.children) || tree.children.length === 0) return { nodes, byId };

  const root = hierarchy(tree, (d) => d.children).sum((d) => (d.children && d.children.length ? 0 : 1));
  partition().size([TAU, 1])(root);

  const ringCounts = { ORIGIN: 0, CLUSTER: 0, DESCRIPTOR: 0 };
  root.each((n) => {
    if (n.depth === 0 || n.depth > 3) return;
    const level = DEPTH_LEVEL[n.depth];
    const cluster = n.depth === 3 ? n.parent : n.depth === 2 ? n : null;
    const origin = n.depth === 1 ? n : n.depth === 2 ? n.parent : n.parent.parent;
    const clusterColour = cluster?.data.colour || null;
    const entry = {
      id: n.data.id,
      name: n.data.name,
      level,
      depth: n.depth,
      parentId: n.depth > 1 ? n.parent.data.id : null,
      clusterId: cluster ? cluster.data.id : null,
      clusterName: cluster ? cluster.data.name : null,
      originId: origin.data.id,
      colour: clusterColour,
      fill: level === 'ORIGIN' ? ORIGIN_FILL : level === 'CLUSTER' ? (clusterColour || '#888888') : tint(clusterColour),
      x0: n.x0,
      x1: n.x1,
      index: ringCounts[level]++,
    };
    // Origin labels take the theme's text colour; the rest the ink that reads on their fill
    entry.ink = level === 'ORIGIN' ? null : labelInk(entry.fill);
    nodes.push(entry);
    byId.set(entry.id, entry);
  });
  return { nodes, byId };
}

// ─── Zoom ───

/** The angle range shown full circle: the focused cluster's, or the whole wheel's. */
export function zoomDomain(byId, focusId) {
  const focus = focusId ? byId.get(focusId) : null;
  return focus && focus.level !== 'DESCRIPTOR' ? [focus.x0, focus.x1] : [0, TAU];
}

/** An angle of the unzoomed wheel, as drawn with `domain` stretched over the full circle. */
export function zoomAngle(angle, [d0, d1]) {
  const span = d1 - d0;
  if (span <= 0) return 0;
  return Math.max(0, Math.min(TAU, ((angle - d0) / span) * TAU));
}

/** `from` → `to` domains at `t` (0..1) of the way, eased in and out. */
export function interpolateDomain(from, to, t) {
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  return [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e];
}

// ─── Labels ───

/** Whether a radial label at `midAngle` is turned 180° to stay upright: on the left half (past 180°). */
export function radialFlip(midAngle) {
  const a = ((midAngle % TAU) + TAU) % TAU;
  return a > Math.PI + 1e-9;
}

/** Whether a tangential label at `midAngle` is turned 180°: on the bottom half (90°–270°). */
export function tangentialFlip(midAngle) {
  const a = ((midAngle % TAU) + TAU) % TAU;
  return a > Math.PI / 2 && a < (3 * Math.PI) / 2;
}

/** Whether a label with `arcLength` of room across it is hidden at `fontSize`. */
export function labelHidden(arcLength, fontSize) {
  return arcLength < LABEL_HIDE_FACTOR * fontSize;
}

/** `text` cut to fit `maxPx` at `fontSize` (estimated, ending in … when cut), or '' if none fits. */
export function fitText(text, maxPx, fontSize) {
  const room = Math.floor(maxPx / (fontSize * CHAR_WIDTH));
  if (room >= text.length) return text;
  if (room < 3) return '';
  return `${text.slice(0, room - 1).trimEnd()}…`;
}

export function textWidth(text, fontSize) {
  return text.length * fontSize * CHAR_WIDTH;
}

const deg = (rad) => (rad * 180) / Math.PI;

/** The SVG transform of a label read along the radius, outward, centred at `radius`. */
export function radialTransform(midAngle, radius) {
  return `rotate(${deg(midAngle) - 90}) translate(${radius},0)${radialFlip(midAngle) ? ' rotate(180)' : ''}`;
}

/** The SVG transform of a label read across the radius, centred at `radius`. */
export function tangentialTransform(midAngle, radius) {
  return `rotate(${deg(midAngle)}) translate(0,${-radius})${tangentialFlip(midAngle) ? ' rotate(180)' : ''}`;
}

/** An arc at `radius` from a0 to a1 for a textPath, drawn so its text stays upright. */
export function textArcPath(a0, a1, radius) {
  const end = Math.min(a1, a0 + TAU - 1e-3);
  const point = (a) => `${(radius * Math.sin(a)).toFixed(2)},${(-radius * Math.cos(a)).toFixed(2)}`;
  const large = end - a0 > Math.PI ? 1 : 0;
  // Along the bottom, run counter-clockwise, or the text would hang upside down
  return tangentialFlip((a0 + end) / 2) && end - a0 < Math.PI * 1.5
    ? `M${point(end)}A${radius},${radius} 0 ${large} 0 ${point(a0)}`
    : `M${point(a0)}A${radius},${radius} 0 ${large} 1 ${point(end)}`;
}

/** Font sizes for a wheel of `radius`. The poster's scale with it; on screen they stay readable. */
export function fontSizes(radius, { poster = false } = {}) {
  if (poster) return { ORIGIN: radius * 0.022, CLUSTER: radius * 0.026, DESCRIPTOR: radius * 0.02 };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return {
    ORIGIN: clamp(radius * 0.03, 8, 11),
    CLUSTER: clamp(radius * 0.042, 10, 14),
    DESCRIPTOR: clamp(radius * 0.036, 9, 12),
  };
}

function labelFor(seg, ring, size, { showAll }) {
  const [r0, r1] = ring;
  const rMid = (r0 + r1) / 2;
  const span = seg.a1 - seg.a0;
  const across = span * rMid; // room across a radial label, or along a tangential one
  const thickness = r1 - r0 - 8;
  let fontSize = size;
  if (showAll) fontSize = Math.max(4, Math.min(size, across / (LABEL_HIDE_FACTOR + 0.05)));

  if (seg.level === 'ORIGIN') {
    const text = fitText(seg.name, across - 8, fontSize);
    return {
      kind: 'path', text, fontSize,
      hidden: !text || (!showAll && labelHidden(across, fontSize)),
      path: textArcPath(seg.a0, seg.a1, rMid - fontSize * 0.35),
    };
  }

  // A cluster label reads across the ring when the arc has room for it, else along the radius
  if (seg.level === 'CLUSTER' && across >= textWidth(seg.name, fontSize) + 12) {
    return {
      kind: 'tangential', text: seg.name, fontSize, hidden: false,
      transform: tangentialTransform(seg.mid, rMid),
    };
  }
  const text = fitText(seg.name, thickness, fontSize);
  return {
    kind: 'radial', text, fontSize,
    hidden: !text || (!showAll && labelHidden(across, fontSize)),
    transform: radialTransform(seg.mid, rMid),
  };
}

// ─── Layout ───

const arcMaker = d3Arc().padAngle(PAD_ANGLE).padRadius((d) => d.padRadius);

/**
 * The wheel as drawn with `domain` (zoomDomain, or one between two while zooming) at `radius`: one
 * segment per node still visible, each its node plus { a0, a1, mid, r0, r1, arcPx, d, label }.
 * `arcPx` is its arc length at its outer radius (how wide it is to tap). `showAll` (the poster)
 * shrinks labels to fit rather than hiding them.
 */
export function layoutWheel(base, domain, radius, { showAll = false, poster = false } = {}) {
  const rings = ringRadii(radius);
  const sizes = fontSizes(radius, { poster });
  const out = [];
  for (const node of base.nodes) {
    const a0 = zoomAngle(node.x0, domain);
    const a1 = zoomAngle(node.x1, domain);
    if (a1 - a0 < 1e-4) continue;
    const [r0, r1] = rings[node.level];
    const seg = { ...node, a0, a1, mid: (a0 + a1) / 2, r0, r1, arcPx: (a1 - a0) * r1 };
    seg.d = arcMaker({ innerRadius: r0, outerRadius: r1, startAngle: a0, endAngle: a1, padRadius: radius });
    seg.label = labelFor(seg, [r0, r1], sizes[node.level], { showAll });
    out.push(seg);
  }
  return out;
}

// ─── Picking ───

/**
 * What a tap on `seg` does: { action: 'zoom', id } to zoom into a cluster (and pick it), or
 * { action: 'select', id } to pick a descriptor. On the zoomed-out wheel a descriptor too narrow to
 * tap (under MIN_TAP_PX at its outer edge) is tapped as its cluster. Origin groups do nothing.
 */
export function tapTarget(seg, { zoomed }) {
  if (!seg || seg.level === 'ORIGIN') return null;
  if (seg.level === 'CLUSTER') return { action: 'zoom', id: seg.id };
  if (!zoomed && seg.arcPx < MIN_TAP_PX) return { action: 'zoom', id: seg.clusterId };
  return { action: 'select', id: seg.id };
}

/** The label a screen reader hears for a node: "Red fruit, flavour group, 1 point". */
export function ariaLabelFor(node) {
  if (node.level === 'CLUSTER') return `${node.name}, flavour group, ${POINTS.CLUSTER} point`;
  return `${node.name}, ${node.clusterName}, ${POINTS.DESCRIPTOR} points`;
}

/** How many points a pick of `node` is worth (before any producer bonus, which isn't known yet). */
export function pointsFor(node) {
  return node ? POINTS[node.level] || 0 : 0;
}

/** The next (+1) or previous (−1) of `segments` from `id`, going round. */
export function stepThrough(segments, id, step) {
  if (segments.length === 0) return null;
  const at = segments.findIndex((s) => s.id === id);
  if (at < 0) return segments[0].id;
  return segments[(at + step + segments.length) % segments.length].id;
}
