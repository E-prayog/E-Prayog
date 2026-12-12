/**
 * Optical bench pieces shared by the Concave Mirror (p5) and Convex Lens (p6) labs.
 *
 * Bench geometry (SVG units): a 0–100 cm metre-scale rail, 8 px per cm. Every
 * upright stands on a saddle whose red index pointer marks its bench reading.
 * The optical element itself (pole of the mirror, optical centre of the lens,
 * needle tip, flame, screen face) is offset from the pointer by a small amount
 * — that offset is the bench's *index error*, found with the index rod.
 */
import React, { useRef, useState } from 'react';
import { LAB_COLORS, useSvgPoint } from '../../labkit';

/* ───────────────────────── Geometry ───────────────────────── */

export const OB = {
  W: 900,
  H: 540,
  X0: 50,
  PX: 8,
  AXIS_Y: 168,
  RAIL_Y: 300,
  TABLE_Y: 346,
  SHELF: { x: 14, y: 448, w: 872, h: 84 },
} as const;

export const cmX = (cm: number): number => OB.X0 + cm * OB.PX;
export const xCm = (x: number): number => (x - OB.X0) / OB.PX;
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const round1 = (v: number): number => Math.round(v * 10) / 10;
export const round2 = (v: number): number => Math.round(v * 100) / 100;

/* ───────────────────────── Rail + scale ───────────────────────── */

/** Bench rail with a cm scale on its front face: cm ticks, 5-cm ticks, numbers every 10 cm. */
export const BenchRail: React.FC = () => (
  <g aria-hidden>
    <rect x={OB.X0 - 26} y={OB.RAIL_Y} width={100 * OB.PX + 52} height={34} rx={3} fill="#5B6B7B" />
    <rect x={OB.X0 - 26} y={OB.RAIL_Y} width={100 * OB.PX + 52} height={4} fill="#94A3B8" />
    <rect x={OB.X0 - 4} y={OB.RAIL_Y + 6} width={100 * OB.PX + 8} height={24} fill="#FEF9C3" stroke="#CA8A04" strokeOpacity={0.4} />
    {Array.from({ length: 201 }, (_, i) => {
      const cm = i / 2;
      const x = cmX(cm);
      const len = i % 20 === 0 ? 12 : i % 10 === 0 ? 9 : i % 2 === 0 ? 6 : 3;
      return <line key={i} x1={x} x2={x} y1={OB.RAIL_Y + 6} y2={OB.RAIL_Y + 6 + len} stroke="#713F12" strokeWidth={i % 20 === 0 ? 1 : 0.6} />;
    })}
    {Array.from({ length: 11 }, (_, i) => (
      <text key={i} x={cmX(i * 10)} y={OB.RAIL_Y + 28} textAnchor="middle" fontSize={8.5} fontWeight={600} fill="#713F12">{i * 10}</text>
    ))}
    <rect x={OB.X0 - 26} y={OB.RAIL_Y + 34} width={16} height={OB.TABLE_Y - OB.RAIL_Y - 34} fill="#334E68" />
    <rect x={cmX(100) + 10} y={OB.RAIL_Y + 34} width={16} height={OB.TABLE_Y - OB.RAIL_Y - 34} fill="#334E68" />
  </g>
);

export const PrincipalAxis: React.FC = () => (
  <line x1={OB.X0 - 10} x2={cmX(100) + 10} y1={OB.AXIS_Y} y2={OB.AXIS_Y} stroke={LAB_COLORS.faint} strokeDasharray="5 5" strokeWidth={0.8} aria-hidden />
);

/* ───────────────────────── Upright on a saddle ───────────────────────── */

interface UprightProps {
  /** Bench reading of the saddle's index pointer (cm). */
  cm: number;
  /** y where the rod ends (the element mount). */
  top: number;
  label: string;
  selected?: boolean;
  dragProps?: React.SVGProps<SVGGElement>;
  children?: React.ReactNode;
}

/** Saddle + rod + red index pointer; children are drawn in absolute SVG coords. */
export const Upright: React.FC<UprightProps> = ({ cm, top, label, selected, dragProps, children }) => {
  const x = cmX(cm);
  return (
    <g {...dragProps}>
      <rect x={x - 26} y={top - 30} width={52} height={OB.RAIL_Y - top + 46} fill="transparent" />
      {children}
      <rect x={x - 2.5} y={top} width={5} height={OB.RAIL_Y - top - 10} fill="url(#lk-metal)" stroke="#829AB1" strokeWidth={0.6} />
      <rect x={x - 17} y={OB.RAIL_Y - 12} width={34} height={13} rx={3} fill={selected ? LAB_COLORS.emerald : '#334E68'} />
      <circle cx={x + 11} cy={OB.RAIL_Y - 5.5} r={3} fill="#CBD5E1" />
      <line x1={x} x2={x} y1={OB.RAIL_Y + 1} y2={OB.RAIL_Y + 18} stroke={LAB_COLORS.red} strokeWidth={1.2} />
      <path d={`M${x - 3.5} ${OB.RAIL_Y + 1} L${x + 3.5} ${OB.RAIL_Y + 1} L${x} ${OB.RAIL_Y + 6} Z`} fill={LAB_COLORS.red} />
      <text x={x} y={OB.RAIL_Y - 17} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={LAB_COLORS.navy}>{label}</text>
    </g>
  );
};

/* ───────────────────────── Drag along the rail ───────────────────────── */

/**
 * Returns props to spread on an upright: drag horizontally with mouse/touch
 * (continuous, like sliding a real saddle) or arrow keys for fine 1-mm steps
 * (Shift = 1 cm).
 */
export function useRailDrag(
  svgRef: React.RefObject<SVGSVGElement | null>,
  onMove: (id: string, cm: number) => void,
  onSelect?: (id: string) => void,
): (id: string, cm: number, label: string, disabled?: boolean) => React.SVGProps<SVGGElement> {
  const toSvg = useSvgPoint(svgRef);
  const grab = useRef<{ id: string; off: number } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  return (id, cm, label, disabled) => ({
    role: 'slider',
    tabIndex: disabled ? -1 : 0,
    'aria-label': `${label}: drag along the bench, or use arrow keys (1 mm; Shift = 1 cm)`,
    'aria-valuenow': round1(cm),
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    className: 'lab-draggable',
    style: { cursor: disabled ? 'default' : dragging === id ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none' },
    onPointerDown: e => {
      if (disabled) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { id, off: xCm(toSvg(e.clientX, e.clientY).x) - cm };
      setDragging(id);
      onSelect?.(id);
    },
    onPointerMove: e => {
      const g = grab.current;
      if (!g || g.id !== id) return;
      onMove(id, xCm(toSvg(e.clientX, e.clientY).x) - g.off);
    },
    onPointerUp: e => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      grab.current = null;
      setDragging(null);
    },
    onPointerCancel: () => { grab.current = null; setDragging(null); },
    onFocus: () => onSelect?.(id),
    onKeyDown: e => {
      if (disabled) return;
      const step = e.shiftKey ? 1 : 0.1;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); onMove(id, round1(cm - step)); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); onMove(id, round1(cm + step)); }
    },
  });
}

/* ───────────────────────── Scale magnifier ───────────────────────── */

export interface PointerMark { id: string; label: string; cm: number; color?: string }

/**
 * Hand-lens view of the bench scale (mm divisions) around each index pointer.
 * This is what the student reads — least count 1 mm = 0.1 cm.
 */
export const ScaleMagnifier: React.FC<{ marks: PointerMark[] }> = ({ marks }) => {
  const RW = 250, RH = 50, K = 56; // px per cm in the lens
  return (
    <svg viewBox={`0 0 ${RW} ${marks.length * (RH + 8)}`} className="w-full h-auto select-none" role="img" aria-label="Magnified bench scale under each index pointer">
      {marks.map((m, row) => {
        const y0 = row * (RH + 8);
        const cx = RW / 2;
        const lo = Math.floor((m.cm - 2.4) * 10), hi = Math.ceil((m.cm + 2.4) * 10);
        return (
          <g key={m.id}>
            <clipPath id={`mag-${m.id}`}><rect x={0} y={y0} width={RW} height={RH} rx={8} /></clipPath>
            <rect x={0} y={y0} width={RW} height={RH} rx={8} fill="#FEF9C3" stroke="#CA8A04" strokeOpacity={0.5} />
            <g clipPath={`url(#mag-${m.id})`}>
              {Array.from({ length: hi - lo + 1 }, (_, k) => {
                const mm = lo + k;
                const x = cx + (mm / 10 - m.cm) * K;
                const len = mm % 10 === 0 ? 18 : mm % 5 === 0 ? 12 : 7;
                return (
                  <g key={mm}>
                    <line x1={x} x2={x} y1={y0} y2={y0 + len} stroke="#713F12" strokeWidth={mm % 10 === 0 ? 1.3 : 0.8} />
                    {mm % 10 === 0 && <text x={x} y={y0 + 30} textAnchor="middle" fontSize={11} fontWeight={700} fill="#713F12">{mm / 10}</text>}
                  </g>
                );
              })}
              <line x1={cx} x2={cx} y1={y0} y2={y0 + RH} stroke={m.color ?? LAB_COLORS.red} strokeWidth={1.4} />
              <path d={`M${cx - 5} ${y0} L${cx + 5} ${y0} L${cx} ${y0 + 8} Z`} fill={m.color ?? LAB_COLORS.red} />
            </g>
            <rect x={4} y={y0 + RH - 15} width={Math.max(60, m.label.length * 6 + 10)} height={12} rx={3} fill="#FFFFFF" fillOpacity={0.9} />
            <text x={9} y={y0 + RH - 6} fontSize={9} fontWeight={700} fill={LAB_COLORS.navy}>{m.label}</text>
          </g>
        );
      })}
    </svg>
  );
};

/* ───────────────────────── Reading entry ───────────────────────── */

export const NumField: React.FC<{ label: string; value: string; onChange: (v: string) => void; placeholder?: string }> = ({ label, value, onChange, placeholder }) => (
  <label className="flex flex-col gap-1 text-xs font-medium" style={{ color: LAB_COLORS.muted }}>
    {label}
    <input type="number" inputMode="decimal" step="0.1" value={value} placeholder={placeholder}
      onChange={e => onChange(e.target.value)}
      className="w-full rounded-xl px-3 py-2 text-sm border tabular-nums"
      style={{ borderColor: LAB_COLORS.line, color: LAB_COLORS.navy, fontFamily: 'var(--font-mono)' }} />
  </label>
);

/** A typed bench reading is accepted when it is within one division (0.1 cm) of the pointer. */
export function checkReading(typed: string, actual: number): { ok: boolean; value: number } {
  const v = Number(typed);
  if (typed.trim() === '' || !Number.isFinite(v)) return { ok: false, value: NaN };
  return { ok: Math.abs(v - actual) <= 0.1 + 1e-9, value: round1(v) };
}

/* ───────────────────────── Index rod ───────────────────────── */

/** Steel index rod lying on the axis between two bench x positions (cm of the optical surfaces). */
export const IndexRod: React.FC<{ fromCm: number; toCm: number; length: number }> = ({ fromCm, toCm, length }) => (
  <g aria-label={`Index rod ${length.toFixed(1)} cm`}>
    <rect x={cmX(Math.min(fromCm, toCm))} y={OB.AXIS_Y - 2} width={Math.abs(toCm - fromCm) * OB.PX} height={4} rx={2} fill="url(#lk-metal)" stroke="#475569" strokeWidth={0.5} />
    <text x={cmX((fromCm + toCm) / 2)} y={OB.AXIS_Y - 8} textAnchor="middle" fontSize={9} fontWeight={700} fill="#475569">index rod · {length.toFixed(1)} cm</text>
  </g>
);

/* ───────────────────────── 1/u – 1/v graph ───────────────────────── */

export function fitLine(pts: { x: number; y: number }[]): { a: number; b: number } | null {
  const n = pts.length;
  if (n < 2) return null;
  const sx = pts.reduce((s, p) => s + p.x, 0), sy = pts.reduce((s, p) => s + p.y, 0);
  const sxx = pts.reduce((s, p) => s + p.x * p.x, 0), sxy = pts.reduce((s, p) => s + p.x * p.y, 0);
  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-12) return null;
  const b = (n * sxy - sx * sy) / den;
  return { a: (sy - b * sx) / n, b };
}

/**
 * Plots 1/|u| (x) against 1/|v| (y) in cm⁻¹ with the least-squares line. For a
 * mirror or lens 1/|u| + 1/|v| = 1/|f|, so both intercepts equal 1/|f|.
 */
export const InverseGraph: React.FC<{ pts: { x: number; y: number }[]; max?: number }> = ({ pts, max = 0.12 }) => {
  const GW = 260, GH = 220, L = 40, T = 14, PW = 200, PH = 170;
  const gx = (v: number) => L + (v / max) * PW;
  const gy = (v: number) => T + PH - (v / max) * PH;
  const fit = fitLine(pts);
  const ticks = [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12].filter(t => t <= max + 1e-9);
  return (
    <svg viewBox={`0 0 ${GW} ${GH}`} className="w-full h-auto" role="img" aria-label="Graph of 1/v against 1/u">
      <rect x={L} y={T} width={PW} height={PH} fill="#FFFFFF" stroke={LAB_COLORS.muted} strokeOpacity={0.5} />
      {ticks.map(t => (
        <g key={t}>
          <line x1={gx(t)} x2={gx(t)} y1={T} y2={T + PH} stroke={LAB_COLORS.line} />
          <line x1={L} x2={L + PW} y1={gy(t)} y2={gy(t)} stroke={LAB_COLORS.line} />
          <text x={gx(t)} y={T + PH + 12} textAnchor="middle" fontSize={8} fill={LAB_COLORS.muted}>{t.toFixed(2)}</text>
          <text x={L - 4} y={gy(t) + 3} textAnchor="end" fontSize={8} fill={LAB_COLORS.muted}>{t.toFixed(2)}</text>
        </g>
      ))}
      <text x={L + PW / 2} y={GH - 2} textAnchor="middle" fontSize={9} fontWeight={700} fill={LAB_COLORS.navy}>1/u (cm⁻¹)</text>
      <text x={10} y={T + PH / 2} textAnchor="middle" fontSize={9} fontWeight={700} fill={LAB_COLORS.navy} transform={`rotate(-90 10 ${T + PH / 2})`}>1/v (cm⁻¹)</text>
      {fit && fit.b < 0 && (() => {
        const xi = -fit.a / fit.b;
        return <line x1={gx(0)} y1={gy(fit.a)} x2={gx(Math.min(max, xi))} y2={gy(fit.a + fit.b * Math.min(max, xi))} stroke={LAB_COLORS.emerald} strokeWidth={1.8} />;
      })()}
      {pts.map((p, i) => <circle key={i} cx={gx(p.x)} cy={gy(p.y)} r={3.6} fill={LAB_COLORS.blue} stroke="#FFFFFF" strokeWidth={1.2} />)}
    </svg>
  );
};

/** f from the intercepts of the fitted 1/u–1/v line: mean of 1/(x-intercept) and 1/(y-intercept). */
export function focalFromGraph(pts: { x: number; y: number }[]): number | null {
  const fit = fitLine(pts);
  if (!fit || fit.b >= 0 || fit.a <= 0) return null;
  const yInt = fit.a, xInt = -fit.a / fit.b;
  return (1 / xInt + 1 / yInt) / 2;
}
