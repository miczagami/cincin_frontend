// Component tests: npm run test:components
// The flavour wheel picker (Priority 14): taps, points, claimed notes and the keyboard path. The
// tree is made up for the test; the wheel knows no flavour by name.
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, screen, act } from '@testing-library/react';
import FlavourWheel from '../../src/components/wheel/FlavourWheel';

const leaf = (id) => ({ id, name: `Note ${id}`, level: 'DESCRIPTOR', colour: null, children: [] });
const cluster = (id, colour, leaves) => ({ id, name: `Group ${id}`, level: 'CLUSTER', colour, children: leaves.map(leaf) });
const TREE = {
  id: 'drink:WINE', name: 'Wine', level: 'DRINK', colour: null,
  children: [
    { id: 'origin:o1', name: 'Origin one', level: 'ORIGIN', colour: null, children: [
      cluster('c1', '#D93A3A', ['d1', 'd2']),
      cluster('c2', '#8CC63F', ['d3', 'd4']),
    ] },
    { id: 'origin:o2', name: 'Origin two', level: 'ORIGIN', colour: null, children: [
      cluster('c3', '#8C84C2', ['d5', 'd6']),
    ] },
  ],
};

const seg = (container, id) => container.querySelector(`[data-node-id="${id}"]`);
const allButton = () => screen.queryByRole('button', { name: '← All' });

function renderPicker(props = {}) {
  const onSelect = vi.fn();
  const utils = render(<FlavourWheel tree={TREE} variant="picker" size={400} onSelect={onSelect} {...props} />);
  return { ...utils, onSelect };
}

describe('FlavourWheel picker', () => {
  test('draws the whole tree as one group, with a spoken label for each pickable segment', () => {
    const { container } = renderPicker();
    expect(screen.getByRole('group', { name: 'Wine flavour wheel' })).toBeTruthy();
    expect(seg(container, 'c1').getAttribute('aria-label')).toBe('Group c1, flavour group, 1 point');
    expect(seg(container, 'd1').getAttribute('aria-label')).toBe('Note d1, Group c1, 2 points');
    // Origin groups can't be picked
    expect(seg(container, 'origin:o1').getAttribute('role')).toBeNull();
    expect(container.textContent).toContain('play your palate');
  });

  test('tapping a cluster picks it at 1 point and zooms into it', () => {
    const { container, onSelect } = renderPicker();
    expect(seg(container, 'd3')).toBeTruthy();
    fireEvent.click(seg(container, 'c1'));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', name: 'Group c1', level: 'CLUSTER', points: 1 }));
    // Zoomed: the cluster fills the wheel, the rest falls away, and "← All" zooms out
    expect(seg(container, 'd3')).toBeNull();
    expect(seg(container, 'd1')).toBeTruthy();
    expect(allButton()).toBeTruthy();
    fireEvent.click(allButton());
    expect(seg(container, 'd3')).toBeTruthy();
    expect(allButton()).toBeNull();
  });

  test('tapping a descriptor picks it at 2 points', () => {
    const { container, onSelect } = renderPicker();
    fireEvent.click(seg(container, 'd4'));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'd4', level: 'DESCRIPTOR', clusterName: 'Group c2', points: 2 }));
    // A wide descriptor is picked without zooming
    expect(allButton()).toBeNull();
  });

  test('the picked segment is outlined and the rest of the wheel fades', () => {
    const { container } = renderPicker({ selectedId: 'd1' });
    expect(seg(container, 'd1').getAttribute('opacity')).toBe('1');
    expect(seg(container, 'd2').getAttribute('opacity')).toBe('0.45');
    expect(seg(container, 'd1').getAttribute('aria-pressed')).toBe('true');
  });

  test('a claimed (dimmed) note is greyed out and cannot be picked', () => {
    const { container, onSelect } = renderPicker({ dimmedIds: new Set(['d1', 'c2']) });
    const d1 = seg(container, 'd1');
    expect(d1.getAttribute('opacity')).toBe('0.3');
    fireEvent.click(d1);
    expect(onSelect).not.toHaveBeenCalled();
    // It is out of the keyboard path too
    expect(d1.getAttribute('role')).toBeNull();
    // A claimed cluster can still be zoomed into, but isn't picked
    fireEvent.click(seg(container, 'c2'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(allButton()).toBeTruthy();
    expect(seg(container, 'c2').getAttribute('aria-label')).toBe('Group c2, flavour group, already claimed, zoom in');
  });

  test('the keyboard path: one tab stop per ring, arrows, Enter and Escape', () => {
    const { container, onSelect } = renderPicker();
    const clusterStops = [...container.querySelectorAll('[data-level="CLUSTER"][tabindex="0"]')];
    const descriptorStops = [...container.querySelectorAll('[data-level="DESCRIPTOR"][tabindex="0"]')];
    expect(clusterStops.map((el) => el.dataset.nodeId)).toEqual(['c1']);
    expect(descriptorStops.map((el) => el.dataset.nodeId)).toEqual(['d1']);

    // Tab lands on the first cluster; the arrows step round the ring
    seg(container, 'c1').focus();
    fireEvent.keyDown(document.activeElement, { key: 'ArrowRight' });
    expect(document.activeElement.dataset.nodeId).toBe('c2');
    fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft' });
    expect(document.activeElement.dataset.nodeId).toBe('c3');
    expect(seg(container, 'c3').getAttribute('tabindex')).toBe('0');

    // Enter picks and zooms; Escape zooms out
    fireEvent.keyDown(document.activeElement, { key: 'Enter' });
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'c3', points: 1 }));
    expect(seg(container, 'd1')).toBeNull();
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(seg(container, 'd1')).toBeTruthy();

    // In the descriptor ring, Enter picks the note
    seg(container, 'd1').focus();
    fireEvent.keyDown(document.activeElement, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement, { key: 'Enter' });
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'd2', points: 2 }));
  });

  test('the hub zooms out when zoomed in', () => {
    const { container } = renderPicker();
    fireEvent.click(seg(container, 'c1'));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out to every flavour group' }));
    expect(seg(container, 'd3')).toBeTruthy();
  });

  test('a new key (the next turn) starts with the wheel zoomed out', () => {
    const { container, rerender } = renderPicker();
    fireEvent.click(seg(container, 'c1'));
    rerender(<FlavourWheel key="turn-2" tree={TREE} variant="picker" size={400} onSelect={() => {}} />);
    expect(seg(container, 'd3')).toBeTruthy();
  });
});

describe('the zoom animation', () => {
  beforeEach(() => {
    window.__reduceMotion = false;
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    window.__reduceMotion = true;
  });

  test('zooms over 300ms', () => {
    const { container } = renderPicker();
    fireEvent.click(seg(container, 'c1'));
    // Mid-zoom, the rest of the wheel is still on its way out
    act(() => { vi.advanceTimersByTime(100); });
    expect(seg(container, 'd3')).toBeTruthy();
    // Labels are left out mid-zoom, and back once it settles
    expect(seg(container, 'c1').querySelector('text')).toBeNull();
    act(() => { vi.advanceTimersByTime(300); });
    expect(seg(container, 'd3')).toBeNull();
    expect(seg(container, 'c1').querySelector('text').textContent).toBe('Group c1');
  });

  test('with reduced motion, jumps straight there', () => {
    window.__reduceMotion = true;
    const { container } = renderPicker();
    fireEvent.click(seg(container, 'c1'));
    expect(seg(container, 'd3')).toBeNull();
  });
});

describe('FlavourWheel reveal and profile', () => {
  test('reveal: found, missed and wrong at full strength, everything else faded', () => {
    const { container } = render(
      <FlavourWheel tree={TREE} variant="reveal" size={400} reveal={{ d1: 'found', d4: 'missed', c3: 'wrong' }} />,
    );
    expect(seg(container, 'd1').getAttribute('opacity')).toBe('1');
    expect(seg(container, 'd4').getAttribute('opacity')).toBe('1');
    expect(seg(container, 'c3').getAttribute('opacity')).toBe('1');
    expect(seg(container, 'd2').getAttribute('opacity')).toBe('0.25');
    // Taps zoom, and pick nothing
    fireEvent.click(seg(container, 'c1'));
    expect(seg(container, 'd3')).toBeNull();
  });

  test('profile: strength is 0.2 + 0.8 × the hit rate, with its legend', () => {
    const { container } = render(<FlavourWheel tree={TREE} variant="profile" size={400} heat={{ c1: 1, d2: 0.5 }} />);
    expect(seg(container, 'c1').getAttribute('opacity')).toBe('1');
    expect(Number(seg(container, 'd2').getAttribute('opacity'))).toBeCloseTo(0.6);
    expect(seg(container, 'c2').getAttribute('opacity')).toBe('0.2');
    expect(container.textContent).toContain('Hit rate: low');
    expect(container.textContent).toContain('high');
  });
});
