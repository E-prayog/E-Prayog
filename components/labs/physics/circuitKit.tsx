/**
 * Shared pieces for the hands-on electrical labs (Ohm's law, Zener diode).
 *
 *   <ScaledMeter>    Workbench AnalogMeter drawn larger (nested SVG keeps the needle's
 *                    CSS rotation origin correct) + a mechanical zero-adjust screw.
 *   scaledPosts()    where that meter's (−) / (+) binding posts sit, for <WiringLayer>.
 *   <MeterLoupe>     magnifier that shows the scale right around the needle tip, so a
 *                    student can read to half a small division.
 *   <ReadingEntry>   two number boxes + "Record reading" button.
 *   <XYGraph>        scatter + least-squares line drawn from the student's readings.
 *   fitLine()        least-squares y = a + b·x.
 */
import React from 'react';
import { AnalogMeter, METER, meterPosts, LAB_COLORS, LabButton, type Pt } from '../../labkit';

/* ───────────────────────── Meter geometry ───────────────────────── */

export interface MeterSpec {
  symbol: string;
  /** Full-scale value. */
  range: number;
  /** Small divisions over full scale. */
  divisions: number;
  labelEvery: number;
}

/** Value of one small division. */
export const divValue = (m: MeterSpec): number => m.range / m.divisions;

export function scaledPosts(cx: number, cy: number, s: number): { minus: Pt; plus: Pt } {
  const p = meterPosts(cx, cy);
  return {
    minus: { x: cx + (p.minus.x - cx) * s, y: cy + (p.minus.y - cy) * s },
    plus: { x: cx + (p.plus.x - cx) * s, y: cy + (p.plus.y - cy) * s },
  };
}

interface ScaledMeterProps {
  cx: number;
  cy: number;
  /** Scale factor relative to the Workbench meter (132 × 112). */
  s: number;
  spec: MeterSpec;
  /** What the needle indicates (already including any zero error). */
  value: number;
  caption?: string;
  /** Turn the zero-adjust screw by ±¼ division. */
  onZeroAdjust?: (deltaDiv: number) => void;
}

export const ScaledMeter: React.FC<ScaledMeterProps> = ({ cx, cy, s, spec, value, caption, onZeroAdjust }) => {
  const w = METER.w, h = METER.h;
  const screwY = cy + 40 * s;
  return (
    <g>
      <svg x={cx - (w / 2) * s} y={cy - (h / 2) * s} width={w * s} height={h * s}
        viewBox={`${cx - w / 2} ${cy - h / 2} ${w} ${h}`} overflow="visible">
        <AnalogMeter x={cx} y={cy} symbol={spec.symbol} value={value} range={spec.range}
          divisions={spec.divisions} labelEvery={spec.labelEvery} />
      </svg>
      {onZeroAdjust && (
        <g aria-label="Zero-adjust screw">
          <circle cx={cx} cy={screwY} r={6} fill="#D1D5DB" stroke="#4B5563" />
          <line x1={cx - 4} y1={screwY} x2={cx + 4} y2={screwY} stroke="#374151" strokeWidth={1.6} />
          {([-1, 1] as const).map(d => (
            <g key={d} role="button" tabIndex={0} className="lab-draggable"
              aria-label={`Turn ${caption ?? spec.symbol} zero screw ${d < 0 ? 'anticlockwise' : 'clockwise'}`}
              style={{ cursor: 'pointer', outline: 'none' }}
              onClick={() => onZeroAdjust(d * 0.25)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onZeroAdjust(d * 0.25); } }}>
              <circle cx={cx + d * 17} cy={screwY} r={7} fill="#374151" />
              <text x={cx + d * 17} y={screwY + 3.5} textAnchor="middle" fontSize={9} fill="#F9FAFB">{d < 0 ? '↺' : '↻'}</text>
            </g>
          ))}
        </g>
      )}
      {caption && (
        <text x={cx} y={cy - (h / 2) * s - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={LAB_COLORS.navy}>{caption}</text>
      )}
    </g>
  );
};

/* ───────────────────────── Magnifier ───────────────────────── */

/** Zoomed view of the dial right where the needle points (read to ½ division). */
export const MeterLoupe: React.FC<{ spec: MeterSpec; value: number; title: string }> = ({ spec, value, title }) => {
  const cx = 0, cy = 0;
  const frac = Math.max(-0.03, Math.min(1.03, value / spec.range));
  const a = ((-50 + frac * 100) * Math.PI) / 180;
  const r = 53;
  const tip = { x: cx + r * Math.sin(a), y: cy + 30 - r * Math.cos(a) };
  const vw = 40, vh = 24;
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox={`${tip.x - vw / 2} ${tip.y - vh / 2} ${vw} ${vh}`} className="w-full h-auto rounded-xl"
        style={{ background: '#FFFBEB', border: `1px solid ${LAB_COLORS.line}` }} role="img"
        aria-label={`${title} magnified around the needle`}>
        <AnalogMeter x={cx} y={cy} symbol="" value={value} range={spec.range} divisions={spec.divisions} labelEvery={spec.labelEvery} />
      </svg>
      <figcaption className="text-[11px]" style={{ color: LAB_COLORS.muted }}>
        {title} · 1 div = {+divValue(spec).toPrecision(2)} {spec.symbol}
      </figcaption>
    </figure>
  );
};

/* ───────────────────────── Reading entry ───────────────────────── */

interface ReadingEntryProps {
  labels: [string, string];
  values: [string, string];
  onChange: (i: 0 | 1, v: string) => void;
  onRecord: () => void;
  disabled?: boolean;
}

export const ReadingEntry: React.FC<ReadingEntryProps> = ({ labels, values, onChange, onRecord, disabled }) => (
  <div className="flex flex-col gap-2">
    <div className="grid grid-cols-2 gap-2">
      {([0, 1] as const).map(i => (
        <label key={i} className="flex flex-col gap-1 text-xs font-medium" style={{ color: LAB_COLORS.muted }}>
          {labels[i]}
          <input type="number" step="any" inputMode="decimal" value={values[i]} disabled={disabled}
            onChange={e => onChange(i, e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') onRecord(); }}
            className="w-full rounded-xl px-3 py-2 text-sm border tabular-nums disabled:opacity-50"
            style={{ borderColor: LAB_COLORS.line, color: LAB_COLORS.navy, fontFamily: 'var(--font-mono)' }} />
        </label>
      ))}
    </div>
    <LabButton variant="primary" className="w-full" onClick={onRecord} disabled={disabled}>Record reading</LabButton>
  </div>
);

/* ───────────────────────── Graph + fit ───────────────────────── */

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

interface XYGraphProps {
  points: { x: number; y: number }[];
  xMax: number;
  yMax: number;
  xLabel: string;
  yLabel: string;
  fit?: { a: number; b: number } | null;
  live?: { x: number; y: number } | null;
}

export const XYGraph: React.FC<XYGraphProps> = ({ points, xMax, yMax, xLabel, yLabel, fit, live }) => {
  const W = 300, H = 210, L = 36, B = 28, T = 10, R = 10;
  const gx = (x: number) => L + (x / xMax) * (W - L - R);
  const gy = (y: number) => H - B - (y / yMax) * (H - B - T);
  const ticks = 5;
  const clip = React.useId().replace(/:/g, '');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${yLabel} against ${xLabel} graph`}>
      <defs><clipPath id={clip}><rect x={L} y={T} width={W - L - R} height={H - B - T} /></clipPath></defs>
      {Array.from({ length: ticks + 1 }, (_, k) => (
        <g key={k}>
          <line x1={gx((k / ticks) * xMax)} x2={gx((k / ticks) * xMax)} y1={T} y2={H - B} stroke={LAB_COLORS.line} />
          <line x1={L} x2={W - R} y1={gy((k / ticks) * yMax)} y2={gy((k / ticks) * yMax)} stroke={LAB_COLORS.line} />
          <text x={gx((k / ticks) * xMax)} y={H - B + 12} textAnchor="middle" fontSize={9} fill={LAB_COLORS.muted}>{+((k / ticks) * xMax).toFixed(2)}</text>
          <text x={L - 4} y={gy((k / ticks) * yMax) + 3} textAnchor="end" fontSize={9} fill={LAB_COLORS.muted}>{+((k / ticks) * yMax).toFixed(2)}</text>
        </g>
      ))}
      <rect x={L} y={T} width={W - L - R} height={H - B - T} fill="none" stroke={LAB_COLORS.muted} strokeOpacity={0.5} />
      <text x={(W + L) / 2} y={H - 3} textAnchor="middle" fontSize={10} fontWeight={600} fill={LAB_COLORS.navy}>{xLabel}</text>
      <text x={10} y={(H - B) / 2} textAnchor="middle" fontSize={10} fontWeight={600} fill={LAB_COLORS.navy}
        transform={`rotate(-90 10 ${(H - B) / 2})`}>{yLabel}</text>
      {fit && (
        <line x1={gx(0)} y1={gy(fit.a)} x2={gx(xMax)} y2={gy(fit.a + fit.b * xMax)} stroke={LAB_COLORS.emerald} strokeWidth={1.8} clipPath={`url(#${clip})`} />
      )}
      {points.map((p, i) => <circle key={i} cx={gx(p.x)} cy={gy(p.y)} r={3.6} fill={LAB_COLORS.blue} stroke="#FFFFFF" strokeWidth={1} />)}
      {live && live.x >= 0 && live.y >= 0 && live.x <= xMax && live.y <= yMax && (
        <circle cx={gx(live.x)} cy={gy(live.y)} r={5} fill="none" stroke={LAB_COLORS.amber} strokeWidth={2} />
      )}
    </svg>
  );
};
