/**
 * Workbench — "real lab" interaction layer shared by the physics simulations.
 *
 * A physics experiment always runs in two stages, exactly like a practical class:
 *
 *   1. SET UP   — the student picks each piece of apparatus off the shelf and
 *                 drops it where it belongs on the table (<AssemblyLayer>), and
 *                 for circuits joins terminals with patch wires (<WiringLayer>).
 *   2. PERFORM  — only then do the instruments respond; the lab handles the
 *                 hands-on manipulation (slide the jockey, turn the screw…).
 *
 * Also exported:
 *   useAssembly(ids)            placed-state bookkeeping for the shelf items
 *   useWiring()                 wire list + union-find net queries
 *   seriesLoop(find, parts)     orders series elements around one closed loop
 *   <AnalogMeter>               moving-coil meter (ammeter / voltmeter / galvanometer)
 *   <PlugKey>                   one-way plug key, click the plug to insert / remove
 *   <LabTable> <LabWall>        wooden bench top and tiled wall backdrop
 *   <SetupChecklist>            side-panel list of what is still to be set up
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Circle, Cable } from 'lucide-react';
import { LAB_COLORS, Panel } from './LabKit';
import { useSvgPoint, type Pt, type Rect } from './Apparatus';

/* ───────────────────────── Geometry ───────────────────────── */

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const centre = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const inside = (p: Pt, r: Rect, pad = 0) =>
  p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

/* ───────────────────────── Assembly (shelf → table) ───────────────────────── */

export interface ShelfItem {
  id: string;
  /** Name shown on the shelf label and in messages. */
  name: string;
  /** Small drawing of the item, centred on (0,0), fitting roughly 70 × 60 units. */
  icon: React.ReactNode;
  /** Where on the table the item must be dropped (SVG units). */
  slot: Rect;
  /** Ids that must already be in place (e.g. the bob hangs from the clamp). */
  requires?: string[];
  /** Coaching line shown when the student drops it in the wrong place. */
  hint?: string;
}

export function useAssembly(ids: readonly string[]) {
  const [placed, setPlaced] = useState<Record<string, boolean>>({});
  const place = useCallback((id: string) => setPlaced(p => ({ ...p, [id]: true })), []);
  const remove = useCallback((id: string) => setPlaced(p => ({ ...p, [id]: false })), []);
  const reset = useCallback(() => setPlaced({}), []);
  const count = ids.filter(id => placed[id]).length;
  return { placed, place, remove, reset, count, total: ids.length, done: count === ids.length };
}

interface AssemblyLayerProps {
  svgRef: React.RefObject<SVGSVGElement | null>;
  items: ShelfItem[];
  placed: Record<string, boolean>;
  onPlace: (id: string) => void;
  onMessage?: (msg: string) => void;
  /** Area of the SVG used as the apparatus shelf. */
  shelf: Rect;
  title?: string;
}

/**
 * Draws the shelf with every item not yet placed. While an item is being dragged
 * its target slot glows; dropping inside (or near) the slot places it, anywhere
 * else it slides back to the shelf with a hint. Keyboard: Tab to an item, Enter
 * places it (screen-reader friendly path).
 */
export const AssemblyLayer: React.FC<AssemblyLayerProps> = ({
  svgRef, items, placed, onPlace, onMessage, shelf, title = 'Apparatus shelf — drag each item to the table',
}) => {
  const toSvg = useSvgPoint(svgRef);
  const [drag, setDrag] = useState<{ id: string; p: Pt; off: Pt; moved: boolean } | null>(null);
  const remaining = items.filter(i => !placed[i.id]);
  const slotW = shelf.w / Math.max(remaining.length, 1);
  const restOf = (idx: number): Pt => ({ x: shelf.x + slotW * (idx + 0.5), y: shelf.y + shelf.h / 2 + 4 });

  const missing = (it: ShelfItem) => (it.requires ?? []).filter(r => !placed[r]);
  const tryPlace = (it: ShelfItem, p: Pt | null) => {
    const miss = missing(it);
    if (miss.length) {
      const names = miss.map(m => items.find(i => i.id === m)?.name ?? m).join(', ');
      onMessage?.(`Set up the ${names} first — the ${it.name} goes on it.`);
      return;
    }
    if (p && !inside(p, it.slot, 28) && dist(p, centre(it.slot)) > 60) {
      onMessage?.(it.hint ?? `That is not where the ${it.name} goes. Drop it on the glowing outline.`);
      return;
    }
    onPlace(it.id);
    onMessage?.(`${it.name} placed.`);
  };

  if (remaining.length === 0) return null;
  const active = drag ? items.find(i => i.id === drag.id) : null;

  return (
    <g aria-label="Apparatus shelf">
      {/* Shelf board */}
      <rect x={shelf.x} y={shelf.y} width={shelf.w} height={shelf.h} rx={10} fill="#FFFFFF" fillOpacity={0.92} stroke={LAB_COLORS.line} />
      <rect x={shelf.x} y={shelf.y + shelf.h - 8} width={shelf.w} height={8} rx={3} fill="url(#lk-wood)" />
      <text x={shelf.x + 10} y={shelf.y + 15} fontSize={10.5} fontWeight={700} fill={LAB_COLORS.muted}>{title}</text>

      {/* Target outline for the item in hand (or for every item, faintly) */}
      {items.filter(i => !placed[i.id]).map(it => {
        const hot = active?.id === it.id;
        const ok = missing(it).length === 0;
        return (
          <g key={`slot-${it.id}`} pointerEvents="none" opacity={hot ? 1 : 0.38}>
            <rect x={it.slot.x} y={it.slot.y} width={it.slot.w} height={it.slot.h} rx={8}
              fill={hot ? `${LAB_COLORS.emerald}14` : 'none'} stroke={ok ? LAB_COLORS.emerald : LAB_COLORS.faint}
              strokeWidth={hot ? 2 : 1.2} strokeDasharray="6 4">
              {hot && <animate attributeName="stroke-opacity" values="1;0.35;1" dur="1.1s" repeatCount="indefinite" />}
            </rect>
            {(hot || it.slot.w > 60) && (
              <text x={it.slot.x + it.slot.w / 2} y={it.slot.y + it.slot.h / 2 + 4} textAnchor="middle" fontSize={10} fontWeight={600}
                fill={ok ? LAB_COLORS.emerald : LAB_COLORS.faint}>{it.name}</text>
            )}
          </g>
        );
      })}

      {/* Items on the shelf */}
      {remaining.map((it, idx) => {
        const rest = restOf(idx);
        const isDrag = drag?.id === it.id;
        const pos = isDrag ? drag.p : rest;
        return (
          <g key={it.id}
            transform={`translate(${pos.x} ${pos.y})`}
            role="button" tabIndex={0}
            aria-label={`${it.name}: drag to the table, or press Enter to place it`}
            className="lab-draggable"
            style={{ cursor: isDrag ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none' }}
            onPointerDown={e => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const p = toSvg(e.clientX, e.clientY);
              setDrag({ id: it.id, p: rest, off: { x: p.x - rest.x, y: p.y - rest.y }, moved: false });
            }}
            onPointerMove={e => {
              if (!isDrag) return;
              const p = toSvg(e.clientX, e.clientY);
              const next = { x: p.x - drag.off.x, y: p.y - drag.off.y };
              setDrag({ ...drag, p: next, moved: drag.moved || dist(next, rest) > 6 });
            }}
            onPointerUp={e => {
              if (!isDrag) return;
              e.currentTarget.releasePointerCapture(e.pointerId);
              if (drag.moved) tryPlace(it, drag.p);
              else onMessage?.(`Drag the ${it.name} onto the table — its place is outlined.`);
              setDrag(null);
            }}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tryPlace(it, null); } }}
          >
            <rect x={-slotW / 2 + 6} y={-shelf.h / 2 + 18} width={slotW - 12} height={shelf.h - 30} rx={8}
              fill={isDrag ? 'transparent' : '#F8FAFC'} stroke={isDrag ? 'none' : LAB_COLORS.line} />
            <g transform={`translate(0 -10) scale(${isDrag ? 1 : 0.8})`} filter={isDrag ? 'url(#lk-shadow)' : undefined}>{it.icon}</g>
            {!isDrag && (
              <text y={shelf.h / 2 - 15} textAnchor="middle" fontSize={9.5} fontWeight={600} fill={LAB_COLORS.navy}>{it.name}</text>
            )}
          </g>
        );
      })}
    </g>
  );
};

/* ───────────────────────── Wiring (terminal → terminal) ───────────────────────── */

export interface Terminal {
  id: string;
  x: number;
  y: number;
  label?: string;
  /** '+' terminals are red, '-' black, others brass. */
  polarity?: '+' | '-';
  /** Hide the terminal until its apparatus is on the table. */
  hidden?: boolean;
}

export type WireT = [string, string];

export function useWiring() {
  const [wires, setWires] = useState<WireT[]>([]);
  const add = useCallback((a: string, b: string) => setWires(w => {
    if (a === b || w.some(([p, q]) => (p === a && q === b) || (p === b && q === a))) return w;
    return [...w, [a, b]];
  }), []);
  const removeAt = useCallback((i: number) => setWires(w => w.filter((_, k) => k !== i)), []);
  const clear = useCallback(() => setWires([]), []);
  const find = useMemo(() => makeNets(wires), [wires]);
  const same = useCallback((a: string, b: string) => find(a) === find(b), [find]);
  return useMemo(() => ({ wires, add, removeAt, clear, find, same, setWires }), [wires, add, removeAt, clear, find, same]);
}

/** Union-find over wired terminals: find(t) returns a representative of t's net. */
export function makeNets(wires: WireT[]): (t: string) => string {
  const parent = new Map<string, string>();
  const root = (t: string): string => {
    let r = t;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r) as string;
    return r;
  };
  for (const [a, b] of wires) {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = root(a), rb = root(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  return root;
}

export interface TwoTerminal { id: string; a: string; b: string }

/**
 * If `parts` form exactly one closed series loop (each net joins exactly two part
 * terminals), returns the parts in loop order, each with `forward` = true when the
 * loop walks from its `a` to its `b` terminal. Start is parts[0] (put the cell first,
 * with a = '−' and b = '+'), so `forward` then means conventional current flows a → b
 * through that part (the walk leaves the cell from its + terminal).
 * Returns null when the loop is open, branched or shorted.
 */
export function seriesLoop(find: (t: string) => string, parts: TwoTerminal[]): { id: string; forward: boolean }[] | null {
  if (parts.length < 2) return null;
  const byNet = new Map<string, { part: number; end: 'a' | 'b' }[]>();
  parts.forEach((p, i) => {
    for (const end of ['a', 'b'] as const) {
      const n = find(p[end]);
      byNet.set(n, [...(byNet.get(n) ?? []), { part: i, end }]);
    }
  });
  for (const list of byNet.values()) if (list.length !== 2) return null;
  for (const p of parts) if (find(p.a) === find(p.b)) return null; // shorted part

  const order: { id: string; forward: boolean }[] = [];
  let cur = 0, enteredAt: 'a' | 'b' = 'a';
  for (let k = 0; k < parts.length; k++) {
    const p = parts[cur];
    const exit = enteredAt === 'a' ? 'b' : 'a';
    order.push({ id: p.id, forward: enteredAt === 'a' });
    const next = (byNet.get(find(p[exit])) ?? []).find(e => !(e.part === cur && e.end === exit));
    if (!next) return null;
    cur = next.part;
    enteredAt = next.end;
    if (cur === 0 && k < parts.length - 1) return null; // closed early: not all parts in loop
  }
  return cur === 0 && enteredAt === 'a' ? order : null;
}

const WIRE_COLORS = ['#B91C1C', '#1F2937', '#1D4ED8', '#A16207', '#047857', '#7C3AED'];

function wirePath(a: Pt, b: Pt): string {
  const sag = 24 + dist(a, b) * 0.18;
  return `M${a.x} ${a.y} C${a.x} ${a.y + sag} ${b.x} ${b.y + sag} ${b.x} ${b.y}`;
}

interface WiringLayerProps {
  svgRef: React.RefObject<SVGSVGElement | null>;
  terminals: Terminal[];
  wires: WireT[];
  onAdd: (a: string, b: string) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
  onMessage?: (msg: string) => void;
}

/**
 * Patch-cord wiring. Press on a terminal and drag to another to connect them; or
 * click/Enter one terminal then another. Click a wire to unplug it.
 */
export const WiringLayer: React.FC<WiringLayerProps> = ({ svgRef, terminals, wires, onAdd, onRemove, disabled, onMessage }) => {
  const toSvg = useSvgPoint(svgRef);
  const [from, setFrom] = useState<string | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const downAt = useRef<Pt | null>(null);
  const visible = terminals.filter(t => !t.hidden);
  const byId = useMemo(() => new Map(terminals.map(t => [t.id, t])), [terminals]);

  const nearest = (p: Pt): Terminal | null => {
    let best: Terminal | null = null, bd = 18;
    for (const t of visible) { const d = dist(p, t); if (d < bd) { bd = d; best = t; } }
    return best;
  };
  const connect = (a: string, b: string) => {
    if (a === b) return;
    onAdd(a, b);
    const ta = byId.get(a), tb = byId.get(b);
    onMessage?.(`Wire connected: ${ta?.label ?? a} → ${tb?.label ?? b}. Click a wire to remove it.`);
  };

  const onTermDown = (t: Terminal, e: React.PointerEvent) => {
    if (disabled) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId); // events then bubble to the wiring <g>
    downAt.current = toSvg(e.clientX, e.clientY);
    if (from && from !== t.id) { connect(from, t.id); setFrom(null); setCursor(null); downAt.current = null; return; }
    setFrom(t.id);
    setCursor({ x: t.x, y: t.y });
  };
  const onMove = (e: React.PointerEvent) => { if (from) setCursor(toSvg(e.clientX, e.clientY)); };
  const onUp = (e: React.PointerEvent) => {
    if (!from || !downAt.current) return;
    const p = toSvg(e.clientX, e.clientY);
    downAt.current = null;
    if (dist(p, byId.get(from) ?? p) < 8) return; // a click: keep "from" selected for click-click wiring
    const t = nearest(p);
    if (t && t.id !== from) connect(from, t.id);
    setFrom(null);
    setCursor(null);
  };

  const fromT = from ? byId.get(from) : null;
  return (
    <g onPointerMove={onMove} onPointerUp={onUp} aria-label="Circuit wiring">
      {wires.map(([a, b], i) => {
        const ta = byId.get(a), tb = byId.get(b);
        if (!ta || !tb || ta.hidden || tb.hidden) return null;
        const d = wirePath(ta, tb);
        const col = ta.polarity === '+' || tb.polarity === '+' ? WIRE_COLORS[0] : ta.polarity === '-' || tb.polarity === '-' ? WIRE_COLORS[1] : WIRE_COLORS[2 + (i % 4)];
        return (
          <g key={`${a}-${b}`} className="lab-draggable" style={{ cursor: disabled ? 'default' : 'pointer' }}
            role="button" tabIndex={disabled ? -1 : 0} aria-label={`Wire ${ta.label ?? a} to ${tb.label ?? b}. Press Delete to remove.`}
            onClick={() => { if (!disabled) onRemove(i); }}
            onKeyDown={e => { if (!disabled && (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Enter')) { e.preventDefault(); onRemove(i); } }}>
            <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
            <path d={d} fill="none" stroke="#0F172A" strokeOpacity={0.25} strokeWidth={4.6} transform="translate(1.5 2)" />
            <path d={d} fill="none" stroke={col} strokeWidth={3.2} strokeLinecap="round" />
          </g>
        );
      })}

      {fromT && cursor && (
        <path d={wirePath(fromT, cursor)} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2.6} strokeDasharray="6 4" pointerEvents="none" />
      )}

      {visible.map(t => {
        const sel = from === t.id;
        const fill = t.polarity === '+' ? '#DC2626' : t.polarity === '-' ? '#111827' : '#CA8A04';
        return (
          <g key={t.id} role="button" tabIndex={disabled ? -1 : 0} aria-label={`Terminal ${t.label ?? t.id}`}
            aria-pressed={sel} className="lab-draggable" style={{ cursor: disabled ? 'default' : 'crosshair', touchAction: 'none', outline: 'none' }}
            onPointerDown={e => onTermDown(t, e)}
            onKeyDown={e => {
              if (disabled || (e.key !== 'Enter' && e.key !== ' ')) return;
              e.preventDefault();
              if (from && from !== t.id) { connect(from, t.id); setFrom(null); setCursor(null); }
              else { setFrom(sel ? null : t.id); setCursor(sel ? null : { x: t.x, y: t.y }); }
            }}>
            <circle cx={t.x} cy={t.y} r={14} fill="transparent" />
            {sel && <circle cx={t.x} cy={t.y} r={10} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2.5}>
              <animate attributeName="r" values="8;12;8" dur="1s" repeatCount="indefinite" />
            </circle>}
            <circle cx={t.x} cy={t.y} r={5.6} fill={fill} stroke="#FDE68A" strokeWidth={1.6} />
            <circle cx={t.x - 1.4} cy={t.y - 1.6} r={1.5} fill="#FFFFFF" opacity={0.6} />
            {t.label && <text x={t.x} y={t.y - 9} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={LAB_COLORS.navy}>{t.label}</text>}
          </g>
        );
      })}
    </g>
  );
};

/* ───────────────────────── Instruments ───────────────────────── */

export const METER = { w: 132, h: 112 } as const;
/** Positions of an AnalogMeter's (−) and (+) binding posts, for <WiringLayer>. */
export const meterPosts = (x: number, y: number) => ({
  minus: { x: x - 38, y: y + METER.h / 2 - 12 },
  plus: { x: x + 38, y: y + METER.h / 2 - 12 },
});

interface AnalogMeterProps {
  x: number;
  y: number;
  /** Instrument symbol on the dial: A, mA, V, G … */
  symbol: string;
  value: number;
  /** Full-scale value (centre-zero meters: ± range). */
  range: number;
  /** Number of small divisions over full scale. */
  divisions: number;
  /** Numbers printed every `labelEvery` divisions. */
  labelEvery: number;
  centreZero?: boolean;
  label?: string;
}

/**
 * Moving-coil meter. The needle swings with a damped CSS transition, pins at the
 * stops when over-ranged or reversed, and is read by the student off the scale —
 * just like the real instrument. Centre (x, y) of the case.
 */
export const AnalogMeter: React.FC<AnalogMeterProps> = ({ x, y, symbol, value, range, divisions, labelEvery, centreZero, label }) => {
  const SWEEP = 50; // ± degrees
  const piv = { x, y: y + 30 };
  const R = 52;
  const lo = centreZero ? -range : 0;
  const frac = (v: number) => (v - lo) / (range - lo);
  const clampF = Math.max(-0.03, Math.min(1.03, frac(value)));
  const ang = -SWEEP + clampF * 2 * SWEEP;
  const tick = (i: number) => {
    const f = i / divisions;
    const a = ((-SWEEP + f * 2 * SWEEP) * Math.PI) / 180;
    const major = i % labelEvery === 0;
    const r1 = R - (major ? 9 : i % (labelEvery / 2) === 0 ? 6 : 4);
    return { a, major, x1: piv.x + R * Math.sin(a), y1: piv.y - R * Math.cos(a), x2: piv.x + r1 * Math.sin(a), y2: piv.y - r1 * Math.cos(a) };
  };
  const fmt = (v: number) => (Math.abs(v) < 1e-9 ? '0' : Number.isInteger(v) ? String(v) : v.toFixed(1));
  return (
    <g aria-label={`${label ?? symbol} meter`}>
      <rect x={x - METER.w / 2} y={y - METER.h / 2} width={METER.w} height={METER.h} rx={10} fill="#1F2937" filter="url(#lk-shadow)" />
      <rect x={x - METER.w / 2 + 7} y={y - METER.h / 2 + 7} width={METER.w - 14} height={METER.h - 36} rx={6} fill="#FFFBEB" stroke="#D6D3D1" />
      {/* Anti-parallax mirror strip */}
      <path d={`M${piv.x - (R - 13) * Math.sin(SWEEP * Math.PI / 180)} ${piv.y - (R - 13) * Math.cos(SWEEP * Math.PI / 180)} A${R - 13} ${R - 13} 0 0 1 ${piv.x + (R - 13) * Math.sin(SWEEP * Math.PI / 180)} ${piv.y - (R - 13) * Math.cos(SWEEP * Math.PI / 180)}`}
        fill="none" stroke="#CBD5E1" strokeWidth={3} />
      {Array.from({ length: divisions + 1 }, (_, i) => {
        const t = tick(i);
        return (
          <g key={i}>
            <line x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="#1C1917" strokeWidth={t.major ? 1 : 0.55} />
            {t.major && (
              <text x={piv.x + (R + 7) * Math.sin(t.a)} y={piv.y - (R + 7) * Math.cos(t.a) + 2.5} textAnchor="middle" fontSize={7} fill="#1C1917">
                {fmt(lo + (i / divisions) * (range - lo))}
              </text>
            )}
          </g>
        );
      })}
      <text x={x} y={y + 6} textAnchor="middle" fontSize={11} fontWeight={800} fill="#1C1917">{symbol}</text>
      <g style={{ transform: `rotate(${ang}deg)`, transformOrigin: `${piv.x}px ${piv.y}px`, transition: 'transform 0.7s cubic-bezier(0.34, 1.45, 0.64, 1)' }}>
        <line x1={piv.x} y1={piv.y} x2={piv.x} y2={piv.y - R + 2} stroke="#B91C1C" strokeWidth={1.3} />
      </g>
      <circle cx={piv.x} cy={piv.y} r={3.2} fill="#111827" />
      {label && <text x={x} y={y + METER.h / 2 - 3} textAnchor="middle" fontSize={8} fill="#E5E7EB">{label}</text>}
      <text x={x - 38} y={y + METER.h / 2 - 22} textAnchor="middle" fontSize={8} fontWeight={700} fill="#E5E7EB">−</text>
      <text x={x + 38} y={y + METER.h / 2 - 22} textAnchor="middle" fontSize={8} fontWeight={700} fill="#FCA5A5">+</text>
    </g>
  );
};

/** One-way plug key. Centre (x, y); posts at x ± 22. Click the plug to insert / pull it out. */
export const plugKeyPosts = (x: number, y: number) => ({ a: { x: x - 24, y: y + 4 }, b: { x: x + 24, y: y + 4 } });

export const PlugKey: React.FC<{ x: number; y: number; closed: boolean; onToggle: () => void; disabled?: boolean }> = ({ x, y, closed, onToggle, disabled }) => (
  <g aria-label="Plug key">
    <rect x={x - 36} y={y - 6} width={72} height={22} rx={3} fill="#3F2A1D" filter="url(#lk-shadow)" />
    <rect x={x - 30} y={y - 10} width={26} height={10} rx={2} fill="#D4A017" stroke="#92400E" strokeWidth={0.8} />
    <rect x={x + 4} y={y - 10} width={26} height={10} rx={2} fill="#D4A017" stroke="#92400E" strokeWidth={0.8} />
    <g role="button" tabIndex={disabled ? -1 : 0} aria-pressed={closed} aria-label={closed ? 'Remove plug (open circuit)' : 'Insert plug (close circuit)'}
      className="lab-draggable" style={{ cursor: disabled ? 'not-allowed' : 'pointer', outline: 'none' }}
      onClick={() => { if (!disabled) onToggle(); }}
      onKeyDown={e => { if (!disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onToggle(); } }}>
      <g style={{ transform: `translateY(${closed ? 0 : -18}px)`, transition: 'transform 0.25s ease-out' }}>
        <rect x={x - 4} y={y - 22} width={8} height={18} fill="#B45309" />
        <rect x={x - 9} y={y - 34} width={18} height={13} rx={4} fill="#111827" />
      </g>
      <rect x={x - 14} y={y - 40} width={28} height={40} fill="transparent" />
    </g>
    <text x={x} y={y + 28} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={closed ? LAB_COLORS.emerald : LAB_COLORS.muted}>
      K · {closed ? 'closed' : 'open'}
    </text>
  </g>
);

/* ───────────────────────── Lab room backdrop ───────────────────────── */

export const LabWall: React.FC<{ width: number; height: number }> = ({ width, height }) => (
  <g aria-hidden>
    <defs>
      <pattern id="wb-tiles" width="48" height="32" patternUnits="userSpaceOnUse">
        <rect width="48" height="32" fill="#F3F6F8" />
        <path d="M48 0H0V32" fill="none" stroke="#DCE3E8" strokeWidth={1} />
      </pattern>
      <linearGradient id="wb-top" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#B7835A" />
        <stop offset="0.5" stopColor="#A06E47" />
        <stop offset="1" stopColor="#87593A" />
      </linearGradient>
    </defs>
    <rect width={width} height={height} fill="url(#wb-tiles)" />
  </g>
);

/** Wooden practical-lab table. y = table-top surface. */
export const LabTable: React.FC<{ y: number; width: number; height?: number }> = ({ y, width, height = 30 }) => (
  <g aria-hidden>
    <rect x={0} y={y} width={width} height={height} fill="url(#wb-top)" />
    <rect x={0} y={y} width={width} height={3} fill="#D6A77A" />
    {Array.from({ length: Math.ceil(width / 140) }, (_, i) => (
      <path key={i} d={`M${i * 140 + 10} ${y + 10} q40 -4 90 2`} fill="none" stroke="#6B4429" strokeOpacity={0.25} />
    ))}
  </g>
);

/* ───────────────────────── Side panel ───────────────────────── */

export const SetupChecklist: React.FC<{
  items: { id: string; name: string }[];
  placed: Record<string, boolean>;
  extra?: { label: string; done: boolean }[];
}> = ({ items, placed, extra = [] }) => {
  const total = items.length + extra.length;
  const done = items.filter(i => placed[i.id]).length + extra.filter(e => e.done).length;
  return (
    <Panel title={`Set up the apparatus · ${done}/${total}`} icon={<Cable size={14} />}>
      <ul className="flex flex-col gap-1.5 text-sm">
        {items.map(i => (
          <li key={i.id} className="flex items-center gap-2" style={{ color: placed[i.id] ? LAB_COLORS.emerald : LAB_COLORS.navy }}>
            {placed[i.id] ? <CheckCircle2 size={15} /> : <Circle size={15} style={{ color: LAB_COLORS.faint }} />}{i.name}
          </li>
        ))}
        {extra.map(e => (
          <li key={e.label} className="flex items-center gap-2" style={{ color: e.done ? LAB_COLORS.emerald : LAB_COLORS.navy }}>
            {e.done ? <CheckCircle2 size={15} /> : <Circle size={15} style={{ color: LAB_COLORS.faint }} />}{e.label}
          </li>
        ))}
      </ul>
    </Panel>
  );
};

/* ───────────────────────── Realistic measurement noise ───────────────────────── */

/** Deterministic pseudo-random generator so a session's "imperfections" stay stable. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Round to the instrument's least count (e.g. roundTo(2.347, 0.01) = 2.35). */
export const roundTo = (v: number, lc: number) => Math.round(v / lc) * lc;
