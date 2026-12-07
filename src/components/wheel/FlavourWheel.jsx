/**
 * FlavourWheel (Priority 14): the flavour taxonomy drawn as a wheel, from the tree
 * GET /api/taxonomy/wheel answers. Every name on it comes from that tree.
 *
 * Rings from the centre: the hub (logo, "play your palate"), origin groups (labels on the curve,
 * never picked), clusters (1 point) and descriptors (2 points). The geometry is worked out by
 * wheelLayout.js; this file draws it and handles taps and keys.
 *
 * variant
 *   picker  — pick a guess: a cluster zooms in and is picked, a descriptor is picked (onSelect)
 *   reveal  — a game's results: `reveal` { [nodeId]: 'found' | 'missed' | 'wrong' }
 *   profile — the Palate Profile: `heat` { [nodeId]: 0..1 } sets each segment's strength
 *   poster  — static, every label shown, 2000px
 *
 * Reset the zoom and focus (a pass-the-phone turn change) by changing the component's `key`.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  partitionWheel, zoomDomain, interpolateDomain, layoutWheel, ringRadii, tapTarget, ariaLabelFor,
  pointsFor, stepThrough,
} from './wheelLayout';
import { LOGO_PATHS, MARK_BOX } from '../brand/logoPaths';
import { colors, palette } from '../../theme/brand';

const MAX_SIZE = 560;
const POSTER_SIZE = 2000;
const ZOOM_MS = 300;

const SEPARATOR = colors.espresso;
const SELECTED = colors.gold; // the app's one accent
const WRONG = colors.red;
const ORIGIN_TEXT = colors.text;

const EMPTY_SET = new Set();
const EMPTY = {};

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** The container's width (px), kept up to date. */
function useWidth(ref, fixed) {
  const [width, setWidth] = useState(fixed || 0);
  useEffect(() => {
    if (fixed || !ref.current) return undefined;
    const el = ref.current;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, fixed]);
  return fixed || width;
}

/** `target` domain, reached over ZOOM_MS (at once with reduced motion, or the first time). */
function useAnimatedDomain(target) {
  const [domain, setDomain] = useState(target);
  const current = useRef(target);
  const frame = useRef(0);
  useEffect(() => {
    cancelAnimationFrame(frame.current);
    const from = current.current;
    if (from[0] === target[0] && from[1] === target[1]) return undefined;
    if (prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') {
      current.current = target;
      setDomain(target);
      return undefined;
    }
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / ZOOM_MS);
      const next = t < 1 ? interpolateDomain(from, target, t) : target;
      current.current = next;
      setDomain(next);
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [target]);
  return domain;
}

function Hub({ radius, zoomed, interactive, onZoomOut }) {
  const s = (radius * 1.05) / MARK_BOX.w;
  const markHeight = MARK_BOX.h * s;
  const fontSize = Math.max(7, radius * 0.17);
  const canZoomOut = interactive && zoomed;
  return (
    <g
      className={canZoomOut ? 'cursor-pointer' : undefined}
      role={canZoomOut ? 'button' : undefined}
      tabIndex={canZoomOut ? 0 : undefined}
      aria-label={canZoomOut ? 'Zoom out to every flavour group' : undefined}
      onClick={canZoomOut ? onZoomOut : undefined}
      onKeyDown={canZoomOut ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onZoomOut(); } } : undefined}
    >
      <circle r={radius} fill={colors.card} stroke={SEPARATOR} strokeWidth={1} />
      <g aria-hidden="true" pointerEvents="none">
        <g transform={`translate(${-(MARK_BOX.x + MARK_BOX.w / 2) * s},${-markHeight * 0.85 - MARK_BOX.y * s}) scale(${s})`}>
          <path fill={palette.cream} d={LOGO_PATHS.glass} />
          <path fill={palette.merlot} d={LOGO_PATHS.merlot} />
          <path fill={palette.gold} d={LOGO_PATHS.gold} />
        </g>
        <text y={fontSize * 1.2} textAnchor="middle" fill={colors.cream} fontSize={fontSize} className="font-display" fontWeight={500}>
          play your palate
        </text>
      </g>
    </g>
  );
}

function SegmentLabel({ seg, pathId }) {
  const { label } = seg;
  if (label.hidden || !label.text) return null;
  const common = {
    fontSize: label.fontSize,
    pointerEvents: 'none',
    'aria-hidden': 'true',
  };
  if (label.kind === 'path') {
    return (
      <>
        <path id={pathId} d={label.path} fill="none" stroke="none" />
        <text {...common} fill={ORIGIN_TEXT} className="font-display" fontWeight={500} letterSpacing="0.04em">
          <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">{label.text}</textPath>
        </text>
      </>
    );
  }
  const cluster = seg.level === 'CLUSTER';
  return (
    <text
      {...common}
      transform={label.transform}
      textAnchor="middle"
      dominantBaseline="central"
      fill={seg.ink}
      className={cluster ? 'font-display' : 'font-body'}
      fontWeight={cluster ? 600 : 500}
    >
      {label.text}
    </text>
  );
}

/** Where a small mark sits on `seg`: just inside its outer edge, at its middle angle. */
function markPoint(seg, inset) {
  const r = seg.r1 - inset;
  return [r * Math.sin(seg.mid), -r * Math.cos(seg.mid)];
}

export default function FlavourWheel({
  tree,
  variant = 'picker',
  onSelect,
  selectedId = null,
  dimmedIds = EMPTY_SET,
  reveal = EMPTY,
  heat = EMPTY,
  size,
  label,
}) {
  const wrapRef = useRef(null);
  const uid = useId().replace(/:/g, '');
  const poster = variant === 'poster';
  const width = useWidth(wrapRef, poster ? POSTER_SIZE : size);
  const dim = poster ? POSTER_SIZE : Math.min(width || 0, size || MAX_SIZE);
  const radius = dim / 2;
  const interactive = !poster;

  const base = useMemo(() => partitionWheel(tree), [tree]);
  const [focusId, setFocusId] = useState(null);
  // A focus the tree no longer has (a new tree) is no focus
  const zoomedId = focusId && base.byId.has(focusId) ? focusId : null;
  const target = useMemo(() => zoomDomain(base.byId, zoomedId), [base, zoomedId]);
  const domain = useAnimatedDomain(target);
  const zoomed = zoomedId !== null;
  // Mid-zoom the labels are left out (laying out ~100 runs of text a frame drops frames on a
  // phone), and drawn again once the wheel settles
  const moving = domain !== target;

  const segments = useMemo(
    () => (radius > 0 ? layoutWheel(base, domain, radius, { showAll: poster, poster }) : []),
    [base, domain, radius, poster],
  );

  // ── Keyboard: one tab stop per ring (clusters, descriptors), arrows within it ──
  const [cursor, setCursor] = useState({ CLUSTER: null, DESCRIPTOR: null });
  // The segment focused from the keyboard, ringed (SVG groups draw no focus outline everywhere)
  const [keyFocus, setKeyFocus] = useState(null);
  const refs = useRef(new Map());
  const focusNext = useRef(null);

  const canPick = useCallback((seg) => variant === 'picker' && !dimmedIds.has(seg.id), [variant, dimmedIds]);
  // Which segments take part in the keyboard path: in the picker, those that can be picked (a
  // claimed cluster can still be zoomed into); elsewhere, clusters, to zoom
  const isStop = useCallback((seg) => {
    if (!interactive || seg.level === 'ORIGIN') return false;
    if (variant === 'picker') return seg.level === 'CLUSTER' || !dimmedIds.has(seg.id);
    return seg.level === 'CLUSTER';
  }, [interactive, variant, dimmedIds]);

  const ring = useMemo(() => ({
    CLUSTER: segments.filter((s) => s.level === 'CLUSTER' && isStop(s)),
    DESCRIPTOR: segments.filter((s) => s.level === 'DESCRIPTOR' && isStop(s)),
  }), [segments, isStop]);

  const tabStop = (level) => {
    const list = ring[level];
    return list.some((s) => s.id === cursor[level]) ? cursor[level] : list[0]?.id;
  };

  useEffect(() => {
    if (!focusNext.current) return;
    const el = refs.current.get(focusNext.current);
    focusNext.current = null;
    el?.focus();
  });

  const zoomTo = useCallback((id) => setFocusId(id), []);
  const zoomOut = useCallback(() => setFocusId(null), []);

  const pick = useCallback((seg) => {
    if (!canPick(seg) || !onSelect) return;
    onSelect({
      id: seg.id,
      name: seg.name,
      level: seg.level,
      clusterId: seg.clusterId,
      clusterName: seg.clusterName,
      points: pointsFor(seg),
    });
  }, [canPick, onSelect]);

  /** A tap (or Enter with `keyboard`) on `seg`. */
  const activate = useCallback((seg, { keyboard = false } = {}) => {
    if (!interactive || seg.level === 'ORIGIN') return;
    const action = keyboard
      ? { action: seg.level === 'CLUSTER' ? 'zoom' : 'select', id: seg.id }
      : tapTarget(seg, { zoomed });
    if (!action) return;
    if (action.action === 'zoom') {
      zoomTo(action.id);
      if (variant === 'picker') pick(base.byId.get(action.id));
      return;
    }
    if (variant === 'picker') pick(seg);
    else if (!zoomed) zoomTo(seg.clusterId); // elsewhere a descriptor tap zooms to its cluster
  }, [interactive, zoomed, zoomTo, variant, pick, base]);

  const onKeyDown = (seg) => (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const next = stepThrough(ring[seg.level], seg.id, step);
      if (next) {
        setCursor((c) => ({ ...c, [seg.level]: next }));
        focusNext.current = next;
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setCursor((c) => ({ ...c, [seg.level]: seg.id }));
      focusNext.current = seg.id;
      activate(seg, { keyboard: true });
    }
  };

  const onRootKeyDown = (e) => {
    if (e.key === 'Escape' && zoomed) {
      e.preventDefault();
      e.stopPropagation();
      zoomOut();
    }
  };

  const opacityOf = (seg) => {
    switch (variant) {
      case 'picker':
        if (dimmedIds.has(seg.id)) return 0.3;
        return selectedId && seg.id !== selectedId ? 0.45 : 1;
      case 'reveal':
        return reveal[seg.id] === 'found' || reveal[seg.id] === 'missed' || reveal[seg.id] === 'wrong' ? 1 : 0.25;
      case 'profile':
        return seg.level === 'ORIGIN' ? 1 : 0.2 + 0.8 * Math.max(0, Math.min(1, heat[seg.id] ?? 0));
      default:
        return 1;
    }
  };

  const ariaFor = (seg) => {
    // A claimed group can't be picked again, but still zooms to its notes
    if (variant === 'picker') return dimmedIds.has(seg.id) ? `${seg.name}, flavour group, already claimed, zoom in` : ariaLabelFor(seg);
    const state = variant === 'reveal' && reveal[seg.id] ? `, ${reveal[seg.id]}` : '';
    const where = seg.level === 'CLUSTER' ? 'flavour group' : seg.clusterName;
    return `${seg.name}, ${where}${state}${seg.level === 'CLUSTER' ? ', zoom in' : ''}`;
  };

  const rings = ringRadii(radius);
  const selectedSeg = variant === 'picker' && selectedId ? segments.find((s) => s.id === selectedId) : null;
  const keyFocusSeg = keyFocus ? segments.find((s) => s.id === keyFocus) : null;
  const groupLabel = label || (tree?.name ? `${tree.name} flavour wheel` : 'Flavour wheel');

  if (!tree) return <div ref={wrapRef} className="w-full" style={{ maxWidth: MAX_SIZE }} />;

  return (
    <div ref={wrapRef} className="relative w-full mx-auto" style={{ maxWidth: poster ? POSTER_SIZE : (size || MAX_SIZE) }}>
      {interactive && zoomed && (
        <button
          type="button"
          onClick={zoomOut}
          className="absolute left-0 top-0 z-10 text-sm text-cin-cream bg-cin-card/90 border border-cin-border rounded-full px-3 py-1"
        >
          ← All
        </button>
      )}
      {dim > 0 && (
        <svg
          width={dim}
          height={dim}
          viewBox={`${-radius} ${-radius} ${dim} ${dim}`}
          role="group"
          aria-label={groupLabel}
          onKeyDown={onRootKeyDown}
          className="block mx-auto select-none touch-manipulation"
          style={{ WebkitTapHighlightColor: 'transparent' }}
        >
          {segments.map((seg) => {
            const stop = isStop(seg);
            const focusable = stop && tabStop(seg.level) === seg.id;
            // On the reveal, a note with a state is told to screen readers even where it isn't a button
            const spoken = !stop && variant === 'reveal' && !!reveal[seg.id];
            return (
              <g
                key={seg.id}
                ref={(el) => { if (el) refs.current.set(seg.id, el); else refs.current.delete(seg.id); }}
                data-node-id={seg.id}
                data-level={seg.level}
                className={`cin-wheel-seg${stop ? ' cursor-pointer' : ''}`}
                role={stop ? 'button' : spoken ? 'img' : undefined}
                tabIndex={stop ? (focusable ? 0 : -1) : undefined}
                aria-label={stop || spoken ? ariaFor(seg) : undefined}
                aria-pressed={stop && variant === 'picker' ? seg.id === selectedId : undefined}
                opacity={opacityOf(seg)}
                onClick={stop ? () => activate(seg) : undefined}
                onKeyDown={stop ? onKeyDown(seg) : undefined}
                onFocus={stop ? (e) => {
                  setCursor((c) => (c[seg.level] === seg.id ? c : { ...c, [seg.level]: seg.id }));
                  let visible = true;
                  try { visible = e.currentTarget.matches(':focus-visible'); } catch { /* older browser: ring it */ }
                  setKeyFocus(visible ? seg.id : null);
                } : undefined}
                onBlur={stop ? () => setKeyFocus((id) => (id === seg.id ? null : id)) : undefined}
              >
                <path d={seg.d} fill={seg.fill} stroke={SEPARATOR} strokeWidth={1} />
                {!moving && <SegmentLabel seg={seg} pathId={`${uid}-o-${seg.index}`} />}
              </g>
            );
          })}

          {/* Outlines on top of every segment, so a neighbour never covers them */}
          <g pointerEvents="none" aria-hidden="true">
            {variant === 'reveal' && segments.filter((s) => reveal[s.id]).map((seg) => {
              const state = reveal[seg.id];
              const [x, y] = markPoint(seg, Math.min(12, (seg.r1 - seg.r0) / 3));
              return (
                <g key={`r-${seg.id}`}>
                  <path
                    d={seg.d}
                    fill="none"
                    stroke={state === 'found' ? SELECTED : state === 'wrong' ? WRONG : '#FFFFFF'}
                    strokeWidth={2}
                    strokeDasharray={state === 'missed' ? '4 3' : undefined}
                  />
                  {state === 'found' && (seg.a1 - seg.a0) * seg.r1 >= 14 && (
                    <g transform={`translate(${x},${y})`}>
                      <circle r={6} fill={SELECTED} />
                      <path d="M-3,0 L-1,2.4 L3.2,-2.4" fill="none" stroke={colors.espresso} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                  )}
                </g>
              );
            })}
            {selectedSeg && <path d={selectedSeg.d} fill="none" stroke={SELECTED} strokeWidth={2} />}
            {keyFocusSeg && <path d={keyFocusSeg.d} fill="none" stroke={colors.cream} strokeWidth={3} strokeDasharray="6 3" />}
          </g>

          <Hub radius={rings.hub[1]} zoomed={zoomed} interactive={interactive} onZoomOut={zoomOut} />
        </svg>
      )}
      {variant === 'profile' && (
        <p className="flex items-center justify-center gap-2 mt-3 text-xs text-cin-muted">
          <span>Hit rate: low</span>
          <span aria-hidden="true">→</span>
          <span aria-hidden="true" className="inline-block h-2 w-20 rounded-full" style={{ background: `linear-gradient(90deg, rgba(240,230,210,0.2), ${colors.cream})` }} />
          <span>high</span>
        </p>
      )}
    </div>
  );
}

