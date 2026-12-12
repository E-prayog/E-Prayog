import React, { useMemo, useRef, useState } from 'react';
import { Gauge, Cable, Ruler } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, useSvgPoint, AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, type ShelfItem,
  WiringLayer, useWiring, seriesLoop, AnalogMeter, meterPosts, PlugKey, plugKeyPosts, seeded, type Terminal,
} from '../labkit';
import {
  GALVO_DIVS, NULL_DIV, useJockeyTap, solveLinear, CellShape, cellPosts, JockeyShape, ScaleMagnifier,
  ReadingField, parseReading, mean,
} from './physics/circuitBench';

/* ── Physics model ────────────────────────────────────────────────────────────
 * Full Wheatstone-network solve (nodes C, D, J with A = 0 V):
 *   left gap  A–D   right gap  D–C   wire A–J = ρw(l+α)   wire J–C = ρw(100−l+β)
 *   galvanometer D–J (G = 50 Ω, only while the jockey touches), cell E across A–C.
 * α, β are the end resistances (as equivalent cm of wire) of the copper strips —
 * the reason R and X are interchanged and the two results averaged.
 * Galvanometer figure of merit 25 µA/div → ≈0.85 div per mm near balance, so the null
 * point is found to the least count of the metre scale (1 mm).
 */
const CELL_E = 1.5, CELL_R = 0.6;          // Leclanché cell
const RHO_WIRE = 0.025;                    // Ω/cm of the bridge wire (constantan)
const G_RES = 50, FOM = 25e-6;             // galvanometer: ≈0.85 div per mm near balance
const PLUGS = [1, 2, 2, 5, 10, 20, 20, 50]; // resistance box (Ω)
const L_TOL = 0.15;                        // cm: reading must match the jockey to the least count
const MIN_EACH = 2, TARGET_EACH = 3;

interface WireSpec { id: string; name: string; rho: number; dMm: number; lenCm: number }
const WIRES: WireSpec[] = [
  { id: 'nichrome', name: 'Nichrome', rho: 1.10e-6, dMm: 0.50, lenCm: 100 },
  { id: 'constantan', name: 'Constantan', rho: 4.9e-7, dMm: 0.40, lenCm: 100 },
  { id: 'manganin', name: 'Manganin', rho: 4.4e-7, dMm: 0.36, lenCm: 80 },
];
const wireR = (w: WireSpec, k: number) => k * (w.rho * (w.lenCm / 100)) / (Math.PI * ((w.dMm / 1000) / 2) ** 2);

type Side = 'normal' | 'swapped';
interface Reading { side: Side; R: number; l: number; X: number }

const STEPS = ['Set up apparatus', 'Wire the circuit', 'Take out plugs for R', 'Find null point', 'Record l', 'Interchange R & X', 'Resistivity'];

/* ── Geometry ─────────────────────────────────────────────────────────────── */
const W = 900, H = 620;
const X0 = 100, X1 = 800, PX = (X1 - X0) / 100, WY = 330;
const STRIP_Y = 250, GAP1 = [250, 330] as const, GAP2 = [570, 650] as const;
const TABLE_Y = 492;
const SHELF = { x: 16, y: 506, w: 868, h: 106 };
const GALVO = { x: 455, y: 116 };
const CELL = { x: 190, y: 478 };
const KEY = { x: 360, y: 452 };
const BOX = { left: { x: 130, y: 150 }, right: { x: 520, y: 150 } }; // top-left of R box / X coil frames
const cmX = (cm: number) => X0 + cm * PX;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/* ── Drawings ─────────────────────────────────────────────────────────────── */

const ResistanceBox: React.FC<{ x: number; y: number; out: boolean[]; onToggle?: (i: number) => void }> = ({ x, y, out, onToggle }) => (
  <g filter="url(#lk-shadow)">
    <rect x={x} y={y} width={250} height={64} rx={5} fill="#3F2A1D" />
    <rect x={x + 6} y={y + 6} width={238} height={30} rx={3} fill="#1C1917" />
    {PLUGS.map((v, i) => {
      const px = x + 20 + i * 29.5;
      const isOut = out[i];
      return (
        <g key={i} role="button" tabIndex={onToggle ? 0 : -1} aria-pressed={isOut}
          aria-label={`${v} ohm plug ${isOut ? 'out — click to insert' : 'in — click to take out'}`}
          className="lab-draggable" style={{ cursor: onToggle ? 'pointer' : 'default', outline: 'none' }}
          onClick={() => onToggle?.(i)} onKeyDown={e => { if (onToggle && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onToggle(i); } }}>
          <rect x={px - 13} y={y + 10} width={26} height={22} fill="transparent" />
          <circle cx={px} cy={y + 21} r={5} fill="#0C0A09" stroke="#CA8A04" />
          {!isOut && <g><rect x={px - 4} y={y + 9} width={8} height={10} fill="#B45309" /><rect x={px - 6} y={y + 3} width={12} height={8} rx={3} fill="#111827" /></g>}
          <text x={px} y={y + 50} textAnchor="middle" fontSize={9} fontWeight={700} fill={isOut ? '#FDE68A' : '#D6D3D1'}>{v}</text>
        </g>
      );
    })}
    <text x={x + 125} y={y + 61} textAnchor="middle" fontSize={7} fill="#A8A29E">RESISTANCE BOX · Ω</text>
  </g>
);

const WireCoil: React.FC<{ x: number; y: number; name: string }> = ({ x, y, name }) => (
  <g filter="url(#lk-shadow)">
    <rect x={x} y={y + 10} width={250} height={44} rx={5} fill="#E7D3B8" stroke="#A16207" strokeOpacity={0.5} />
    <path d={Array.from({ length: 26 }, (_, i) => `${i === 0 ? 'M' : 'L'}${x + 14 + i * 8.6} ${y + (i % 2 ? 22 : 42)}`).join(' ')} fill="none" stroke="#78716C" strokeWidth={1.4} />
    <text x={x + 125} y={y + 66} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={LAB_COLORS.navy}>X · {name} wire</text>
  </g>
);

const BridgeBoard: React.FC = () => (
  <g>
    <rect x={70} y={228} width={760} height={140} rx={6} fill="url(#lk-wood)" stroke="#A16207" strokeOpacity={0.4} filter="url(#lk-shadow)" />
    {/* copper strips */}
    <path d={`M${X0 - 8} ${WY + 4} V${STRIP_Y} H${GAP1[0]} v12 H${X0 + 6} V${WY + 4} Z`} fill="#C2410C" opacity={0.85} />
    <rect x={GAP1[1]} y={STRIP_Y} width={GAP2[0] - GAP1[1]} height={12} fill="#C2410C" opacity={0.85} />
    <path d={`M${X1 + 8} ${WY + 4} V${STRIP_Y} H${GAP2[1]} v12 H${X1 - 6} V${WY + 4} Z`} fill="#C2410C" opacity={0.85} />
    {/* metre scale with mm divisions */}
    <rect x={X0} y={WY + 6} width={X1 - X0} height={22} fill="#FEF9C3" stroke="#CA8A04" strokeOpacity={0.4} />
    {Array.from({ length: 1001 }, (_, mm) => (mm % 5 === 0 || PX > 9) ? (
      <line key={mm} x1={cmX(mm / 10)} x2={cmX(mm / 10)} y1={WY + 6} y2={WY + 6 + (mm % 100 === 0 ? 14 : mm % 10 === 0 ? 9 : 5)} stroke="#713F12" strokeWidth={mm % 10 === 0 ? 0.7 : 0.35} />
    ) : null)}
    {Array.from({ length: 11 }, (_, i) => <text key={i} x={cmX(i * 10)} y={WY + 26} textAnchor="middle" fontSize={7.5} fill="#713F12">{i * 10}</text>)}
    {/* bridge wire */}
    <line x1={X0} x2={X1} y1={WY} y2={WY} stroke="#64748B" strokeWidth={1.8} />
    <text x={X0 - 4} y={WY + 48} fontSize={10} fontWeight={700} fill={LAB_COLORS.navy}>A</text>
    <text x={X1 - 4} y={WY + 48} fontSize={10} fontWeight={700} fill={LAB_COLORS.navy}>C</text>
    <text x={450} y={STRIP_Y - 6} textAnchor="middle" fontSize={9} fontWeight={700} fill={LAB_COLORS.navy}>D</text>
    <text x={(GAP1[0] + GAP1[1]) / 2} y={STRIP_Y + 30} textAnchor="middle" fontSize={8} fill={LAB_COLORS.muted}>left gap</text>
    <text x={(GAP2[0] + GAP2[1]) / 2} y={STRIP_Y + 30} textAnchor="middle" fontSize={8} fill={LAB_COLORS.muted}>right gap</text>
  </g>
);

/* ── Shelf ────────────────────────────────────────────────────────────────── */
const ITEMS: ShelfItem[] = [
  { id: 'bridge', name: 'Metre bridge', slot: { x: 70, y: 228, w: 760, h: 140 },
    icon: <g><rect x={-30} y={-6} width={60} height={20} fill="#E9D8C4" stroke="#A16207" /><line x1={-26} x2={26} y1={6} y2={6} stroke="#64748B" /><rect x={-28} y={-6} width={56} height={4} fill="#C2410C" /></g>,
    hint: 'The metre bridge board lies flat in the middle of the table.' },
  { id: 'rbox', name: 'Resistance box', requires: ['bridge'], slot: { x: BOX.left.x, y: BOX.left.y, w: 250, h: 64 },
    icon: <g><rect x={-28} y={-12} width={56} height={24} rx={3} fill="#3F2A1D" />{[0, 1, 2, 3].map(i => <rect key={i} x={-20 + i * 12} y={-16} width={6} height={8} fill="#111827" />)}</g>,
    hint: 'Connect the resistance box R across the LEFT gap of the bridge.' },
  { id: 'xwire', name: 'Unknown wire X', requires: ['bridge'], slot: { x: BOX.right.x, y: BOX.right.y, w: 250, h: 64 },
    icon: <g><rect x={-28} y={-10} width={56} height={22} rx={3} fill="#E7D3B8" stroke="#A16207" /><path d="M-22 6 L-16 -4 L-10 6 L-4 -4 L2 6 L8 -4 L14 6 L20 -4" fill="none" stroke="#78716C" /></g>,
    hint: 'The unknown wire X goes across the RIGHT gap of the bridge.' },
  { id: 'galvo', name: 'Galvanometer', slot: { x: GALVO.x - 66, y: GALVO.y - 56, w: 132, h: 112 },
    icon: <g><rect x={-22} y={-18} width={44} height={36} rx={5} fill="#1F2937" /><rect x={-17} y={-13} width={34} height={18} rx={3} fill="#FFFBEB" /><line x1={0} y1={4} x2={0} y2={-10} stroke="#B91C1C" /></g>,
    hint: 'Keep the galvanometer behind the bridge, between R and X, so you can see the needle while tapping.' },
  { id: 'cell', name: 'Leclanché cell', slot: { x: CELL.x - 34, y: CELL.y - 70, w: 68, h: 70 },
    icon: <g><rect x={-14} y={-18} width={28} height={34} rx={4} fill="url(#lk-glass)" stroke="#94A3B8" /><rect x={-5} y={-16} width={10} height={28} fill="#57534E" /></g>,
    hint: 'Place the cell on the table in front of the bridge, at the left.' },
  { id: 'key', name: 'Plug key', slot: { x: KEY.x - 40, y: KEY.y - 40, w: 80, h: 70 },
    icon: <g><rect x={-24} y={-4} width={48} height={14} rx={2} fill="#3F2A1D" /><rect x={-5} y={-16} width={10} height={14} fill="#111827" /></g>,
    hint: 'The plug key sits next to the cell so you can open the circuit when not taking a reading.' },
  { id: 'jockey', name: 'Jockey', requires: ['bridge'], slot: { x: cmX(50) - 20, y: WY - 50, w: 40, h: 56 },
    icon: <g><path d="M0 18 l-4 -8 h8 Z" fill="#CA8A04" /><rect x={-5} y={-16} width={10} height={26} rx={3} fill="#1F2937" /></g>,
    hint: 'Rest the jockey on the bridge wire.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Component ────────────────────────────────────────────────────────────── */

export const MetreBridgeLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const kit = useAssembly(ITEM_IDS);
  const wiring = useWiring();
  const { contact, tap, press } = useJockeyTap();
  const [seed] = useState(() => Math.floor(Math.random() * 1e9));
  const noise = useMemo(() => {
    const r = seeded(seed);
    return { alpha: 0.15 + r() * 0.35, beta: 0.1 + r() * 0.35, k: 1 + (r() - 0.5) * 0.03 };
  }, [seed]);
  const [wireId, setWireId] = useState(WIRES[1].id);
  const wire = WIRES.find(w => w.id === wireId) ?? WIRES[0];
  const X_TRUE = wireR(wire, noise.k);

  const [plugsOut, setPlugsOut] = useState<boolean[]>(PLUGS.map(() => false));
  const [keyClosed, setKeyClosed] = useState(false);
  const [side, setSide] = useState<Side>('normal');
  const [jx, setJx] = useState(30); // jockey position, cm
  const [lInput, setLInput] = useState('');
  const [readings, setReadings] = useState<Reading[]>([]);
  const [msg, setMsg] = useState('');
  const dragRef = useRef<{ off: number; moved: boolean } | null>(null);

  const R = PLUGS.reduce((s, v, i) => s + (plugsOut[i] ? v : 0), 0);
  const placed = kit.done;

  /* Terminals (move with the jockey) */
  const gp = meterPosts(GALVO.x, GALVO.y), cp = cellPosts(CELL.x, CELL.y), kp = plugKeyPosts(KEY.x, KEY.y);
  const terminals: Terminal[] = [
    { id: 'A', x: X0 - 1, y: 292, label: 'A', hidden: !kit.placed.bridge },
    { id: 'C', x: X1 + 1, y: 292, label: 'C', hidden: !kit.placed.bridge },
    { id: 'D', x: 450, y: STRIP_Y + 6, hidden: !kit.placed.bridge },
    { id: 'G-', ...gp.minus, label: 'G', hidden: !kit.placed.galvo },
    { id: 'G+', ...gp.plus, label: 'G', hidden: !kit.placed.galvo },
    { id: 'E+', ...cp.plus, label: '+', polarity: '+', hidden: !kit.placed.cell },
    { id: 'E-', ...cp.minus, label: '−', polarity: '-', hidden: !kit.placed.cell },
    { id: 'K1', ...kp.a, hidden: !kit.placed.key },
    { id: 'K2', ...kp.b, hidden: !kit.placed.key },
    { id: 'J', x: cmX(jx), y: WY - 44 - (contact ? 0 : 6), label: 'J', hidden: !kit.placed.jockey },
  ];

  /* Circuit check */
  const circuit = useMemo((): { ok: boolean; why: string } => {
    const f = wiring.find, same = wiring.same;
    if (wiring.wires.length === 0) return { ok: false, why: 'Join the terminals with wires: cell → key → A and C → cell; galvanometer between D and the jockey.' };
    const loop = seriesLoop(f, [{ id: 'cell', a: 'E+', b: 'E-' }, { id: 'key', a: 'K1', b: 'K2' }, { id: 'bridge', a: 'A', b: 'C' }]);
    if (same('A', 'C')) return { ok: false, why: 'A and C are joined directly — that shorts the whole bridge.' };
    if (same('E+', 'E-')) return { ok: false, why: 'The cell is short-circuited (+ joined to −). Remove that wire.' };
    if (!loop) return { ok: false, why: 'The cell circuit is not one closed loop: cell → plug key → A … C → back to the cell.' };
    const gD = same('G-', 'D') ? 'G+' : same('G+', 'D') ? 'G-' : null;
    if (!gD) return { ok: false, why: 'Connect one galvanometer terminal to the centre strip D.' };
    if (!same(gD, 'J')) return { ok: false, why: 'Connect the other galvanometer terminal to the jockey J.' };
    const loopNets = ['E+', 'E-', 'K1', 'K2', 'A', 'C'].map(f);
    if (loopNets.includes(f('D')) || loopNets.includes(f('J'))) return { ok: false, why: 'The galvanometer branch must not touch the cell circuit except through the bridge.' };
    return { ok: true, why: '' };
  }, [wiring]);
  const ready = placed && circuit.ok;

  /* Network solve: galvanometer current (A) with the jockey pressed at l cm */
  const igAt = (l: number): number => {
    const Rl = Math.max(side === 'normal' ? R : X_TRUE, 1e-4), Rr = Math.max(side === 'normal' ? X_TRUE : R, 1e-4);
    const gR = 1 / Rl, gX = 1 / Rr, g1 = 1 / (RHO_WIRE * (l + noise.alpha)), g2 = 1 / (RHO_WIRE * (100 - l + noise.beta));
    const gG = 1 / G_RES, gS = 1 / CELL_R;
    const [, VD, VJ] = solveLinear([[gX + g2 + gS, -gX, -g2], [-gX, gR + gX + gG, -gG], [-g2, -gG, g1 + g2 + gG]], [CELL_E * gS, 0, 0]);
    return (VD - VJ) * gG;
  };
  const live = ready && keyClosed && contact;
  const defl = live ? igAt(jx) / FOM : 0;
  /** Null point = the 1 mm position with the least deflection (what a student judges by eye). */
  const isNullAt = (l: number): boolean => {
    const d0 = Math.abs(igAt(l)), dl = Math.abs(igAt(l - 0.1)), dr = Math.abs(igAt(l + 0.1));
    return d0 / FOM < NULL_DIV * 2 && d0 <= dl && d0 <= dr;
  };
  const atNull = live && isNullAt(jx);

  /* Jockey handling: drag = slide (lifted); click without moving = tap. */
  const onJDown = (e: React.PointerEvent<SVGGElement>) => {
    if (!kit.placed.jockey) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { off: toSvg(e.clientX, e.clientY).x - cmX(jx), moved: false };
    press(false);
  };
  const onJMove = (e: React.PointerEvent<SVGGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const x = toSvg(e.clientX, e.clientY).x - d.off;
    const cm = clamp(Math.round(((x - X0) / PX) * 10) / 10, 0.5, 99.5);
    if (Math.abs(cm - jx) >= 0.1) { d.moved = true; setJx(cm); }
  };
  const onJUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved) doTap();
  };
  const doTap = () => {
    if (!ready) { setMsg(placed ? circuit.why : 'Finish setting up the apparatus first.'); return; }
    if (!keyClosed) setMsg('Insert the plug in key K first — no current flows with the key open.');
    else if (R === 0) setMsg('All plugs are in, so R = 0 Ω. Take out plugs from the resistance box to introduce a resistance.');
    else setMsg('');
    tap();
  };
  const nudge = (d: number) => setJx(v => clamp(Math.round((v + d) * 10) / 10, 0.5, 99.5));
  const onJKey = (e: React.KeyboardEvent<SVGGElement>) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(e.shiftKey ? -1 : -0.1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); nudge(e.shiftKey ? 1 : 0.1); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doTap(); }
  };

  /* Recording */
  const record = () => {
    const l = parseReading(lInput);
    if (l === null) { setMsg('Type the balancing length l you read on the scale (in cm, to 0.1 cm).'); return; }
    if (!keyClosed || R === 0) { setMsg('Close the key and set a resistance R before recording.'); return; }
    if (!isNullAt(jx)) { setMsg('The galvanometer still deflects at this point. Tap on both sides and move the jockey until tapping gives no deflection.'); return; }
    if (Math.abs(l - jx) > L_TOL) { setMsg(`Read the scale again with the magnifier — the jockey is not at ${l.toFixed(1)} cm.`); return; }
    const lr = Math.round(l * 10) / 10;
    const X = side === 'normal' ? (R * (100 - lr)) / lr : (R * lr) / (100 - lr);
    setReadings(rs => [...rs, { side, R, l: lr, X }]);
    setLInput('');
    const n = readings.filter(r => r.side === side).length + 1;
    setMsg(n >= TARGET_EACH
      ? (side === 'normal' ? 'Good. Now interchange R and X (button below) and repeat — this cancels the end error.' : 'Recorded. See the result below.')
      : 'Recorded. Change R (take out / insert plugs) and find the new null point.');
    press(false);
  };
  const nN = readings.filter(r => r.side === 'normal'), nS = readings.filter(r => r.side === 'swapped');
  const xN = mean(nN.map(r => r.X)), xS = mean(nS.map(r => r.X));
  const showResult = nN.length >= MIN_EACH && nS.length >= MIN_EACH;
  const Xmean = (xN + xS) / 2;
  const rhoExp = (Xmean * Math.PI * ((wire.dMm / 1000) / 2) ** 2) / (wire.lenCm / 100);
  const errPct = (Math.abs(rhoExp - wire.rho) / wire.rho) * 100;

  const stepIdx = !placed ? 0 : !circuit.ok ? 1 : R === 0 ? 2 : showResult ? 6 : nN.length >= MIN_EACH ? 5 : readings.length > 0 ? 4 : 3;
  const hint = !placed
    ? `Drag each piece of apparatus from the shelf onto its outline (${kit.count}/${kit.total}). Order: bridge first, then R, X and the jockey.`
    : !circuit.ok ? `Wiring: press a terminal and drag to another (or click one, then the other). ${circuit.why}`
      : !keyClosed ? 'Circuit is correct. Insert the plug in key K, then take some plugs out of the resistance box.'
        : R === 0 ? 'Take out plugs from the resistance box (click a plug) so R is close to the expected X (a few ohms).'
          : contact ? (atNull ? 'No deflection — this is the null point. Read l in the magnifier and record it.' : `Deflection ${defl > 0 ? 'right' : 'left'} by ${Math.min(Math.abs(defl), GALVO_DIVS).toFixed(1)} div. Move the jockey the way that reduces it.`)
            : 'Slide the jockey along the wire (drag), then click it to tap. Deflections on opposite sides of a point mean the null point lies between. Use ← → for 1 mm steps.';

  const reset = () => {
    kit.reset(); wiring.clear(); setPlugsOut(PLUGS.map(() => false)); setKeyClosed(false); setSide('normal');
    setJx(30); setReadings([]); setLInput(''); setMsg(''); press(false);
  };
  const leftIsR = side === 'normal';

  return (
    <LabShell
      title="Metre Bridge — Resistance & Resistivity of a Wire"
      subtitle="Assemble the bridge, wire it, find the null point with the jockey, then interchange R and X. X = R(100 − l)/l and ρ = Xπd²/4L."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={stepIdx}
      hint={hint}
      onReset={reset}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Metre bridge bench">
          <LabDefs />
          <LabWall width={W} height={H} />
          <LabTable y={TABLE_Y} width={W} height={H - TABLE_Y} />

          {kit.placed.bridge && <BridgeBoard />}
          {kit.placed.rbox && (
            <g>
              <path d={`M${(leftIsR ? BOX.left.x : BOX.right.x) + 30} ${BOX.left.y + 64} V${STRIP_Y + 6} H${leftIsR ? GAP1[0] : GAP2[0]}`} fill="none" stroke="#B45309" strokeWidth={3} />
              <path d={`M${(leftIsR ? BOX.left.x : BOX.right.x) + 220} ${BOX.left.y + 64} V${STRIP_Y + 6} H${leftIsR ? GAP1[1] : GAP2[1]}`} fill="none" stroke="#B45309" strokeWidth={3} />
              <ResistanceBox x={leftIsR ? BOX.left.x : BOX.right.x} y={BOX.left.y} out={plugsOut}
                onToggle={i => setPlugsOut(p => p.map((v, k) => (k === i ? !v : v)))} />
            </g>
          )}
          {kit.placed.xwire && (
            <g>
              <path d={`M${(leftIsR ? BOX.right.x : BOX.left.x) + 30} ${BOX.left.y + 54} V${STRIP_Y + 6} H${leftIsR ? GAP2[0] : GAP1[0]}`} fill="none" stroke="#78716C" strokeWidth={1.6} />
              <path d={`M${(leftIsR ? BOX.right.x : BOX.left.x) + 220} ${BOX.left.y + 54} V${STRIP_Y + 6} H${leftIsR ? GAP2[1] : GAP1[1]}`} fill="none" stroke="#78716C" strokeWidth={1.6} />
              <WireCoil x={leftIsR ? BOX.right.x : BOX.left.x} y={BOX.left.y} name={wire.name} />
            </g>
          )}
          {kit.placed.galvo && <AnalogMeter x={GALVO.x} y={GALVO.y} symbol="G" value={defl} range={GALVO_DIVS} divisions={60} labelEvery={10} centreZero label="Galvanometer (div)" />}
          {kit.placed.cell && <CellShape x={CELL.x} y={CELL.y} kind="leclanche" label={`E ≈ ${CELL_E} V`} />}
          {kit.placed.key && <PlugKey x={KEY.x} y={KEY.y} closed={keyClosed} disabled={!ready} onToggle={() => setKeyClosed(k => !k)} />}

          {kit.placed.jockey && (
            <g role="slider" tabIndex={0} aria-label="Jockey: drag to slide, click or Enter to tap, arrow keys move 1 mm"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={jx} className="lab-draggable"
              style={{ cursor: dragRef.current ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none' }}
              onPointerDown={onJDown} onPointerMove={onJMove} onPointerUp={onJUp} onPointerCancel={() => { dragRef.current = null; }} onKeyDown={onJKey}>
              <rect x={cmX(jx) - 14} y={WY - 40} width={28} height={44} fill="transparent" />
              <JockeyShape x={cmX(jx)} y={WY} contact={contact} />
            </g>
          )}

          <WiringLayer svgRef={svgRef} terminals={terminals} wires={wiring.wires} onAdd={wiring.add} onRemove={wiring.removeAt}
            disabled={!placed} onMessage={setMsg} />
          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} extra={[{ label: 'Circuit wired correctly', done: circuit.ok && placed }]} />}
          <Panel title="Jockey & scale" icon={<Ruler size={14} />}>
            <ScaleMagnifier local={jx} caption={`Hand lens at the jockey`} contact={contact} />
            <div className="grid grid-cols-3 gap-2 mt-3">
              <LabButton onClick={() => nudge(-0.1)} disabled={!kit.placed.jockey} aria-label="Move jockey 1 mm left">◀ 1 mm</LabButton>
              <LabButton variant="primary" onClick={doTap} disabled={!kit.placed.jockey}>Tap</LabButton>
              <LabButton onClick={() => nudge(0.1)} disabled={!kit.placed.jockey} aria-label="Move jockey 1 mm right">1 mm ▶</LabButton>
            </div>
          </Panel>
          <Panel title="Record null point" icon={<Gauge size={14} />}>
            <ReadoutGrid>
              <Readout label="R (plugs out)" value={R} unit="Ω" />
              <Readout label="R is in" value={leftIsR ? 'Left gap' : 'Right gap'} />
            </ReadoutGrid>
            <div className="mt-3"><ReadingField label="Balancing length l from A (read the scale)" value={lInput} onChange={setLInput} unit="cm" disabled={!ready} /></div>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <LabButton variant="primary" onClick={record} disabled={!ready}>Record</LabButton>
              <LabButton onClick={() => { setSide(s => (s === 'normal' ? 'swapped' : 'normal')); press(false); setMsg('R and X interchanged: R is now in the other gap. Find the null point again.'); }} disabled={!ready}>Interchange R ↔ X</LabButton>
            </div>
          </Panel>
          <Panel title="Wire under test" icon={<Cable size={14} />}>
            <select value={wireId} onChange={e => { setWireId(e.target.value); setReadings([]); }} className="w-full rounded-xl px-3 py-2 text-sm border" style={{ borderColor: LAB_COLORS.line }} aria-label="Choose wire">
              {WIRES.map(w => <option key={w.id} value={w.id}>{w.name} — d = {w.dMm.toFixed(2)} mm, L = {w.lenCm} cm</option>)}
            </select>
            <p className="text-xs mt-2" style={{ color: LAB_COLORS.muted }}>Diameter measured with a screw gauge; length with a metre scale.</p>
          </Panel>
          {msg && <p className="text-sm px-1" style={{ color: LAB_COLORS.muted }} role="status">{msg}</p>}
        </>
      }
      bottom={
        <>
          {showResult && (
            <ResultBanner title={`X = ${Xmean.toFixed(3)} Ω · ρ = ${(rhoExp * 1e7).toFixed(2)} × 10⁻⁷ Ω m`}>
              <p>Mean X with R in the left gap = {xN.toFixed(3)} Ω; after interchanging = {xS.toFixed(3)} Ω. Their average cancels the end error of the bridge.</p>
              <p>ρ = Xπd²/4L with d = {wire.dMm.toFixed(2)} mm, L = {(wire.lenCm / 100).toFixed(2)} m. Standard value for {wire.name}: {(wire.rho * 1e7).toFixed(1)} × 10⁻⁷ Ω m → error {errPct.toFixed(1)} %.</p>
            </ResultBanner>
          )}
          <ObservationTable
            columns={['S.No.', 'Position of R', 'R (Ω)', 'l (cm)', '100 − l (cm)', 'X (Ω)']}
            rows={readings.map((r, i) => [i + 1, r.side === 'normal' ? 'Left gap' : 'Right gap', r.R, r.l.toFixed(1), (100 - r.l).toFixed(1), r.X.toFixed(3)])}
            onClear={() => setReadings([])}
            emptyText={`Find the null point and record ${TARGET_EACH} readings with R in each gap.`}
          />
        </>
      }
    />
  );
};

export default MetreBridgeLab;
