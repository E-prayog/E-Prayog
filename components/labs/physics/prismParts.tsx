/** Drawing pieces for the glass-prism lab: pins, protractor, magnified scales, sight view, i–δ graph. */
import React, { useState } from 'react';
import { LAB_COLORS, useSvgPoint, type Pt } from '../../labkit';
import { add, mul, rot, clamp, type Reading } from './prismOptics';

const PHYS = LAB_COLORS.blue;

/* ── Map pin (draggable) ──────────────────────────────────────────────────── */

interface PinProps {
  svgRef: React.RefObject<SVGSVGElement | null>;
  at: Pt;
  color: string;
  name: string;
  label: string;
  disabled?: boolean;
  onDrop: (p: Pt) => void;
  /** Arrow keys: fine nudge (−1 / +1), shift for a bigger step. */
  onNudge?: (dir: 1 | -1, big: boolean) => void;
}

/** A drawing pin stuck into the board. Drag it anywhere; it is pushed in where you let go. */
export const MapPin: React.FC<PinProps> = ({ svgRef, at, color, name, label, disabled, onDrop, onNudge }) => {
  const toSvg = useSvgPoint(svgRef);
  const [drag, setDrag] = useState<{ p: Pt; off: Pt } | null>(null);
  const pos = drag?.p ?? at;
  return (
    <g role="button" tabIndex={disabled ? -1 : 0} aria-label={label} className="lab-draggable"
      style={{ cursor: disabled ? 'default' : drag ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none' }}
      onPointerDown={e => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = toSvg(e.clientX, e.clientY);
        setDrag({ p: at, off: { x: p.x - at.x, y: p.y - at.y } });
      }}
      onPointerMove={e => {
        if (!drag) return;
        const p = toSvg(e.clientX, e.clientY);
        setDrag({ ...drag, p: { x: p.x - drag.off.x, y: p.y - drag.off.y } });
      }}
      onPointerUp={e => {
        if (!drag) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        onDrop(drag.p);
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={e => {
        if (disabled || !onNudge) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); onNudge(1, e.shiftKey); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); onNudge(-1, e.shiftKey); }
      }}>
      <circle cx={pos.x} cy={pos.y} r={15} fill="transparent" />
      {drag && <circle cx={pos.x} cy={pos.y} r={11} fill={color} opacity={0.12} />}
      <ellipse cx={pos.x + 2} cy={pos.y + 3} rx={6} ry={3} fill="#102A43" opacity={drag ? 0.08 : 0.2} />
      <line x1={pos.x} y1={pos.y} x2={pos.x} y2={pos.y - (drag ? 18 : 12)} stroke="#64748B" strokeWidth={1.4} />
      <circle cx={pos.x} cy={pos.y - (drag ? 20 : 14)} r={5} fill={color} stroke="#FFFFFF" strokeWidth={1.3} />
      <circle cx={pos.x} cy={pos.y} r={1.4} fill="#0F172A" />
      <text x={pos.x + 8} y={pos.y - 16} fontSize={11} fontWeight={700} fill={LAB_COLORS.navy}>{name}</text>
    </g>
  );
};

/* ── Protractor laid on the board ─────────────────────────────────────────── */

export const Protractor: React.FC<{ c: Pt; n: Pt; r: number; flip: boolean }> = ({ c, n, r, flip }) => {
  const at = (deg: number, rr: number) => add(c, mul(rot(n, flip ? -deg : deg), rr));
  const a0 = at(-90, r), a1 = at(90, r);
  return (
    <g aria-hidden opacity={0.92}>
      <path d={`M${a0.x} ${a0.y} A${r} ${r} 0 0 ${flip ? 0 : 1} ${a1.x} ${a1.y} Z`} fill="#DBEAFE" fillOpacity={0.28} stroke={PHYS} strokeWidth={0.8} />
      {Array.from({ length: 181 }, (_, k) => {
        const deg = k - 90;
        const big = deg % 10 === 0, mid = deg % 5 === 0;
        const p1 = at(deg, r), p2 = at(deg, r - (big ? 10 : mid ? 7 : 4));
        return <line key={k} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={PHYS} strokeWidth={big ? 1 : 0.45} />;
      })}
      {Array.from({ length: 10 }, (_, k) => k * 10).map(deg => {
        const pl = at(deg, r - 18);
        return <text key={deg} x={pl.x} y={pl.y + 3} textAnchor="middle" fontSize={7.5} fill={PHYS}>{deg}</text>;
      })}
    </g>
  );
};

/* ── Magnified protractor edge (read to 0.5°) ─────────────────────────────── */

/**
 * Close-up of the protractor rim: 1° divisions, numbered every 5°. The pencil line
 * crosses the rim at `value`; the student estimates the reading to half a degree.
 */
export const AngleStrip: React.FC<{ value: number; title: string; color?: string }> = ({ value, title, color = LAB_COLORS.red }) => {
  const PX = 15, Wd = 300, cx = Wd / 2;
  const c0 = Math.round(value);
  const xOf = (deg: number) => cx + (deg - value) * PX;
  const ticks: number[] = [];
  for (let d = c0 - 11; d <= c0 + 11; d++) ticks.push(d);
  return (
    <svg viewBox={`0 0 ${Wd} 74`} className="w-full h-auto" role="img" aria-label={`${title}: magnified protractor scale`}>
      <rect x={1} y={1} width={Wd - 2} height={72} rx={8} fill="#F8FAFC" stroke="#CBD5E1" />
      <text x={8} y={13} fontSize={9.5} fontWeight={700} fill={LAB_COLORS.muted}>{title}</text>
      <rect x={6} y={18} width={Wd - 12} height={34} fill="#EFF6FF" stroke="#BFDBFE" />
      {ticks.map(d => {
        const x = xOf(d);
        if (x < 8 || x > Wd - 8) return null;
        const big = d % 5 === 0;
        return (
          <g key={d}>
            <line x1={x} x2={x} y1={18} y2={18 + (big ? 16 : 9)} stroke={PHYS} strokeWidth={big ? 1.2 : 0.7} />
            {big && <text x={x} y={46} textAnchor="middle" fontSize={9} fill={PHYS}>{d}</text>}
          </g>
        );
      })}
      <line x1={cx} x2={cx} y1={14} y2={36} stroke={color} strokeWidth={1.6} />
      <path d={`M${cx - 4} 58 L${cx + 4} 58 L${cx} 51 Z`} fill={color} />
      <text x={cx} y={68} textAnchor="middle" fontSize={8.5} fill={LAB_COLORS.muted}>pencil line crosses the rim here</text>
    </svg>
  );
};

/* ── View through face AC ─────────────────────────────────────────────────── */

/** Offsets are signed distances (board units) of each object from the true emergent ray. */
export const SightView: React.FC<{ active: boolean; p3: number | null; p4: number | null; tol: number }> = ({ active, p3, p4, tol }) => {
  const MAG = 7, cx = 110;
  const ok = (o: number | null) => o !== null && Math.abs(o) <= tol;
  const pin = (o: number | null, near: boolean, name: string) => {
    if (o === null) return null;
    const x = clamp(cx + o * MAG, 10, 210);
    return (
      <g>
        <rect x={x - (near ? 3 : 2.2)} y={near ? 8 : 18} width={near ? 6 : 4.4} height={near ? 88 : 72} rx={2} fill={ok(o) ? LAB_COLORS.emerald : PHYS} opacity={near ? 0.95 : 0.8} />
        <text x={x} y={near ? 106 : 104} textAnchor="middle" fontSize={8} fill={LAB_COLORS.navy}>{name}</text>
      </g>
    );
  };
  return (
    <svg viewBox="0 0 220 112" className="w-full h-auto" role="img" aria-label="View through face AC of the prism">
      <rect x={2} y={2} width={216} height={108} rx={8} fill="#F8FAFC" stroke="#CBD5E1" />
      {!active ? (
        <text x={110} y={58} textAnchor="middle" fontSize={10.5} fill={LAB_COLORS.faint}>Stick P₁ and P₂ on the incident line first</text>
      ) : (
        <>
          {/* Refracted images of P1, P2 seen through the glass (slightly coloured fringes) */}
          <rect x={cx - 2.5} y={26} width={5} height={58} rx={2} fill={LAB_COLORS.red} opacity={0.55} />
          <rect x={cx - 1.5} y={32} width={3} height={50} rx={1.5} fill="#F87171" opacity={0.5} />
          <text x={cx} y={22} textAnchor="middle" fontSize={8} fill={LAB_COLORS.red}>images of P₁ P₂</text>
          {pin(p4, false, 'P₄')}
          {pin(p3, true, 'P₃')}
        </>
      )}
    </svg>
  );
};

/* ── i–δ graph ────────────────────────────────────────────────────────────── */

export const DeviationGraph: React.FC<{ readings: Reading[]; q: { a: number; b: number; c: number } | null }> = ({ readings, q }) => {
  const L = 40, R = 320, T = 14, B = 210;
  const gx = (i: number) => L + ((i - 25) / 60) * (R - L);
  const gy = (d: number) => B - ((d - 35) / 25) * (B - T);
  const curve = q && q.c > 0
    ? Array.from({ length: 61 }, (_, k) => 25 + k).map(i => `${gx(i)},${gy(clamp(q.a + q.b * i + q.c * i * i, 35, 60))}`).join(' ')
    : null;
  return (
    <svg viewBox="0 0 340 250" className="w-full h-auto" role="img" aria-label="Graph of angle of deviation against angle of incidence">
      {[25, 35, 45, 55, 65, 75, 85].map(i => (
        <g key={i}><line x1={gx(i)} x2={gx(i)} y1={T} y2={B} stroke="#E2E8F0" /><text x={gx(i)} y={B + 13} textAnchor="middle" fontSize={9} fill={LAB_COLORS.muted}>{i}</text></g>
      ))}
      {[35, 40, 45, 50, 55, 60].map(d => (
        <g key={d}><line x1={L} x2={R} y1={gy(d)} y2={gy(d)} stroke="#E2E8F0" /><text x={L - 5} y={gy(d) + 3} textAnchor="end" fontSize={9} fill={LAB_COLORS.muted}>{d}</text></g>
      ))}
      <line x1={L} x2={R} y1={B} y2={B} stroke={LAB_COLORS.navy} /><line x1={L} x2={L} y1={T} y2={B} stroke={LAB_COLORS.navy} />
      <text x={(L + R) / 2} y={244} textAnchor="middle" fontSize={10} fontWeight={600} fill={LAB_COLORS.navy}>Angle of incidence i (°)</text>
      <text x={11} y={(T + B) / 2} textAnchor="middle" fontSize={10} fontWeight={600} fill={LAB_COLORS.navy} transform={`rotate(-90 11 ${(T + B) / 2})`}>Deviation δ (°)</text>
      {curve && <polyline points={curve} fill="none" stroke={PHYS} strokeWidth={1.8} strokeDasharray="5 3" />}
      {readings.map((r, k) => <circle key={k} cx={gx(r.i)} cy={gy(r.d)} r={4} fill={LAB_COLORS.emerald} />)}
    </svg>
  );
};

/* ── Shelf icons ──────────────────────────────────────────────────────────── */

export const PrismIcons = {
  board: <g><rect x={-30} y={-22} width={60} height={44} rx={3} fill="#C8A27A" stroke="#8B5E34" /><rect x={-24} y={-17} width={48} height={34} fill="#FFFFFF" /></g>,
  prism: <path d="M0 -24 L-24 18 L24 18 Z" fill="#E0F2FE" fillOpacity={0.8} stroke="#334E68" strokeWidth={1.5} />,
  pins: <g><rect x={-22} y={4} width={44} height={14} rx={4} fill="#DC2626" />{[-14, -5, 4, 13].map(x => <g key={x}><line x1={x} x2={x} y1={4} y2={-14} stroke="#64748B" /><circle cx={x} cy={-15} r={3} fill={x < 0 ? '#DC2626' : PHYS} /></g>)}</g>,
  protractor: <g><path d="M-26 12 A26 26 0 0 1 26 12 Z" fill="#DBEAFE" stroke={PHYS} />{[-60, -30, 0, 30, 60].map(a => <line key={a} x1={26 * Math.sin(a * Math.PI / 180)} y1={12 - 26 * Math.cos(a * Math.PI / 180)} x2={21 * Math.sin(a * Math.PI / 180)} y2={12 - 21 * Math.cos(a * Math.PI / 180)} stroke={PHYS} />)}</g>,
};
