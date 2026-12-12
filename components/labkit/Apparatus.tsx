/**
 * SVG apparatus + interaction helpers for hands-on 2D labs.
 *
 * All apparatus draw at a given (x, y) = bottom-centre of the vessel, in SVG
 * user units, so labs can place them on a shared bench line.
 *
 *   <LabDefs />                 put once inside every <svg> (gradients, filters)
 *   <Bench y width />           the lab-table surface
 *   <TestTube x y level color /> <Beaker .../> <Flask .../> <Dropper .../>
 *   <Draggable x y onDrop>      pointer-driven drag of any SVG group
 *   useSvgPoint(svgRef)         client → SVG coordinate conversion
 *   useAnimationFrame(cb, on)   rAF loop with dt (seconds)
 *   pointInRect(p, r)           drop-zone hit test
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export function pointInRect(p: Pt, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/* ───────────────────────── Hooks ───────────────────────── */

export function useSvgPoint(svgRef: React.RefObject<SVGSVGElement | null>): (clientX: number, clientY: number) => Pt {
  return useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }, [svgRef]);
}

export function useAnimationFrame(callback: (dt: number, t: number) => void, active = true): void {
  const cbRef = useRef(callback);
  cbRef.current = callback;
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      cbRef.current(dt, now / 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
}

/* ───────────────────────── Draggable ───────────────────────── */

interface DraggableProps {
  svgRef: React.RefObject<SVGSVGElement | null>;
  /** Resting position (where the item snaps back to when not dropped on a target). */
  x: number;
  y: number;
  disabled?: boolean;
  label?: string;
  onDrag?: (p: Pt) => void;
  /** Return true to keep the item at the drop point; false/undefined snaps back. */
  onDrop?: (p: Pt) => boolean | void;
  children: React.ReactNode;
}

/**
 * Drag any SVG content with mouse, pen or touch. Keyboard users can focus it and
 * press Enter/Space, which calls onDrop with the resting point (labs treat that
 * as “use this item on the active target”).
 */
export const Draggable: React.FC<DraggableProps> = ({ svgRef, x, y, disabled, label, onDrag, onDrop, children }) => {
  const toSvg = useSvgPoint(svgRef);
  const [pos, setPos] = useState<Pt | null>(null);
  const offset = useRef<Pt>({ x: 0, y: 0 });

  const handleDown = (e: React.PointerEvent<SVGGElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toSvg(e.clientX, e.clientY);
    offset.current = { x: p.x - x, y: p.y - y };
    setPos({ x, y });
  };
  const handleMove = (e: React.PointerEvent<SVGGElement>) => {
    if (!pos) return;
    const p = toSvg(e.clientX, e.clientY);
    const next = { x: p.x - offset.current.x, y: p.y - offset.current.y };
    setPos(next);
    onDrag?.(next);
  };
  const handleUp = (e: React.PointerEvent<SVGGElement>) => {
    if (!pos) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    onDrop?.(pos);
    setPos(null);
  };

  const cur = pos ?? { x, y };
  return (
    <g
      transform={`translate(${cur.x} ${cur.y})`}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={() => setPos(null)}
      onKeyDown={e => {
        if (disabled) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onDrop?.({ x, y }); }
      }}
      tabIndex={disabled ? -1 : 0}
      role="button"
      aria-label={label}
      aria-disabled={disabled}
      style={{ cursor: disabled ? 'default' : pos ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none', opacity: disabled ? 0.45 : 1 }}
      className="lab-draggable"
    >
      {children}
    </g>
  );
};

/* ───────────────────────── Shared defs ───────────────────────── */

export const LabDefs: React.FC = () => (
  <defs>
    <linearGradient id="lk-glass" x1="0" x2="1">
      <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.85" />
      <stop offset="0.35" stopColor="#E6F4F1" stopOpacity="0.35" />
      <stop offset="1" stopColor="#CFE3EA" stopOpacity="0.55" />
    </linearGradient>
    <linearGradient id="lk-metal" x1="0" x2="1">
      <stop offset="0" stopColor="#9AA5B1" />
      <stop offset="0.5" stopColor="#E4E7EB" />
      <stop offset="1" stopColor="#7B8794" />
    </linearGradient>
    <linearGradient id="lk-wood" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#E9D8C4" />
      <stop offset="1" stopColor="#CDB497" />
    </linearGradient>
    <linearGradient id="lk-bench" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#E2E8F0" />
      <stop offset="1" stopColor="#CBD5E1" />
    </linearGradient>
    <filter id="lk-shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#102A43" floodOpacity="0.16" />
    </filter>
    <filter id="lk-glow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="4" result="b" />
      <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
    <pattern id="lk-grid" width="20" height="20" patternUnits="userSpaceOnUse">
      <path d="M20 0H0V20" fill="none" stroke="#102A43" strokeOpacity="0.05" />
    </pattern>
  </defs>
);

export const Bench: React.FC<{ y: number; width: number; height?: number }> = ({ y, width, height = 40 }) => (
  <g aria-hidden>
    <rect x={0} y={y} width={width} height={height} fill="url(#lk-bench)" />
    <rect x={0} y={y} width={width} height={3} fill="#94A3B8" opacity={0.5} />
  </g>
);

export const BenchBackdrop: React.FC<{ width: number; height: number }> = ({ width, height }) => (
  <rect x={0} y={0} width={width} height={height} fill="url(#lk-grid)" aria-hidden />
);

/* ───────────────────────── Vessels ───────────────────────── */

interface VesselProps {
  x: number;
  y: number;
  /** 0..1 fill fraction */
  level?: number;
  color?: string;
  label?: string;
  /** Height of a settled precipitate layer as 0..1 of vessel height */
  precipitate?: number;
  precipitateColor?: string;
  highlight?: boolean;
  bubbles?: boolean;
  scale?: number;
}

const Bubbles: React.FC<{ x: number; top: number; bottom: number; w: number }> = ({ x, top, bottom, w }) => (
  <g>
    {Array.from({ length: 6 }).map((_, i) => {
      const bx = x - w / 2 + ((i * 37) % 100) / 100 * w;
      const dur = 1 + (i % 3) * 0.45;
      return (
        <circle key={i} cx={bx} cy={bottom} r={1.6 + (i % 3)} fill="none" stroke="#FFFFFF" strokeWidth={1}>
          <animate attributeName="cy" from={bottom} to={top} dur={`${dur}s`} begin={`${i * 0.2}s`} repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.9;0.6;0" dur={`${dur}s`} begin={`${i * 0.2}s`} repeatCount="indefinite" />
        </circle>
      );
    })}
  </g>
);

export const TestTube: React.FC<VesselProps> = ({
  x, y, level = 0, color = '#BFDBFE', label, precipitate = 0, precipitateColor = '#FFFFFF', highlight, bubbles, scale = 1,
}) => {
  const w = 26 * scale, h = 120 * scale, top = y - h;
  const id = `tt-${Math.round(x)}-${Math.round(y)}`;
  const path = `M${x - w / 2} ${top} V${y - w / 2} A${w / 2} ${w / 2} 0 0 0 ${x + w / 2} ${y - w / 2} V${top}`;
  const liquidTop = y - (h - 6) * Math.max(0, Math.min(1, level));
  return (
    <g filter="url(#lk-shadow)">
      <clipPath id={id}><path d={`${path} Z`} /></clipPath>
      <g clipPath={`url(#${id})`}>
        {level > 0 && <rect x={x - w / 2} y={liquidTop} width={w} height={y - liquidTop} fill={color} style={{ transition: 'y .4s, height .4s, fill .6s' }} />}
        {precipitate > 0 && <rect x={x - w / 2} y={y - h * precipitate} width={w} height={h * precipitate} fill={precipitateColor} opacity={0.95} style={{ transition: 'all .8s' }} />}
        {bubbles && level > 0 && <Bubbles x={x} top={liquidTop} bottom={y - 4} w={w - 8} />}
      </g>
      <path d={path} fill="url(#lk-glass)" stroke={highlight ? '#087F5B' : '#64748B'} strokeWidth={highlight ? 2.5 : 1.5} />
      <rect x={x - w / 2 - 3} y={top - 3} width={w + 6} height={5} rx={2} fill="#CBD5E1" />
      {label && <text x={x} y={y + 18} textAnchor="middle" fontSize={11} fill="#486581" fontWeight={600}>{label}</text>}
    </g>
  );
};

export const Beaker: React.FC<VesselProps & { width?: number; height?: number }> = ({
  x, y, level = 0, color = '#BFDBFE', label, precipitate = 0, precipitateColor = '#FFFFFF', highlight, bubbles, width = 110, height = 120,
}) => {
  const top = y - height;
  const id = `bk-${Math.round(x)}-${Math.round(y)}`;
  const liquidTop = y - (height - 10) * Math.max(0, Math.min(1, level));
  return (
    <g filter="url(#lk-shadow)">
      <clipPath id={id}><rect x={x - width / 2} y={top} width={width} height={height} rx={8} /></clipPath>
      <g clipPath={`url(#${id})`}>
        {level > 0 && <rect x={x - width / 2} y={liquidTop} width={width} height={y - liquidTop} fill={color} style={{ transition: 'all .5s' }} />}
        {precipitate > 0 && <rect x={x - width / 2} y={y - height * precipitate} width={width} height={height * precipitate} fill={precipitateColor} />}
        {bubbles && level > 0 && <Bubbles x={x} top={liquidTop} bottom={y - 4} w={width - 16} />}
      </g>
      <path d={`M${x - width / 2 - 6} ${top} L${x - width / 2} ${top + 6} V${y - 8} Q${x - width / 2} ${y} ${x - width / 2 + 8} ${y} H${x + width / 2 - 8} Q${x + width / 2} ${y} ${x + width / 2} ${y - 8} V${top}`}
        fill="url(#lk-glass)" stroke={highlight ? '#087F5B' : '#64748B'} strokeWidth={highlight ? 2.5 : 1.5} />
      {[0.25, 0.5, 0.75].map(f => (
        <line key={f} x1={x + width / 2 - 18} x2={x + width / 2 - 6} y1={y - height * f} y2={y - height * f} stroke="#64748B" strokeWidth={1} />
      ))}
      {label && <text x={x} y={y + 18} textAnchor="middle" fontSize={11} fill="#486581" fontWeight={600}>{label}</text>}
    </g>
  );
};

/** Conical (Erlenmeyer) flask. */
export const Flask: React.FC<VesselProps & { width?: number; height?: number }> = ({
  x, y, level = 0, color = '#BFDBFE', label, highlight, bubbles, width = 110, height = 130,
}) => {
  const neckW = width * 0.26, neckH = height * 0.28, top = y - height;
  const body = `M${x - neckW / 2} ${top} V${top + neckH} L${x - width / 2} ${y - 6} Q${x - width / 2} ${y} ${x - width / 2 + 8} ${y} H${x + width / 2 - 8} Q${x + width / 2} ${y} ${x + width / 2} ${y - 6} L${x + neckW / 2} ${top + neckH} V${top}`;
  const id = `fl-${Math.round(x)}-${Math.round(y)}`;
  const liquidTop = y - (height - neckH - 4) * Math.max(0, Math.min(1, level));
  return (
    <g filter="url(#lk-shadow)">
      <clipPath id={id}><path d={`${body} Z`} /></clipPath>
      <g clipPath={`url(#${id})`}>
        {level > 0 && <rect x={x - width / 2} y={liquidTop} width={width} height={y - liquidTop} fill={color} style={{ transition: 'all .5s' }} />}
        {bubbles && level > 0 && <Bubbles x={x} top={liquidTop} bottom={y - 4} w={width - 30} />}
      </g>
      <path d={body} fill="url(#lk-glass)" stroke={highlight ? '#087F5B' : '#64748B'} strokeWidth={highlight ? 2.5 : 1.5} />
      {label && <text x={x} y={y + 18} textAnchor="middle" fontSize={11} fill="#486581" fontWeight={600}>{label}</text>}
    </g>
  );
};

/** Reagent bottle — usually wrapped in <Draggable>. Drawn centred on (0,0) bottom. */
export const ReagentBottle: React.FC<{ color: string; label: string; x?: number; y?: number }> = ({ color, label, x = 0, y = 0 }) => (
  <g transform={`translate(${x} ${y})`} filter="url(#lk-shadow)">
    <rect x={-20} y={-58} width={40} height={58} rx={6} fill="url(#lk-glass)" stroke="#64748B" strokeWidth={1.4} />
    <rect x={-20} y={-34} width={40} height={34} rx={5} fill={color} opacity={0.85} />
    <rect x={-9} y={-70} width={18} height={13} rx={2} fill="#334E68" />
    <rect x={-17} y={-50} width={34} height={14} rx={2} fill="#FFFFFF" stroke="#CBD5E1" />
    <text x={0} y={-40} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#102A43">{label}</text>
  </g>
);

/** Dropper drawn with tip at (0,0) pointing down. */
export const Dropper: React.FC<{ color?: string; x?: number; y?: number }> = ({ color = '#93C5FD', x = 0, y = 0 }) => (
  <g transform={`translate(${x} ${y})`} filter="url(#lk-shadow)">
    <path d="M-4 -70 H4 V-10 L1 0 H-1 L-4 -10 Z" fill="url(#lk-glass)" stroke="#64748B" />
    <rect x={-4} y={-40} width={8} height={30} fill={color} opacity={0.8} />
    <rect x={-7} y={-92} width={14} height={24} rx={7} fill="#E11D48" />
  </g>
);

/** Spirit lamp / burner with optional flame. (x, y) = base centre. */
export const Burner: React.FC<{ x: number; y: number; lit?: boolean; flameColor?: string }> = ({ x, y, lit, flameColor = '#60A5FA' }) => (
  <g filter="url(#lk-shadow)">
    <path d={`M${x - 26} ${y} Q${x - 30} ${y - 34} ${x} ${y - 38} Q${x + 30} ${y - 34} ${x + 26} ${y} Z`} fill="url(#lk-glass)" stroke="#64748B" />
    <rect x={x - 5} y={y - 50} width={10} height={14} fill="url(#lk-metal)" />
    {lit && (
      <g filter="url(#lk-glow)">
        <path d={`M${x} ${y - 92} Q${x + 14} ${y - 66} ${x} ${y - 50} Q${x - 14} ${y - 66} ${x} ${y - 92}`} fill={flameColor} opacity={0.85}>
          <animate attributeName="opacity" values="0.7;1;0.75" dur="0.6s" repeatCount="indefinite" />
        </path>
        <path d={`M${x} ${y - 76} Q${x + 6} ${y - 62} ${x} ${y - 52} Q${x - 6} ${y - 62} ${x} ${y - 76}`} fill="#FEF3C7" />
      </g>
    )}
  </g>
);

/** Small drop that falls from (x, y0) to (x, y1); remount with a new key to replay. */
export const FallingDrop: React.FC<{ x: number; y0: number; y1: number; color: string; dur?: number }> = ({ x, y0, y1, color, dur = 0.45 }) => (
  <circle cx={x} cy={y0} r={3.5} fill={color}>
    <animate attributeName="cy" from={y0} to={y1} dur={`${dur}s`} fill="freeze" />
    <animate attributeName="opacity" values="1;1;0" dur={`${dur}s`} fill="freeze" />
  </circle>
);
