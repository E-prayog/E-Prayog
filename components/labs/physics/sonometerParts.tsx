/** Drawings and physics constants for the sonometer (first law of vibrating strings) lab. */
import React from 'react';
import { LAB_COLORS } from '../../labkit';

/* ── Physics ──────────────────────────────────────────────────────────────── */

export const G = 9.78; // m/s² (Bengaluru), same as the other mechanics labs
/** Steel wire, d = 0.50 mm, ρ = 7850 kg/m³ → μ = ρ·πd²/4. */
export const WIRE_D_MM = 0.5;
export const MU_NOMINAL = 7850 * Math.PI * (WIRE_D_MM / 2000) ** 2; // ≈ 1.541e-3 kg/m
export const HANGER_KG = 0.5, SLOT_KG = 0.5, SLOTS = 6;
export const Q = 300;           // quality factor of the wire's resonance (sharp: window ≈ ±0.15 cm)
export const FORK_TAU = 10;     // s, decay time of a struck fork
export const FORKS = [256, 288, 320, 384, 426.7, 512] as const;

/** Fundamental frequency (Hz) of length l (m) under tension T (N): f = (1/2l)·√(T/μ). */
export const fundamental = (lM: number, T: number, mu: number): number => Math.sqrt(T / mu) / (2 * lM);

/** Normalised response (1 at resonance) of mode n driven at f. */
export const modeResponse = (f: number, fn: number): number => {
  const r = f / fn;
  return (1 / Q) / Math.sqrt((1 - r * r) ** 2 + (r / Q) ** 2);
};

/* ── Bench geometry ───────────────────────────────────────────────────────── */

export const W = 880, H = 580;
export const PLANK_Y = 205;
export const TABLE_Y = 420, TABLE_W = 820;
export const BOX = { x: 60, y: 350, w: 730, h: 70 };
export const X0 = 100, PX = 6.5;                 // 0 cm at x = 100, 6.5 px per cm → 100 cm at 750
export const WIRE_Y = 318;                       // top of the knife-edge bridges
export const PEG = { x: 72, y: 342 };
export const PULLEY = { x: 815, y: 336, r: 11 };
export const HANG_X = PULLEY.x + PULLEY.r;
export const HANG_TOP = 378, HANG_BASE = 470, DISC_H = 8;
export const FORK_ON_BOX = { x: 772, y: BOX.y };
export const PAD = { x: 330, y: PLANK_Y };
export const RACK = { x: 540, y: PLANK_Y, dx: 52 };
export const MASS_SHELF = { x: 120, y: PLANK_Y };

export const cmX = (cm: number): number => X0 + cm * PX;
export const xCm = (x: number): number => (x - X0) / PX;
export const forkProng = (f: number): number => 56 * Math.sqrt(256 / f);

/* ── Pieces ───────────────────────────────────────────────────────────────── */

/** Tuning fork standing on its stem; (x, y) = bottom of the stem. */
export const TuningFork: React.FC<{ x: number; y: number; f: number; amp?: number; t?: number; highlight?: boolean }> = ({ x, y, f, amp = 0, t = 0, highlight }) => {
  const L = forkProng(f);
  const wob = amp * 2.2 * Math.sin(t * 60);
  const top = y - 22 - L;
  return (
    <g>
      <rect x={x - 2.5} y={y - 22} width={5} height={22} rx={2} fill="#9CA3AF" stroke="#4B5563" strokeWidth={0.6} />
      <path d={`M${x - 8} ${y - 22} Q${x} ${y - 30} ${x + 8} ${y - 22}`} fill="none" stroke="#6B7280" strokeWidth={4} />
      <rect x={x - 10 - wob} y={top} width={4} height={L} rx={2} fill="url(#lk-metal)" stroke="#4B5563" strokeWidth={0.6} />
      <rect x={x + 6 + wob} y={top} width={4} height={L} rx={2} fill="url(#lk-metal)" stroke="#4B5563" strokeWidth={0.6} />
      {amp > 0.05 && [1, 2].map(k => (
        <path key={k} d={`M${x + 14 + k * 5} ${top + 8} q5 ${L / 4} 0 ${L / 2}`} fill="none" stroke={LAB_COLORS.emerald} strokeOpacity={amp * 0.8} strokeWidth={1.2} />
      ))}
      <text x={x} y={top - 5} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={highlight ? LAB_COLORS.emerald : LAB_COLORS.navy}>{f} Hz</text>
    </g>
  );
};

/** Knife-edge bridge standing on the box; x = edge position. */
export const Bridge: React.FC<{ x: number; active?: boolean }> = ({ x, active }) => (
  <g>
    <path d={`M${x - 9} ${BOX.y} L${x} ${WIRE_Y} L${x + 9} ${BOX.y} Z`} fill="#B45309" stroke={active ? LAB_COLORS.emerald : '#78350F'} strokeWidth={active ? 2 : 1} />
    <line x1={x} x2={x} y1={BOX.y + 2} y2={BOX.y + 22} stroke={LAB_COLORS.red} strokeWidth={1.2} />
  </g>
);

export const SonometerBox: React.FC = () => (
  <g>
    <rect x={BOX.x} y={BOX.y} width={BOX.w} height={BOX.h} rx={3} fill="url(#lk-wood)" stroke="#8B5E34" filter="url(#lk-shadow)" />
    {[0.2, 0.5, 0.8].map(f => <ellipse key={f} cx={BOX.x + BOX.w * f} cy={BOX.y + 48} rx={16} ry={9} fill="#3F2A1D" opacity={0.85} />)}
    {/* Metre scale along the top edge */}
    <rect x={cmX(0) - 6} y={BOX.y + 2} width={100 * PX + 12} height={18} fill="#FEF9C3" stroke="#CA8A04" strokeOpacity={0.5} />
    {Array.from({ length: 101 }, (_, c) => (
      <line key={c} x1={cmX(c)} x2={cmX(c)} y1={BOX.y + 2} y2={BOX.y + 2 + (c % 10 === 0 ? 9 : c % 5 === 0 ? 6 : 3.5)} stroke="#713F12" strokeWidth={0.6} />
    ))}
    {Array.from({ length: 11 }, (_, k) => (
      <text key={k} x={cmX(k * 10)} y={BOX.y + 18} textAnchor="middle" fontSize={7} fill="#713F12">{k * 10}</text>
    ))}
    {/* Peg, pulley bracket, pulley */}
    <circle cx={PEG.x} cy={PEG.y} r={4} fill="#4B5563" />
    <rect x={BOX.x + BOX.w} y={PULLEY.y - 4} width={PULLEY.x - BOX.x - BOX.w} height={8} fill="#6B7280" />
    <circle cx={PULLEY.x} cy={PULLEY.y} r={PULLEY.r} fill="url(#lk-metal)" stroke="#4B5563" />
    <circle cx={PULLEY.x} cy={PULLEY.y} r={2.5} fill="#374151" />
    <text x={BOX.x + 10} y={BOX.y + BOX.h - 6} fontSize={8.5} fill="#FEF3C7">Steel wire · d = {WIRE_D_MM} mm · μ = {(MU_NOMINAL * 1000).toFixed(2)} g/m</text>
  </g>
);

/** Weight hanger with `n` slotted masses. */
export const Hanger: React.FC<{ n: number }> = ({ n }) => (
  <g>
    <line x1={HANG_X} x2={HANG_X} y1={HANG_TOP - 6} y2={HANG_BASE} stroke="#374151" strokeWidth={2} />
    <path d={`M${HANG_X} ${HANG_TOP - 6} q-6 -6 0 -10`} fill="none" stroke="#374151" strokeWidth={1.6} />
    <rect x={HANG_X - 20} y={HANG_BASE} width={40} height={6} rx={2} fill="#374151" />
    {Array.from({ length: n }, (_, k) => <MassDisc key={k} x={HANG_X} y={HANG_BASE - (k + 1) * DISC_H} />)}
    <text x={HANG_X + 24} y={HANG_BASE + 6} fontSize={8} fill={LAB_COLORS.muted}>{(HANGER_KG + n * SLOT_KG).toFixed(1)} kg</text>
  </g>
);

/** One 0.5 kg slotted mass; (x, y) = top-centre. */
export const MassDisc: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <g>
    <rect x={x - 18} y={y} width={36} height={DISC_H - 1} rx={2} fill="#9CA3AF" stroke="#4B5563" strokeWidth={0.7} />
    <rect x={x - 1.5} y={y} width={8} height={DISC_H - 1} fill="#4B5563" opacity={0.55} />
  </g>
);

export const RubberPad: React.FC = () => (
  <g>
    <rect x={PAD.x - 30} y={PAD.y - 16} width={60} height={16} rx={6} fill="#1F2937" />
    <text x={PAD.x} y={PAD.y - 22} textAnchor="middle" fontSize={8.5} fill={LAB_COLORS.muted}>rubber pad — strike here</text>
  </g>
);

/** Paper rider (a folded V of paper) sitting on the wire at x. */
export const Rider: React.FC<{ x: number; y: number; rot?: number }> = ({ x, y, rot = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${rot})`}>
    <path d="M-6 -8 L0 0 L6 -8" fill="#FFFFFF" stroke="#DC2626" strokeWidth={1.3} />
  </g>
);

/* ── Magnified scale under a bridge ───────────────────────────────────────── */

export const ScaleStrip: React.FC<{ value: number; title: string }> = ({ value, title }) => {
  const PXC = 44, Wd = 300, cx = Wd / 2;
  const xOf = (cm: number) => cx + (cm - value) * PXC;
  const lo = Math.floor(value - 3.5), hi = Math.ceil(value + 3.5);
  const ticks: number[] = [];
  for (let mm = lo * 10; mm <= hi * 10; mm++) ticks.push(mm);
  return (
    <svg viewBox={`0 0 ${Wd} 74`} className="w-full h-auto" role="img" aria-label={`${title}: magnified metre scale`}>
      <rect x={1} y={1} width={Wd - 2} height={72} rx={8} fill="#F8FAFC" stroke="#CBD5E1" />
      <text x={8} y={13} fontSize={9.5} fontWeight={700} fill={LAB_COLORS.muted}>{title}</text>
      <rect x={6} y={18} width={Wd - 12} height={32} fill="#FEF9C3" stroke="#EAB308" strokeOpacity={0.5} />
      {ticks.map(mm => {
        const x = xOf(mm / 10);
        if (x < 8 || x > Wd - 8) return null;
        const big = mm % 10 === 0, mid = mm % 5 === 0;
        return (
          <g key={mm}>
            <line x1={x} x2={x} y1={18} y2={18 + (big ? 15 : mid ? 10 : 6)} stroke="#713F12" strokeWidth={big ? 1.1 : 0.6} />
            {big && <text x={x} y={45} textAnchor="middle" fontSize={9} fill="#713F12">{mm / 10}</text>}
          </g>
        );
      })}
      <path d={`M${cx - 7} 64 L${cx} 50 L${cx + 7} 64 Z`} fill="#B45309" />
      <line x1={cx} x2={cx} y1={18} y2={50} stroke={LAB_COLORS.red} strokeWidth={1.2} />
      <text x={cx + 12} y={66} fontSize={8} fill={LAB_COLORS.muted}>knife edge</text>
    </svg>
  );
};

/* ── f vs 1/l graph ───────────────────────────────────────────────────────── */

export const FreqGraph: React.FC<{ pts: { x: number; y: number }[]; slope: number | null }> = ({ pts, slope }) => {
  const L = 44, R = 320, T = 14, B = 200;
  const xMax = Math.max(12, ...pts.map(p => p.x)) * 1.1, yMax = Math.max(560, ...pts.map(p => p.y)) * 1.05;
  const gx = (v: number) => L + (v / xMax) * (R - L);
  const gy = (v: number) => B - (v / yMax) * (B - T);
  const xt = Array.from({ length: 6 }, (_, k) => Math.round((xMax / 5) * k));
  const yt = Array.from({ length: 6 }, (_, k) => Math.round((yMax / 5) * k / 10) * 10);
  return (
    <svg viewBox="0 0 340 240" className="w-full h-auto" role="img" aria-label="Graph of frequency against reciprocal of resonant length">
      {xt.map(v => <g key={`x${v}`}><line x1={gx(v)} x2={gx(v)} y1={T} y2={B} stroke="#E2E8F0" /><text x={gx(v)} y={B + 13} textAnchor="middle" fontSize={9} fill={LAB_COLORS.muted}>{v}</text></g>)}
      {yt.map(v => <g key={`y${v}`}><line x1={L} x2={R} y1={gy(v)} y2={gy(v)} stroke="#E2E8F0" /><text x={L - 5} y={gy(v) + 3} textAnchor="end" fontSize={9} fill={LAB_COLORS.muted}>{v}</text></g>)}
      <line x1={L} x2={R} y1={B} y2={B} stroke={LAB_COLORS.navy} /><line x1={L} x2={L} y1={T} y2={B} stroke={LAB_COLORS.navy} />
      <text x={(L + R) / 2} y={232} textAnchor="middle" fontSize={10} fontWeight={600} fill={LAB_COLORS.navy}>1/l (m⁻¹)</text>
      <text x={11} y={(T + B) / 2} textAnchor="middle" fontSize={10} fontWeight={600} fill={LAB_COLORS.navy} transform={`rotate(-90 11 ${(T + B) / 2})`}>f (Hz)</text>
      {slope !== null && <line x1={gx(0)} y1={gy(0)} x2={gx(xMax)} y2={gy(Math.min(yMax, slope * xMax))} stroke={LAB_COLORS.blue} strokeWidth={1.6} strokeDasharray="5 3" />}
      {pts.map((p, k) => <circle key={k} cx={gx(p.x)} cy={gy(p.y)} r={4} fill={LAB_COLORS.emerald} />)}
    </svg>
  );
};

/* ── Shelf icons ──────────────────────────────────────────────────────────── */

export const SonoIcons = {
  box: <g><rect x={-32} y={-6} width={64} height={18} rx={2} fill="#C8A27A" stroke="#8B5E34" /><line x1={-30} x2={28} y1={-10} y2={-10} stroke="#64748B" /><circle cx={30} cy={-9} r={4} fill="#9CA3AF" /></g>,
  bridges: <g><path d="M-22 14 L-14 -12 L-6 14 Z" fill="#B45309" /><path d="M6 14 L14 -12 L22 14 Z" fill="#B45309" /></g>,
  hanger: <g><line x1={0} x2={0} y1={-24} y2={14} stroke="#374151" strokeWidth={2} /><rect x={-14} y={14} width={28} height={5} fill="#374151" /><path d="M0 -24 q-5 -5 0 -8" fill="none" stroke="#374151" /></g>,
  masses: <g>{[0, 1, 2, 3].map(k => <rect key={k} x={-16} y={10 - k * 8} width={32} height={7} rx={2} fill="#9CA3AF" stroke="#4B5563" strokeWidth={0.6} />)}</g>,
  pad: <rect x={-24} y={-6} width={48} height={14} rx={6} fill="#1F2937" />,
  forks: <g>{[-14, 0, 14].map((x, k) => <g key={x}><rect x={x - 1.5} y={4} width={3} height={14} fill="#9CA3AF" /><rect x={x - 5} y={-20 + k * 5} width={2.5} height={24 - k * 5} fill="#9CA3AF" /><rect x={x + 2.5} y={-20 + k * 5} width={2.5} height={24 - k * 5} fill="#9CA3AF" /></g>)}</g>,
  rider: <path d="M-10 -6 L0 8 L10 -6" fill="#FFFFFF" stroke="#DC2626" strokeWidth={2} />,
};
