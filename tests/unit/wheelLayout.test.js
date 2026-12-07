// Unit tests: npm run test:unit
// The flavour wheel's geometry (Priority 14): the partition, the zoom, and the label rules, with no
// DOM. The tree is made up for the test: the wheel knows no flavour by name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TAU, partitionWheel, zoomDomain, zoomAngle, interpolateDomain, layoutWheel, radialFlip,
  tangentialFlip, labelHidden, fitText, tapTarget, ariaLabelFor, pointsFor, tint, ringRadii,
  RING_FRACTIONS, MIN_TAP_PX, stepThrough, labelInk, contrastRatio, INK,
} from '../../src/components/wheel/wheelLayout.js';

const leaf = (id) => ({ id, name: `Note ${id}`, level: 'DESCRIPTOR', colour: null, children: [] });
const cluster = (id, colour, leaves) => ({ id, name: `Group ${id}`, level: 'CLUSTER', colour, children: leaves.map(leaf) });
const TREE = {
  id: 'drink:WINE', name: 'Wine', level: 'DRINK', colour: null,
  children: [
    { id: 'o1', name: 'Origin one', level: 'ORIGIN', colour: null, children: [
      cluster('c1', '#D93A3A', ['d1', 'd2', 'd3']),
      cluster('c2', '#8CC63F', ['d4']),
    ] },
    { id: 'o2', name: 'Origin two', level: 'ORIGIN', colour: null, children: [
      cluster('c3', '#8C84C2', ['d5', 'd6', 'd7', 'd8']),
      { id: 'c4', name: 'Group c4', level: 'CLUSTER', colour: '#C99B4A', children: [] },
    ] },
  ],
};
const base = partitionWheel(TREE);
const ring = (level) => base.nodes.filter((n) => n.level === level);
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('every ring of the partition sums to a full turn (2π)', () => {
  for (const level of ['ORIGIN', 'CLUSTER']) {
    close(ring(level).reduce((sum, n) => sum + (n.x1 - n.x0), 0), TAU);
  }
  // The descriptor ring is full but for the cluster with no descriptors, which is a leaf itself
  const c4 = base.byId.get('c4');
  close(ring('DESCRIPTOR').reduce((sum, n) => sum + (n.x1 - n.x0), 0) + (c4.x1 - c4.x0), TAU);
});

test('every descriptor (every leaf) gets the same angle', () => {
  const leaves = [...ring('DESCRIPTOR'), base.byId.get('c4')];
  const angle = TAU / leaves.length;
  for (const n of leaves) close(n.x1 - n.x0, angle);
});

test("each child sits inside its parent's angle range", () => {
  for (const n of base.nodes) {
    if (!n.parentId) continue;
    const parent = base.byId.get(n.parentId);
    assert.ok(n.x0 >= parent.x0 - 1e-9 && n.x1 <= parent.x1 + 1e-9, `${n.id} inside ${parent.id}`);
  }
});

test('the nodes keep the order the tree gives them', () => {
  assert.deepEqual(ring('CLUSTER').map((n) => n.id), ['c1', 'c2', 'c3', 'c4']);
  assert.deepEqual(ring('DESCRIPTOR').map((n) => n.index), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('ring proportions: hub 18%, origin 8%, cluster 26%, descriptor 48% of the radius', () => {
  close(Object.values(RING_FRACTIONS).reduce((a, b) => a + b, 0), 1);
  const r = ringRadii(200);
  assert.deepEqual(r.hub.map(Math.round), [0, 36]);
  assert.deepEqual(r.ORIGIN.map(Math.round), [36, 52]);
  assert.deepEqual(r.CLUSTER.map(Math.round), [52, 104]);
  assert.deepEqual(r.DESCRIPTOR.map(Math.round), [104, 200]);
});

test('fills: clusters their colour, descriptors a tint 55% toward white, origins neutral', () => {
  assert.equal(base.byId.get('c1').fill, '#D93A3A');
  assert.equal(base.byId.get('d1').fill, tint('#D93A3A', 0.55));
  assert.equal(tint('#000000', 0.55), '#8C8C8C');
  assert.equal(base.byId.get('o1').colour, null);
});

test('the radial label flip: upright at 90° and 180°, turned over at 270°', () => {
  assert.equal(radialFlip(Math.PI / 2), false);
  assert.equal(radialFlip(Math.PI), false);
  assert.equal(radialFlip((3 * Math.PI) / 2), true);
  assert.equal(radialFlip(0.1), false);
  assert.equal(radialFlip(TAU - 0.1), true);
});

test('the tangential label flip: turned over along the bottom only', () => {
  assert.equal(tangentialFlip(0), false);
  assert.equal(tangentialFlip(Math.PI), true);
  assert.equal(tangentialFlip(Math.PI / 4), false);
});

test('a label is hidden when its arc is under 1.1 × its font size, and shown at or above', () => {
  assert.equal(labelHidden(10, 10), true);
  assert.equal(labelHidden(10.9, 10), true);
  assert.equal(labelHidden(11, 10), false);
  assert.equal(labelHidden(30, 10), false);
});

test('labels of narrow descriptors are hidden on the full wheel and come back when zoomed in', () => {
  const many = { ...TREE, children: [{ ...TREE.children[0], children: [cluster('cx', '#123456', Array.from({ length: 120 }, (_, i) => `n${i}`))] }] };
  const b = partitionWheel(many);
  const full = layoutWheel(b, zoomDomain(b.byId, null), 150);
  assert.ok(full.filter((s) => s.level === 'DESCRIPTOR').every((s) => s.label.hidden));
  const zoomedIn = layoutWheel(partitionWheel(TREE), zoomDomain(base.byId, 'c1'), 150);
  assert.ok(zoomedIn.filter((s) => s.level === 'DESCRIPTOR').every((s) => !s.label.hidden));
});

test('the poster shows every label, shrinking it to fit', () => {
  const many = { ...TREE, children: [{ ...TREE.children[0], children: [cluster('cx', '#123456', Array.from({ length: 200 }, (_, i) => `n${i}`))] }] };
  const b = partitionWheel(many);
  const poster = layoutWheel(b, [0, TAU], 1000, { showAll: true, poster: true });
  assert.ok(poster.every((s) => !s.label.hidden && s.label.text));
});

test('zooming maps the focused cluster onto the full circle, [0, 2π]', () => {
  const c1 = base.byId.get('c1');
  const domain = zoomDomain(base.byId, 'c1');
  assert.deepEqual(domain, [c1.x0, c1.x1]);
  close(zoomAngle(c1.x0, domain), 0);
  close(zoomAngle(c1.x1, domain), TAU);
  // Its descriptors share the circle; the rest of the wheel falls away
  const laid = layoutWheel(base, domain, 200);
  const shown = laid.filter((s) => s.level === 'DESCRIPTOR').map((s) => s.id);
  assert.deepEqual(shown, ['d1', 'd2', 'd3']);
  for (const s of laid.filter((x) => x.level === 'DESCRIPTOR')) close(s.a1 - s.a0, TAU / 3);
  assert.deepEqual(zoomDomain(base.byId, null), [0, TAU]);
  // A descriptor is no focus
  assert.deepEqual(zoomDomain(base.byId, 'd1'), [0, TAU]);
});

test('the zoom animation starts where it was and ends where it goes', () => {
  assert.deepEqual(interpolateDomain([0, TAU], [1, 2], 0), [0, TAU]);
  assert.deepEqual(interpolateDomain([0, TAU], [1, 2], 1), [1, 2]);
});

test('a tap on a cluster zooms; on a wide descriptor picks it; on a narrow one zooms to its cluster', () => {
  const laid = layoutWheel(base, [0, TAU], 200);
  const by = (id) => laid.find((s) => s.id === id);
  assert.deepEqual(tapTarget(by('c1'), { zoomed: false }), { action: 'zoom', id: 'c1' });
  assert.equal(tapTarget(by('o1'), { zoomed: false }), null);
  const d1 = by('d1');
  assert.ok(d1.arcPx >= MIN_TAP_PX);
  assert.deepEqual(tapTarget(d1, { zoomed: false }), { action: 'select', id: 'd1' });
  const narrow = { ...d1, arcPx: MIN_TAP_PX - 1 };
  assert.deepEqual(tapTarget(narrow, { zoomed: false }), { action: 'zoom', id: 'c1' });
  assert.deepEqual(tapTarget(narrow, { zoomed: true }), { action: 'select', id: 'd1' });
});

test('points and spoken labels: a cluster is 1 point, a descriptor 2', () => {
  assert.equal(pointsFor(base.byId.get('c1')), 1);
  assert.equal(pointsFor(base.byId.get('d1')), 2);
  assert.equal(ariaLabelFor(base.byId.get('c1')), 'Group c1, flavour group, 1 point');
  assert.equal(ariaLabelFor(base.byId.get('d1')), 'Note d1, Group c1, 2 points');
});

test('labels too long for their room are cut with an ellipsis', () => {
  assert.equal(fitText('Short', 200, 10), 'Short');
  assert.equal(fitText('A rather long flavour name', 60, 10), 'A rather…');
  assert.equal(fitText('Anything', 5, 10), '');
});

test('arrow keys step round a ring', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(stepThrough(list, 'a', 1), 'b');
  assert.equal(stepThrough(list, 'c', 1), 'a');
  assert.equal(stepThrough(list, 'a', -1), 'c');
});

test('an empty tree lays out nothing', () => {
  assert.deepEqual(partitionWheel({ id: 'drink:SAKE', children: [] }).nodes, []);
  assert.deepEqual(partitionWheel(null).nodes, []);
});

test('labels take the ink that reads on their fill, at AA (4.5:1) on every colour the server hands out', () => {
  assert.equal(labelInk('#241C18'), INK.LIGHT);
  assert.equal(labelInk('#C6D44A'), INK.DARK);
  // The starter, fault and fallback colours (src/utils/wheelColours.js on the server), and their tints
  const colours = [
    '#D93A3A', '#8A1C3A', '#EE8547', '#F0A865', '#8CC63F', '#8C84C2', '#DB8AB0', '#B9A6DB', '#2AA79E',
    '#4C9E5E', '#C6D44A', '#95A84A', '#C99B4A', '#B7793A', '#8B2A3B', '#A85C4A', '#8E6148', '#B48CCB',
    '#D888B2', '#BE534B', '#B5835A', '#9C9A4B', '#5E9A6E', '#3F8F8F', '#4879A0', '#6F6FB0', '#9563A6',
    '#B05A86', '#A87A45', '#7C8F3E', '#5A8CA0',
  ];
  for (const fill of colours.flatMap((c) => [c, tint(c)])) {
    assert.ok(contrastRatio(fill, labelInk(fill)) >= 4.5, `${fill} with ${labelInk(fill)}`);
  }
  // Every segment carries its ink; origin groups use the theme's
  const { nodes } = partitionWheel(TREE);
  assert.ok(nodes.filter((n) => n.level !== 'ORIGIN').every((n) => n.ink === labelInk(n.fill)));
  assert.ok(nodes.filter((n) => n.level === 'ORIGIN').every((n) => n.ink === null));
});
