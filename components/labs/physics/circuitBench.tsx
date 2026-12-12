/**
 * Shared pieces for the bridge-type electrical labs (Metre Bridge, Potentiometer):
 * jockey tapping, galvanometer scaling, a small linear solver, cell drawings,
 * a reading input and a magnifier that shows the wire's mm scale at the jockey.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LAB_COLORS } from '../../labkit';

/* ── Galvanometer ─────────────────────────────────────────────────────────── */

/** Centre-zero galvanometer: ±30 divisions. */
export const GALVO_DIVS = 30;
/** A deflection smaller than this (divisions) cannot be seen — that is "null". */
export const NULL_DIV = 0.5;

/* ── Jockey tap ───────────────────────────────────────────────────────────── */

/**
 * A jockey must be tapped, not dragged while pressed (that scrapes the wire).
 * tap() makes contact for `ms`; holding the pointer keeps contact.
 */
export function useJockeyTap(ms = 1100): { contact: boolean; tap: () => void; press: (on: boolean) => void } {
  const [contact, setContact] = useState(false);
  const timer = useRef<number | null>(null);
  const clear = () => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => clear, []);
  const tap = useCallback(() => {
    clear();
    setContact(true);
    timer.current = window.setTimeout(() => setContact(false), ms);
  }, [ms]);
  const press = useCallback((on: boolean) => { clear(); setContact(on); }, []);
  return { contact, tap, press };
}

/* ── Linear algebra ───────────────────────────────────────────────────────── */

/** Solves A·x = b by Gaussian elimination with partial pivoting (small systems). */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}

/* ── Drawings ─────────────────────────────────────────────────────────────── */

export type CellKind = 'leclanche' | 'daniell' | 'accumulator';

/** Terminal posts of a <CellShape> drawn at (x, y) = bottom-centre. */
export const cellPosts = (x: number, y: number) => ({ plus: { x: x + 20, y: y - 62 }, minus: { x: x - 20, y: y - 62 } });

export const CellShape: React.FC<{ x: number; y: number; kind: CellKind; label: string }> = ({ x, y, kind, label }) => {
  const body = kind === 'accumulator' ? '#1F2937' : kind === 'daniell' ? '#9A3412' : '#E7E5E4';
  const text = kind === 'leclanche' ? '#1F2937' : '#F9FAFB';
  return (
    <g filter="url(#lk-shadow)">
      {kind === 'leclanche' ? (
        <>
          <rect x={x - 28} y={y - 56} width={56} height={56} rx={6} fill="url(#lk-glass)" stroke="#94A3B8" />
          <rect x={x - 22} y={y - 30} width={44} height={28} fill="#CBD5E1" opacity={0.6} />
          <rect x={x - 9} y={y - 52} width={18} height={46} rx={3} fill="#57534E" />
        </>
      ) : (
        <rect x={x - 30} y={y - 56} width={60} height={56} rx={5} fill={body} stroke="#0F172A" strokeOpacity={0.4} />
      )}
      <rect x={x + 16} y={y - 66} width={8} height={10} fill="#B45309" />
      <rect x={x - 24} y={y - 66} width={8} height={10} fill="#B45309" />
      <text x={x} y={y - 12} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={text}>{label}</text>
    </g>
  );
};

/** Jockey drawn with its knife edge at (x, y); lifts 6 units when not in contact. */
export const JockeyShape: React.FC<{ x: number; y: number; contact: boolean }> = ({ x, y, contact }) => {
  const dy = contact ? 0 : -6;
  return (
    <g style={{ transform: `translateY(${dy}px)`, transition: 'transform 0.12s ease-out' }}>
      <path d={`M${x} ${y} l-5 -10 h10 Z`} fill="#CA8A04" stroke="#78350F" strokeWidth={0.8} />
      <rect x={x - 6} y={y - 36} width={12} height={26} rx={4} fill="#1F2937" />
      <rect x={x - 3} y={y - 33} width={2} height={20} fill="#FFFFFF" opacity={0.25} />
    </g>
  );
};

/* ── Magnifier ────────────────────────────────────────────────────────────── */

/**
 * Hand-lens view of the scale under the jockey: ±2 cm with mm divisions, so the
 * student can read the balancing length to the least count (1 mm).
 */
export const ScaleMagnifier: React.FC<{ local: number; caption: string; contact: boolean }> = ({ local, caption, contact }) => {
  const W = 300, H = 96, MID = W / 2, PXMM = 6.5;
  const lo = Math.floor((local - 2.4) * 10), hi = Math.ceil((local + 2.4) * 10);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto rounded-xl" style={{ background: '#FEFCE8', border: `1px solid ${LAB_COLORS.line}` }} role="img"
      aria-label={`Magnified scale at the jockey, ${caption}`}>
      <line x1={0} x2={W} y1={30} y2={30} stroke="#57534E" strokeWidth={2} />
      {Array.from({ length: hi - lo + 1 }, (_, k) => {
        const mm = lo + k;
        if (mm < 0 || mm > 1000) return null;
        const x = MID + (mm / 10 - local) * 10 * PXMM;
        if (x < -2 || x > W + 2) return null;
        const big = mm % 10 === 0, half = mm % 5 === 0;
        return (
          <g key={mm}>
            <line x1={x} x2={x} y1={34} y2={34 + (big ? 22 : half ? 15 : 9)} stroke="#1C1917" strokeWidth={big ? 1.4 : 0.8} />
            {big && <text x={x} y={72} textAnchor="middle" fontSize={11} fontWeight={700} fill="#1C1917">{mm / 10}</text>}
          </g>
        );
      })}
      <path d={`M${MID} 30 l-6 -14 h12 Z`} fill="#CA8A04" stroke="#78350F" transform={contact ? undefined : 'translate(0 -5)'} />
      <line x1={MID} x2={MID} y1={30} y2={60} stroke={LAB_COLORS.red} strokeWidth={0.8} strokeDasharray="2 2" />
      <text x={6} y={90} fontSize={9.5} fill={LAB_COLORS.muted}>{caption} · 1 small division = 1 mm</text>
    </svg>
  );
};

/* ── Number input ─────────────────────────────────────────────────────────── */

export const ReadingField: React.FC<{ label: string; value: string; onChange: (v: string) => void; unit?: string; disabled?: boolean }> = ({
  label, value, onChange, unit, disabled,
}) => {
  const id = React.useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium" style={{ color: LAB_COLORS.muted }}>{label}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="number" inputMode="decimal" step="0.1" value={value} disabled={disabled}
          onChange={e => onChange(e.target.value)}
          className="w-full rounded-xl px-3 py-2 text-sm border tabular-nums disabled:opacity-50"
          style={{ borderColor: LAB_COLORS.line, color: LAB_COLORS.navy, fontFamily: 'var(--font-mono)' }} />
        {unit && <span className="text-sm" style={{ color: LAB_COLORS.muted }}>{unit}</span>}
      </div>
    </div>
  );
};

/** Parses a student-typed number; null when blank / invalid. */
export function parseReading(v: string): number | null {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
