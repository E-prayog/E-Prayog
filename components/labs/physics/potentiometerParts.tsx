/**
 * Drawings and geometry for the 10-wire potentiometer bench (PotentiometerLab).
 * The board carries ten 100 cm wires joined in a zig-zag: wire 0 runs left → right
 * at the bottom from A (l = 0), wire 1 runs back right → left, … wire 9 ends at B
 * (l = 1000 cm) at the top left.
 */
import React from 'react';
import { LAB_COLORS, type Pt } from '../../labkit';

export const POT = {
  W: 900, H: 640,
  X0: 120, X1: 820,
  WY0: 336, DY: 18, NW: 10,       // bottom wire y, spacing, number of wires
  BOARD: { x: 84, y: 146, w: 772, h: 226 },
  TABLE_Y: 496,
  SHELF: { x: 16, y: 510, w: 868, h: 120 },
  DRIVER: { x: 120, y: 118 },
  K1: { x: 270, y: 94 },
  RHEO: { x0: 420, x1: 700, y: 72 },
  E1: { x: 150, y: 482 },
  E2: { x: 280, y: 482 },
  K2: { x: 440, y: 450 },
  GALVO: { x: 650, y: 428 },
} as const;

export const PX = (POT.X1 - POT.X0) / 100;
export const wireY = (i: number) => POT.WY0 - i * POT.DY;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Board point of balancing length l (cm, 0…1000). */
export function lToPoint(l: number): Pt & { wire: number; local: number } {
  const i = clamp(Math.floor(l / 100), 0, POT.NW - 1);
  const local = l - i * 100;
  const x = i % 2 === 0 ? POT.X0 + local * PX : POT.X1 - local * PX;
  return { x, y: wireY(i), wire: i, local };
}

/** Nearest l for a pointer position on the board (snapped to 1 mm). */
export function pointToL(p: Pt): number {
  const i = clamp(Math.round((POT.WY0 - p.y) / POT.DY), 0, POT.NW - 1);
  const cm = clamp((p.x - POT.X0) / PX, 0, 100);
  const local = i % 2 === 0 ? cm : 100 - cm;
  return clamp(Math.round((i * 100 + local) * 10) / 10, 0.5, 999.5);
}

export const RHEO_MAX = 10; // Ω — usable range for balancing E₁ ≈ 1.45 V is about 0–3.5 Ω
/** Rheostat resistance between its end terminal and the slider, for slider fraction f. */
export const rheoR = (f: number) => RHEO_MAX * f;

/* ── Board ────────────────────────────────────────────────────────────────── */

export const PotBoard: React.FC = () => {
  const { X0, X1, NW, BOARD } = POT;
  return (
    <g>
      <rect x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={6} fill="url(#lk-wood)" stroke="#A16207" strokeOpacity={0.4} filter="url(#lk-shadow)" />
      {/* metre scale under the bottom wire */}
      <rect x={X0} y={POT.WY0 + 8} width={X1 - X0} height={20} fill="#FEF9C3" stroke="#CA8A04" strokeOpacity={0.4} />
      {Array.from({ length: 201 }, (_, h) => (
        <line key={h} x1={X0 + h * PX / 2} x2={X0 + h * PX / 2} y1={POT.WY0 + 8} y2={POT.WY0 + 8 + (h % 20 === 0 ? 12 : h % 2 === 0 ? 7 : 4)} stroke="#713F12" strokeWidth={h % 20 === 0 ? 0.7 : 0.4} />
      ))}
      {Array.from({ length: 11 }, (_, c) => <text key={c} x={X0 + c * 10 * PX} y={POT.WY0 + 26} textAnchor="middle" fontSize={7} fill="#713F12">{c * 10}</text>)}
      {/* zig-zag joins */}
      {Array.from({ length: NW - 1 }, (_, i) => {
        const right = i % 2 === 0;
        const x = right ? X1 : X0;
        return <path key={i} d={`M${x} ${wireY(i)} h${right ? 10 : -10} V${wireY(i + 1)} h${right ? -10 : 10}`} fill="none" stroke="#C2410C" strokeWidth={4} />;
      })}
      {Array.from({ length: NW }, (_, i) => (
        <g key={i}>
          <line x1={X0} x2={X1} y1={wireY(i)} y2={wireY(i)} stroke="#64748B" strokeWidth={1.4} />
          <text x={X0 - 22} y={wireY(i) + 3} textAnchor="end" fontSize={7.5} fill={LAB_COLORS.navy}>{i % 2 === 0 ? i * 100 : (i + 1) * 100}</text>
          <text x={X1 + 26} y={wireY(i) + 3} fontSize={7.5} fill={LAB_COLORS.navy}>{i % 2 === 0 ? (i + 1) * 100 : i * 100}</text>
        </g>
      ))}
      <path d={`M${X0} ${wireY(0)} h-16`} stroke="#C2410C" strokeWidth={4} />
      <path d={`M${X0} ${wireY(NW - 1)} h-16`} stroke="#C2410C" strokeWidth={4} />
      <text x={BOARD.x + BOARD.w - 8} y={BOARD.y + 13} textAnchor="end" fontSize={9} fontWeight={700} fill={LAB_COLORS.navy}>10-wire potentiometer · 1000 cm</text>
    </g>
  );
};

/* ── Rheostat ─────────────────────────────────────────────────────────────── */

export const Rheostat: React.FC<{ frac: number; onDown?: (e: React.PointerEvent<SVGGElement>) => void; onMove?: (e: React.PointerEvent<SVGGElement>) => void; onUp?: () => void; onKey?: (e: React.KeyboardEvent<SVGGElement>) => void }> = ({
  frac, onDown, onMove, onUp, onKey,
}) => {
  const { x0, x1, y } = POT.RHEO;
  const sx = x0 + 20 + frac * (x1 - x0 - 40);
  return (
    <g>
      <rect x={x0} y={y + 22} width={x1 - x0} height={12} rx={3} fill="#334E68" filter="url(#lk-shadow)" />
      <rect x={x0 + 14} y={y} width={x1 - x0 - 28} height={24} rx={11} fill="#D6D3D1" />
      {Array.from({ length: 46 }, (_, i) => <line key={i} x1={x0 + 18 + i * 5.6} x2={x0 + 20 + i * 5.6} y1={y + 1} y2={y + 23} stroke="#78716C" strokeWidth={1.1} />)}
      <rect x={x0 + 10} y={y - 16} width={x1 - x0 - 20} height={5} fill="url(#lk-metal)" />
      <rect x={x0 + 4} y={y - 18} width={8} height={44} fill="#475569" />
      <rect x={x1 - 12} y={y - 18} width={8} height={44} fill="#475569" />
      <g role="slider" tabIndex={0} aria-label="Rheostat slider: drag, or use arrow keys" aria-valuemin={0} aria-valuemax={RHEO_MAX}
        aria-valuenow={Math.round(rheoR(frac) * 10) / 10} className="lab-draggable"
        style={{ cursor: 'ew-resize', touchAction: 'none', outline: 'none' }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}>
        <rect x={sx - 14} y={y - 24} width={28} height={52} fill="transparent" />
        <rect x={sx - 7} y={y - 21} width={14} height={11} rx={2} fill="#1F2937" />
        <path d={`M${sx - 4} ${y - 10} h8 l-4 10 Z`} fill="#CA8A04" />
      </g>
      <text x={(x0 + x1) / 2} y={y + 46} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={LAB_COLORS.navy}>Rheostat Rh (0–{RHEO_MAX} Ω)</text>
    </g>
  );
};

export const rheoPosts = () => ({ end: { x: POT.RHEO.x0 + 8, y: POT.RHEO.y + 40 }, slide: { x: POT.RHEO.x1 - 8, y: POT.RHEO.y - 24 } });

/* ── Two-way key ──────────────────────────────────────────────────────────── */

export type TwoWay = 0 | 1 | 2;
export const twoWayPosts = (x: number, y: number) => ({ t1: { x: x - 44, y: y + 4 }, tc: { x, y: y + 22 }, t2: { x: x + 44, y: y + 4 } });

export const TwoWayKey: React.FC<{ x: number; y: number; pos: TwoWay; onSet: (p: TwoWay) => void; disabled?: boolean }> = ({ x, y, pos, onSet, disabled }) => {
  const plug = (side: 1 | 2) => {
    const px = side === 1 ? x - 22 : x + 22;
    const inn = pos === side;
    return (
      <g role="button" tabIndex={disabled ? -1 : 0} aria-pressed={inn} aria-label={`Two-way key: ${inn ? 'remove' : 'insert'} plug in gap ${side}`}
        className="lab-draggable" style={{ cursor: disabled ? 'not-allowed' : 'pointer', outline: 'none' }}
        onClick={() => { if (!disabled) onSet(inn ? 0 : side); }}
        onKeyDown={e => { if (!disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSet(inn ? 0 : side); } }}>
        <rect x={px - 12} y={y - 40} width={24} height={44} fill="transparent" />
        <g style={{ transform: `translateY(${inn ? 0 : -16}px)`, transition: 'transform 0.25s ease-out' }}>
          <rect x={px - 3.5} y={y - 20} width={7} height={16} fill="#B45309" />
          <rect x={px - 8} y={y - 31} width={16} height={12} rx={4} fill="#111827" />
        </g>
      </g>
    );
  };
  return (
    <g aria-label="Two-way key">
      <rect x={x - 58} y={y - 6} width={116} height={34} rx={3} fill="#3F2A1D" filter="url(#lk-shadow)" />
      <rect x={x - 54} y={y - 10} width={26} height={10} rx={2} fill="#D4A017" />
      <rect x={x - 13} y={y - 10} width={26} height={10} rx={2} fill="#D4A017" />
      <rect x={x + 28} y={y - 10} width={26} height={10} rx={2} fill="#D4A017" />
      {plug(1)}{plug(2)}
      <text x={x} y={y + 40} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={LAB_COLORS.navy}>
        Two-way key · {pos === 0 ? 'open' : pos === 1 ? 'cell E₁ in circuit' : 'cell E₂ in circuit'}
      </text>
    </g>
  );
};
