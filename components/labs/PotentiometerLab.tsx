import React, { useMemo, useRef, useState } from 'react';
import { Gauge, Ruler, Zap } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, useSvgPoint, AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, type ShelfItem,
  WiringLayer, useWiring, seriesLoop, AnalogMeter, meterPosts, PlugKey, plugKeyPosts, seeded, type Terminal,
} from '../labkit';
import {
  GALVO_DIVS, NULL_DIV, useJockeyTap, CellShape, cellPosts, JockeyShape, ScaleMagnifier, ReadingField, parseReading, mean,
} from './physics/circuitBench';
import {
  POT, PotBoard, Rheostat, rheoPosts, rheoR, RHEO_MAX, TwoWayKey, twoWayPosts, type TwoWay, lToPoint, pointToL, clamp, wireY,
} from './physics/potentiometerParts';

/* ── Physics model ────────────────────────────────────────────────────────────
 * Primary: accumulator E₀ = 2.02 V (r₀ = 0.05 Ω) → key K₁ → rheostat Rh → wire A…B.
 *   Wire: 1000 cm, ρ = 0.010 Ω/cm, plus an end resistance α (equivalent cm) at A.
 *   I = E₀ / (R_wire + Rh + r₀);  potential drop A → J = I·ρ·(l + α).
 * Secondary: cell + to A, − via the two-way key and galvanometer to the jockey.
 *   Thevenin at A–J: V = I·ρ·(l+α), R_th = R_AJ ∥ (rest of primary loop).
 *   I_g = (E − V) / (R_th + G + r_cell).  Balance: E = I·ρ·(l + α) ⇒ E₁/E₂ ≈ l₁/l₂.
 * If I·R_wire < E (rheostat too high, or K₁ open) there is NO balance point and the
 * galvanometer deflects to the same side at both ends of the wire.
 */
const E0 = 2.02, R0 = 0.05;
const RHO = 0.010, WIRE_CM = 1000;
const G_RES = 50, FOM = 4e-6; // ≈0.8 div per mm near balance
const L_TOL = 0.25;           // cm
const MIN_ROWS = 3;

interface Row { rh: number; l1?: number; l2?: number }
const STEPS = ['Set up apparatus', 'Wire primary & secondary', 'Close K₁, set Rh', 'Balance E₁', 'Balance E₂', `Repeat (${MIN_ROWS} Rh values)`, 'E₁/E₂'];

const { W, H } = POT;

/* ── Shelf ────────────────────────────────────────────────────────────────── */
const cellIcon = (fill: string) => <g><rect x={-15} y={-16} width={30} height={30} rx={4} fill={fill} stroke="#0F172A" strokeOpacity={0.4} /><rect x={-11} y={-22} width={6} height={6} fill="#B45309" /><rect x={5} y={-22} width={6} height={6} fill="#B45309" /></g>;
const ITEMS: ShelfItem[] = [
  { id: 'board', name: 'Potentiometer', slot: POT.BOARD,
    icon: <g><rect x={-30} y={-18} width={60} height={36} fill="#E9D8C4" stroke="#A16207" />{[0, 1, 2, 3, 4].map(i => <line key={i} x1={-26} x2={26} y1={-12 + i * 6} y2={-12 + i * 6} stroke="#64748B" />)}</g>,
    hint: 'The potentiometer board lies in the middle of the table.' },
  { id: 'driver', name: 'Accumulator (2 V)', slot: { x: POT.DRIVER.x - 36, y: POT.DRIVER.y - 72, w: 72, h: 74 },
    icon: cellIcon('#1F2937'), hint: 'The driver accumulator goes at the back left — it powers the primary circuit.' },
  { id: 'k1', name: 'Plug key K₁', slot: { x: POT.K1.x - 40, y: POT.K1.y - 40, w: 80, h: 70 },
    icon: <g><rect x={-24} y={-4} width={48} height={14} rx={2} fill="#3F2A1D" /><rect x={-5} y={-16} width={10} height={14} fill="#111827" /></g>,
    hint: 'K₁ belongs in the primary circuit, next to the accumulator.' },
  { id: 'rheo', name: 'Rheostat', slot: { x: POT.RHEO.x0, y: POT.RHEO.y - 26, w: POT.RHEO.x1 - POT.RHEO.x0, h: 76 },
    icon: <g><rect x={-30} y={-8} width={60} height={16} rx={8} fill="#D6D3D1" /><rect x={-30} y={8} width={60} height={6} fill="#334E68" /><rect x={-4} y={-16} width={8} height={8} fill="#1F2937" /></g>,
    hint: 'The rheostat sits at the back, in series with the primary circuit.' },
  { id: 'e1', name: 'Leclanché cell E₁', slot: { x: POT.E1.x - 34, y: POT.E1.y - 72, w: 68, h: 74 },
    icon: cellIcon('#E7E5E4'), hint: 'The two cells to compare sit in front of the board, on the left.' },
  { id: 'e2', name: 'Daniell cell E₂', slot: { x: POT.E2.x - 34, y: POT.E2.y - 72, w: 68, h: 74 },
    icon: cellIcon('#9A3412'), hint: 'The two cells to compare sit in front of the board, on the left.' },
  { id: 'k2', name: 'Two-way key', slot: { x: POT.K2.x - 60, y: POT.K2.y - 40, w: 120, h: 80 },
    icon: <g><rect x={-28} y={-4} width={56} height={14} rx={2} fill="#3F2A1D" /><rect x={-16} y={-16} width={8} height={12} fill="#111827" /><rect x={8} y={-16} width={8} height={12} fill="#111827" /></g>,
    hint: 'The two-way key selects which cell is in the secondary circuit — place it in front of the board.' },
  { id: 'galvo', name: 'Galvanometer', slot: { x: POT.GALVO.x - 66, y: POT.GALVO.y - 56, w: 132, h: 112 },
    icon: <g><rect x={-22} y={-18} width={44} height={36} rx={5} fill="#1F2937" /><rect x={-17} y={-13} width={34} height={18} rx={3} fill="#FFFBEB" /><line x1={0} y1={4} x2={0} y2={-10} stroke="#B91C1C" /></g>,
    hint: 'Place the galvanometer in front of the board, near the jockey.' },
  { id: 'jockey', name: 'Jockey', requires: ['board'], slot: { x: POT.X0 + 280, y: wireY(0) - 50, w: 60, h: 56 },
    icon: <g><path d="M0 18 l-4 -8 h8 Z" fill="#CA8A04" /><rect x={-5} y={-16} width={10} height={26} rx={3} fill="#1F2937" /></g>,
    hint: 'Rest the jockey on the potentiometer wire.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Component ────────────────────────────────────────────────────────────── */

export const PotentiometerLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const kit = useAssembly(ITEM_IDS);
  const wiring = useWiring();
  const { contact, tap, press } = useJockeyTap();
  const [seed] = useState(() => Math.floor(Math.random() * 1e9));
  const cells = useMemo(() => {
    const r = seeded(seed);
    return { E1: 1.45 + (r() - 0.5) * 0.06, r1: 1.2, E2: 1.09 + (r() - 0.5) * 0.02, r2: 2.0, alpha: 0.2 + r() * 0.5 };
  }, [seed]);

  const [k1, setK1] = useState(false);
  const [k2, setK2] = useState<TwoWay>(0);
  const [frac, setFrac] = useState(0.5);
  const [l, setL] = useState(50);
  const [lInput, setLInput] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState('');
  const jDrag = useRef<{ moved: boolean; off: { x: number; y: number } } | null>(null);
  const rDrag = useRef(false);

  const placed = kit.done;
  const Rh = Math.round(rheoR(frac) * 10) / 10;

  /* Terminals */
  const dp = cellPosts(POT.DRIVER.x, POT.DRIVER.y), k1p = plugKeyPosts(POT.K1.x, POT.K1.y), rp = rheoPosts();
  const e1p = cellPosts(POT.E1.x, POT.E1.y), e2p = cellPosts(POT.E2.x, POT.E2.y), k2p = twoWayPosts(POT.K2.x, POT.K2.y);
  const gp = meterPosts(POT.GALVO.x, POT.GALVO.y);
  const jp = lToPoint(l);
  const terminals: Terminal[] = [
    { id: 'A', x: POT.X0 - 18, y: wireY(0), label: 'A', hidden: !kit.placed.board },
    { id: 'B', x: POT.X0 - 18, y: wireY(9), label: 'B', hidden: !kit.placed.board },
    { id: 'D+', ...dp.plus, label: '+', polarity: '+', hidden: !kit.placed.driver },
    { id: 'D-', ...dp.minus, label: '−', polarity: '-', hidden: !kit.placed.driver },
    { id: 'K1a', ...k1p.a, hidden: !kit.placed.k1 },
    { id: 'K1b', ...k1p.b, hidden: !kit.placed.k1 },
    { id: 'Rh1', ...rp.end, hidden: !kit.placed.rheo },
    { id: 'Rh2', ...rp.slide, hidden: !kit.placed.rheo },
    { id: 'E1+', ...e1p.plus, label: '+', polarity: '+', hidden: !kit.placed.e1 },
    { id: 'E1-', ...e1p.minus, label: '−', polarity: '-', hidden: !kit.placed.e1 },
    { id: 'E2+', ...e2p.plus, label: '+', polarity: '+', hidden: !kit.placed.e2 },
    { id: 'E2-', ...e2p.minus, label: '−', polarity: '-', hidden: !kit.placed.e2 },
    { id: 'T1', ...k2p.t1, label: '1', hidden: !kit.placed.k2 },
    { id: 'TC', ...k2p.tc, label: 'C', hidden: !kit.placed.k2 },
    { id: 'T2', ...k2p.t2, label: '2', hidden: !kit.placed.k2 },
    { id: 'G-', ...gp.minus, hidden: !kit.placed.galvo },
    { id: 'G+', ...gp.plus, hidden: !kit.placed.galvo },
    { id: 'J', x: jp.x, y: jp.y - 44 - (contact ? 0 : 6), label: 'J', hidden: !kit.placed.jockey },
  ];

  /* Circuit check — returns which outer terminal of the two-way key carries E₁. */
  const circuit = useMemo((): { ok: boolean; why: string; e1Gap: 1 | 2 } => {
    const f = wiring.find, same = wiring.same;
    const fail = (why: string) => ({ ok: false, why, e1Gap: 1 as const });
    if (wiring.wires.length === 0) return fail('Start with the primary circuit: accumulator + → A, B → rheostat → K₁ → accumulator −.');
    if (same('A', 'B')) return fail('A and B are joined directly — that shorts the potentiometer wire.');
    for (const c of ['D', 'E1', 'E2']) if (same(`${c}+`, `${c}-`)) return fail('A cell is short-circuited (+ joined to −). Remove that wire.');
    // seriesLoop walks parts[0] from a to b, then on round the loop: with a = −, b = + the walk follows
    // conventional current, so 'forward' on the wire means current flows A → B.
    const loop = seriesLoop(f, [{ id: 'drv', a: 'D-', b: 'D+' }, { id: 'k1', a: 'K1a', b: 'K1b' }, { id: 'rh', a: 'Rh1', b: 'Rh2' }, { id: 'wire', a: 'A', b: 'B' }]);
    if (!loop) return fail('Primary circuit: accumulator, K₁, rheostat (one end + slider terminal) and the wire A–B must form one closed loop.');
    if (!loop.find(p => p.id === 'wire')?.forward) return fail('Primary polarity: the accumulator + must reach end A (the zero end), so the potential falls from A to B.');
    if (same('E1-', 'A') || same('E2-', 'A')) return fail('The POSITIVE terminals of E₁ and E₂ must go to A — the same point as the driver’s positive. Otherwise no balance point is possible.');
    if (!same('E1+', 'A') || !same('E2+', 'A')) return fail('Join the + terminals of both cells E₁ and E₂ to terminal A.');
    const e1Gap = same('E1-', 'T1') ? 1 : same('E1-', 'T2') ? 2 : 0;
    const e2Gap = same('E2-', 'T1') ? 1 : same('E2-', 'T2') ? 2 : 0;
    if (!e1Gap || !e2Gap || e1Gap === e2Gap) return fail('Join E₁ − to terminal 1 of the two-way key and E₂ − to terminal 2.');
    const gOther = same('G-', 'TC') ? 'G+' : same('G+', 'TC') ? 'G-' : null;
    if (!gOther) return fail('Join the common terminal C of the two-way key to the galvanometer.');
    if (!same(gOther, 'J')) return fail('Join the other galvanometer terminal to the jockey J.');
    const prim = ['D+', 'D-', 'K1a', 'K1b', 'Rh1', 'Rh2', 'A', 'B'].map(f);
    if (['E1-', 'E2-', 'TC', 'J'].some(t => prim.includes(f(t)))) return fail('The secondary circuit may meet the primary only at A (and through the jockey on the wire).');
    return { ok: true, why: '', e1Gap: e1Gap as 1 | 2 };
  }, [wiring]);
  const ready = placed && circuit.ok;
  const activeCell: 0 | 1 | 2 = k2 === 0 ? 0 : k2 === circuit.e1Gap ? 1 : 2;

  /* Electrical solve */
  const Rwire = RHO * (WIRE_CM + cells.alpha);
  const Iprim = k1 ? E0 / (Rwire + Rh + R0) : 0;
  const Vwire = Iprim * RHO * WIRE_CM;
  const igAt = (x: number): number => {
    if (activeCell === 0) return 0;
    const E = activeCell === 1 ? cells.E1 : cells.E2, rc = activeCell === 1 ? cells.r1 : cells.r2;
    const Ra = RHO * (x + cells.alpha);
    const Rth = k1 ? (Ra * (Rwire - Ra + Rh + R0)) / (Rwire + Rh + R0) : Ra;
    return (E - Iprim * Ra) / (Rth + G_RES + rc);
  };
  const live = ready && contact && activeCell !== 0;
  const defl = live ? igAt(l) / FOM : 0;
  const isNullAt = (x: number): boolean => {
    const d0 = Math.abs(igAt(x));
    return activeCell !== 0 && d0 / FOM < NULL_DIV * 2 && d0 <= Math.abs(igAt(x - 0.1)) && d0 <= Math.abs(igAt(x + 0.1));
  };
  const Eactive = activeCell === 1 ? cells.E1 : activeCell === 2 ? cells.E2 : 0;
  const noBalance = activeCell !== 0 && Vwire < Eactive;

  /* Jockey: drag to slide (lifted), click to tap */
  const onJDown = (e: React.PointerEvent<SVGGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toSvg(e.clientX, e.clientY), c = lToPoint(l);
    jDrag.current = { moved: false, off: { x: p.x - c.x, y: p.y - c.y } };
    press(false);
  };
  const onJMove = (e: React.PointerEvent<SVGGElement>) => {
    if (!jDrag.current) return;
    const p = toSvg(e.clientX, e.clientY), o = jDrag.current.off;
    const nl = pointToL({ x: p.x - o.x, y: p.y - o.y });
    if (Math.abs(nl - l) >= 0.1) { jDrag.current.moved = true; setL(nl); }
  };
  const onJUp = () => { const d = jDrag.current; jDrag.current = null; if (d && !d.moved) doTap(); };
  const doTap = () => {
    if (!ready) { setMsg(placed ? circuit.why : 'Finish setting up the apparatus first.'); return; }
    if (activeCell === 0) setMsg('Insert a plug in the two-way key to bring E₁ or E₂ into the circuit.');
    else if (!k1) setMsg('K₁ is open: no current in the wire, so the galvanometer deflects the same way everywhere. Insert the plug in K₁.');
    else setMsg('');
    tap();
  };
  const nudge = (d: number) => setL(v => clamp(Math.round((v + d) * 10) / 10, 0.5, 999.5));
  const onJKey = (e: React.KeyboardEvent<SVGGElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); nudge(e.shiftKey ? -10 : -0.1); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); nudge(e.shiftKey ? 10 : 0.1); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doTap(); }
  };

  /* Rheostat slider */
  const setFracFromX = (x: number) => setFrac(clamp((x - POT.RHEO.x0 - 20) / (POT.RHEO.x1 - POT.RHEO.x0 - 40), 0, 1));
  const onRDown = (e: React.PointerEvent<SVGGElement>) => { e.currentTarget.setPointerCapture(e.pointerId); rDrag.current = true; };
  const onRMove = (e: React.PointerEvent<SVGGElement>) => { if (rDrag.current) setFracFromX(toSvg(e.clientX, e.clientY).x); };
  const onRKey = (e: React.KeyboardEvent<SVGGElement>) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); setFrac(f => clamp(f - 0.01, 0, 1)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); setFrac(f => clamp(f + 0.01, 0, 1)); }
  };

  /* Recording */
  const record = () => {
    const v = parseReading(lInput);
    if (activeCell === 0) { setMsg('Select a cell with the two-way key first.'); return; }
    if (v === null) { setMsg('Type the balancing length l you read (total from A, in cm).'); return; }
    if (!k1 || noBalance) { setMsg('There is no balance point in this setting — the deflection is on the same side everywhere.'); return; }
    if (!isNullAt(l)) { setMsg('The galvanometer still deflects here. Tap either side and move the jockey to the point of no deflection.'); return; }
    if (Math.abs(v - l) > L_TOL) { setMsg(`Check the reading: wire ${jp.wire + 1} starts at ${jp.wire * 100} cm — add the distance along that wire (see the hand lens).`); return; }
    const lr = Math.round(v * 10) / 10;
    const key = activeCell === 1 ? 'l1' : 'l2';
    setRows(rs => {
      const idx = rs.findIndex(r => Math.abs(r.rh - Rh) < 0.05 && r[key] === undefined);
      if (idx >= 0) return rs.map((r, i) => (i === idx ? { ...r, [key]: lr } : r));
      return [...rs, { rh: Rh, [key]: lr }];
    });
    setLInput('');
    setMsg(activeCell === 1 ? 'Recorded l₁. Now move the plug to the other gap (E₂) and balance again without touching the rheostat.' : 'Recorded l₂. Change the rheostat (drag its slider) and repeat for both cells.');
    press(false);
  };

  const complete = rows.filter(r => r.l1 !== undefined && r.l2 !== undefined);
  const ratios = complete.map(r => (r.l1 as number) / (r.l2 as number));
  const distinctRh = new Set(complete.map(r => r.rh)).size;
  const showResult = complete.length >= MIN_ROWS && distinctRh >= MIN_ROWS;
  const ratio = mean(ratios), trueRatio = cells.E1 / cells.E2;
  const errPct = (Math.abs(ratio - trueRatio) / trueRatio) * 100;

  const stepIdx = !placed ? 0 : !circuit.ok ? 1 : !k1 ? 2 : showResult ? 6 : complete.length > 0 ? 5 : rows.some(r => r.l1 !== undefined) ? 4 : 3;
  const hint = !placed
    ? `Drag each piece of apparatus from the shelf onto its outline (${kit.count}/${kit.total}).`
    : !circuit.ok ? `Wiring (press a terminal and drag to another, or click one then the other): ${circuit.why}`
      : !k1 ? 'Circuit correct. Insert the plug in K₁ to send a steady current through the potentiometer wire.'
        : activeCell === 0 ? 'Insert a plug in the two-way key: gap 1 brings E₁ into the galvanometer circuit, gap 2 brings E₂.'
          : noBalance && contact ? `Same-side deflection at every point: the fall of potential across the whole wire (${Vwire.toFixed(2)} V) is less than the cell's EMF. Reduce the rheostat resistance.`
            : contact ? (isNullAt(l) ? 'No deflection — null point. Read l with the hand lens (wire start + distance along it) and record it.' : `Deflection ${defl > 0 ? 'right' : 'left'} ${Math.min(Math.abs(defl), GALVO_DIVS).toFixed(1)} div. Tap at two points giving opposite deflections, then close in on the null point.`)
              : 'Drag the jockey along the wires (it lifts while sliding), click it to tap. ← → move 1 mm, Shift+← → 10 cm.';

  const reset = () => {
    kit.reset(); wiring.clear(); setK1(false); setK2(0); setFrac(0.5); setL(50); setRows([]); setLInput(''); setMsg(''); press(false);
  };

  return (
    <LabShell
      title="Potentiometer — Comparing EMFs of Two Cells"
      subtitle="Assemble the primary and secondary circuits, find the balancing lengths l₁ and l₂ for a Leclanché and a Daniell cell, then E₁/E₂ = l₁/l₂."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={stepIdx}
      hint={hint}
      onReset={reset}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Potentiometer bench">
          <LabDefs />
          <LabWall width={W} height={H} />
          <LabTable y={POT.TABLE_Y} width={W} height={H - POT.TABLE_Y} />

          {kit.placed.board && <PotBoard />}
          {kit.placed.driver && <CellShape x={POT.DRIVER.x} y={POT.DRIVER.y} kind="accumulator" label="E₀ 2 V" />}
          {kit.placed.k1 && <PlugKey x={POT.K1.x} y={POT.K1.y} closed={k1} disabled={!ready} onToggle={() => setK1(v => !v)} />}
          {kit.placed.rheo && <Rheostat frac={frac} onDown={onRDown} onMove={onRMove} onUp={() => { rDrag.current = false; }} onKey={onRKey} />}
          {kit.placed.e1 && <CellShape x={POT.E1.x} y={POT.E1.y} kind="leclanche" label="E₁" />}
          {kit.placed.e2 && <CellShape x={POT.E2.x} y={POT.E2.y} kind="daniell" label="E₂" />}
          {kit.placed.k2 && <TwoWayKey x={POT.K2.x} y={POT.K2.y} pos={k2} disabled={!ready} onSet={setK2} />}
          {kit.placed.galvo && <AnalogMeter x={POT.GALVO.x} y={POT.GALVO.y} symbol="G" value={defl} range={GALVO_DIVS} divisions={60} labelEvery={10} centreZero label="Galvanometer (div)" />}

          {kit.placed.jockey && (
            <g role="slider" tabIndex={0} aria-label="Jockey: drag along the wires, click or Enter to tap, arrow keys move 1 mm"
              aria-valuemin={0} aria-valuemax={1000} aria-valuenow={l} className="lab-draggable"
              style={{ cursor: 'grab', touchAction: 'none', outline: 'none' }}
              onPointerDown={onJDown} onPointerMove={onJMove} onPointerUp={onJUp} onPointerCancel={() => { jDrag.current = null; }} onKeyDown={onJKey}>
              <rect x={jp.x - 14} y={jp.y - 40} width={28} height={44} fill="transparent" />
              <JockeyShape x={jp.x} y={jp.y} contact={contact} />
            </g>
          )}

          <WiringLayer svgRef={svgRef} terminals={terminals} wires={wiring.wires} onAdd={wiring.add} onRemove={wiring.removeAt} disabled={!placed} onMessage={setMsg} />
          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={POT.SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} extra={[{ label: 'Primary & secondary wired correctly', done: placed && circuit.ok }]} />}
          <Panel title="Hand lens at the jockey" icon={<Ruler size={14} />}>
            <ScaleMagnifier local={jp.local} caption={`Wire ${jp.wire + 1} — starts at l = ${jp.wire * 100} cm`} contact={contact} />
            <div className="grid grid-cols-3 gap-2 mt-3">
              <LabButton onClick={() => nudge(-0.1)} disabled={!kit.placed.jockey} aria-label="Move jockey 1 mm back">◀ 1 mm</LabButton>
              <LabButton variant="primary" onClick={doTap} disabled={!kit.placed.jockey}>Tap</LabButton>
              <LabButton onClick={() => nudge(0.1)} disabled={!kit.placed.jockey} aria-label="Move jockey 1 mm on">1 mm ▶</LabButton>
            </div>
          </Panel>
          <Panel title="Record balancing length" icon={<Gauge size={14} />}>
            <ReadoutGrid>
              <Readout label="Rheostat Rh" value={Rh.toFixed(1)} unit="Ω" />
              <Readout label="Cell in circuit" value={activeCell === 0 ? '—' : activeCell === 1 ? 'E₁' : 'E₂'} />
            </ReadoutGrid>
            <div className="mt-3"><ReadingField label="Balancing length l from A" value={lInput} onChange={setLInput} unit="cm" disabled={!ready} /></div>
            <LabButton variant="primary" className="w-full mt-3" onClick={record} disabled={!ready}>Record</LabButton>
          </Panel>
          <Panel title="Primary circuit" icon={<Zap size={14} />}>
            <p className="text-xs" style={{ color: LAB_COLORS.muted }}>
              Driver accumulator 2 V. Keep the rheostat low enough that the fall of potential along the whole wire exceeds both EMFs; never change it between balancing E₁ and E₂.
              Max rheostat {RHEO_MAX} Ω.
            </p>
          </Panel>
          {msg && <p className="text-sm px-1" style={{ color: LAB_COLORS.muted }} role="status">{msg}</p>}
        </>
      }
      bottom={
        <>
          {showResult && (
            <ResultBanner title={`E₁ / E₂ = ${ratio.toFixed(3)}`}>
              <p>Mean of l₁/l₂ over {complete.length} rheostat settings = {ratio.toFixed(3)}. The ratio is independent of the current in the wire, as expected.</p>
              <p>Reference (high-resistance digital voltmeter): E₁ = {cells.E1.toFixed(3)} V, E₂ = {cells.E2.toFixed(3)} V → E₁/E₂ = {trueRatio.toFixed(3)}. Error {errPct.toFixed(2)} %.</p>
            </ResultBanner>
          )}
          <ObservationTable
            columns={['S.No.', 'Rh (Ω)', 'l₁ for E₁ (cm)', 'l₂ for E₂ (cm)', 'E₁/E₂ = l₁/l₂']}
            rows={rows.map((r, i) => [i + 1, r.rh.toFixed(1), r.l1 !== undefined ? r.l1.toFixed(1) : '—', r.l2 !== undefined ? r.l2.toFixed(1) : '—',
              r.l1 !== undefined && r.l2 !== undefined ? (r.l1 / r.l2).toFixed(3) : '—'])}
            onClear={() => setRows([])}
            emptyText={`Balance E₁ and E₂ at the same rheostat setting; repeat for ${MIN_ROWS} settings.`}
          />
        </>
      }
    />
  );
};

export default PotentiometerLab;
