import React, { useMemo, useRef, useState } from 'react';
import { Cable, Gauge, Zap } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, useSvgPoint, AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, WiringLayer, useWiring,
  seriesLoop, PlugKey, plugKeyPosts, seeded, type ShelfItem, type Terminal, type WireT,
} from '../labkit';
import { ScaledMeter, scaledPosts, MeterLoupe, ReadingEntry, XYGraph, fitLine, divValue, type MeterSpec } from './physics/circuitKit';

/* ── Physics model ────────────────────────────────────────────────────────────
 * Series loop: eliminator (EMF E, internal r) → key → rheostat (0–25 Ω, used as a
 * variable resistor: one end + sliding contact) → ammeter (0.08 Ω) → coil R,
 * with the voltmeter (1000 Ω/V × 5 V = 5 kΩ) across the coil.
 *   R‖ = R·Rv/(R+Rv),  I = E / (r + R_key + R_leads + R_rh + R_A + R‖),  V = I·R‖.
 * The ammeter carries the coil current plus the small voltmeter current — the
 * classic "ammeter–voltmeter" method error (≈ 0.1 % here). The coil warms slightly
 * at high current: R = R₀(1 + 0.008·I²), so students learn to keep I small.
 * Meters: ammeter 0–1 A, 50 div (0.02 A/div); voltmeter 0–5 V, 50 div (0.1 V/div).
 * Each meter starts with a small mechanical zero error to be removed with its screw.
 */

const R_INT = 0.4, R_KEY = 0.02, R_LEADS = 0.05, R_AMM = 0.08, R_VM = 5000, RH_MAX = 25, HEAT = 0.008;
const AMM: MeterSpec = { symbol: 'A', range: 1, divisions: 50, labelEvery: 10 };
const VOLT: MeterSpec = { symbol: 'V', range: 5, divisions: 50, labelEvery: 10 };
const COILS = [{ id: 'X', nominal: 4.7 }, { id: 'Y', nominal: 6.8 }] as const;
const SUPPLIES = [2, 4, 6] as const;
const MIN_READINGS = 6;
const STEPS = ['Set up apparatus', 'Wire the circuit', 'Check meter zeros', 'Close key, set rheostat', 'Read V and I', `Record ≥ ${MIN_READINGS} readings`, 'V–I graph → R'];

/* ── Bench geometry ───────────────────────────────────────────────────────── */

const W = 1020, H = 620, TABLE_Y = 440;
const SHELF = { x: 16, y: H - 98, w: W - 32, h: 88 };
const MS = 1.55, AM_C = { x: 685, y: 250 }, VM_C = { x: 905, y: 250 };
const KEY = { x: 270, y: 418 };
const RH = { x0: 365, x1: 570 }; // slider travel
const amPost = scaledPosts(AM_C.x, AM_C.y, MS), vmPost = scaledPosts(VM_C.x, VM_C.y, MS);
const keyPost = plugKeyPosts(KEY.x, KEY.y);

const TERMINALS: (Terminal & { item: string })[] = [
  { id: 'E+', x: 182, y: 352, polarity: '+', label: '+', item: 'supply' },
  { id: 'E-', x: 182, y: 412, polarity: '-', label: '−', item: 'supply' },
  { id: 'K1', ...keyPost.a, label: 'K', item: 'key' },
  { id: 'K2', ...keyPost.b, label: 'K', item: 'key' },
  { id: 'RA', x: 348, y: 428, label: 'A', item: 'rheo' },
  { id: 'RB', x: 584, y: 428, label: 'B', item: 'rheo' },
  { id: 'RC', x: 606, y: 359, label: 'C', item: 'rheo' },
  { id: 'A+', ...amPost.plus, polarity: '+', item: 'ammeter' },
  { id: 'A-', ...amPost.minus, polarity: '-', item: 'ammeter' },
  { id: 'V+', ...vmPost.plus, polarity: '+', item: 'voltmeter' },
  { id: 'V-', ...vmPost.minus, polarity: '-', item: 'voltmeter' },
  { id: 'C1', x: 732, y: 418, label: 'P', item: 'coil' },
  { id: 'C2', x: 868, y: 418, label: 'Q', item: 'coil' },
];

const ITEMS: ShelfItem[] = [
  { id: 'supply', name: 'Battery eliminator', slot: { x: 24, y: 316, w: 178, h: 126 },
    icon: <g><rect x={-26} y={-18} width={52} height={36} rx={4} fill="#E5E7EB" stroke="#6B7280" /><circle cx={16} cy={-6} r={3} fill="#DC2626" /><circle cx={16} cy={8} r={3} fill="#111827" /></g>,
    hint: 'The battery eliminator sits at the left end of the table.' },
  { id: 'key', name: 'Plug key', slot: { x: 226, y: 390, w: 88, h: 52 },
    icon: <g><rect x={-22} y={0} width={44} height={12} rx={2} fill="#3F2A1D" /><rect x={-18} y={-6} width={16} height={6} fill="#D4A017" /><rect x={2} y={-6} width={16} height={6} fill="#D4A017" /></g>,
    hint: 'Put the plug key on the table next to the eliminator.' },
  { id: 'rheo', name: 'Rheostat', slot: { x: 326, y: 340, w: 290, h: 102 },
    icon: <g><rect x={-30} y={-6} width={60} height={14} rx={6} fill="#F5F5F4" stroke="#78716C" /><rect x={-32} y={-14} width={64} height={3} fill="#9CA3AF" /><rect x={-4} y={-18} width={8} height={10} fill="#1F2937" /></g>,
    hint: 'The rheostat goes in the middle of the table.' },
  { id: 'ammeter', name: 'Ammeter (0–1 A)', slot: { x: 580, y: 158, w: 212, h: 182 },
    icon: <g><rect x={-22} y={-18} width={44} height={36} rx={5} fill="#1F2937" /><text y={6} textAnchor="middle" fontSize={14} fontWeight={800} fill="#FFFBEB">A</text></g>,
    hint: 'Stand the ammeter on the meter shelf (left position).' },
  { id: 'voltmeter', name: 'Voltmeter (0–5 V)', slot: { x: 800, y: 158, w: 212, h: 182 },
    icon: <g><rect x={-22} y={-18} width={44} height={36} rx={5} fill="#1F2937" /><text y={6} textAnchor="middle" fontSize={14} fontWeight={800} fill="#FFFBEB">V</text></g>,
    hint: 'Stand the voltmeter on the meter shelf (right position).' },
  { id: 'coil', name: 'Resistance coil', slot: { x: 708, y: 398, w: 184, h: 44 },
    icon: <g><rect x={-28} y={4} width={56} height={10} fill="#C08457" /><path d="M-20 4 q4 -12 8 0 q4 -12 8 0 q4 -12 8 0 q4 -12 8 0 q4 -12 8 0" fill="none" stroke="#B45309" strokeWidth={2} /></g>,
    hint: 'The resistance coil board goes on the table in front of the meters.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Circuit checking ─────────────────────────────────────────────────────── */

interface Analysis { ok: boolean; msg: string; ammSign: number; voltSign: number; rheoFromA: boolean }
const NAME: Record<string, string> = { supply: 'eliminator', key: 'plug key', rheo: 'rheostat', amm: 'ammeter', coil: 'coil', volt: 'voltmeter' };

function analyse(wires: WireT[], find: (t: string) => string): Analysis {
  const fail = (msg: string): Analysis => ({ ok: false, msg, ammSign: 1, voltSign: 1, rheoFromA: true });
  const same = (a: string, b: string) => find(a) === find(b);
  const wired = (t: string) => wires.some(w => w[0] === t || w[1] === t);
  if (wires.length === 0) return fail('Wire the circuit: drag from one terminal to another. Main loop: eliminator + → key → rheostat → ammeter (+ → −) → coil → eliminator −. Then put the voltmeter across the coil.');

  if (same('E+', 'E-')) return fail('Short circuit! The eliminator’s + and − are joined directly. Remove that wire.');
  if ((same('E+', 'A+') && same('E-', 'A-')) || (same('E+', 'A-') && same('E-', 'A+')))
    return fail('The ammeter is connected straight across the supply — in a real lab this burns it out. An ammeter must always be in series with a resistance.');
  if (same('C1', 'C2')) return fail('Both ends of the coil are joined by a wire, so it is shorted out. Remove that wire.');
  if (same('A+', 'A-')) return fail('The ammeter’s two terminals are joined, so it is shorted and cannot read. Remove that wire.');

  const used = ['RA', 'RB', 'RC'].filter(wired);
  if (used.length === 3) return fail('All three rheostat terminals are wired — that makes a potential divider. Here use it as a variable resistance: one end terminal (A or B) and the slider terminal C.');
  if (used.includes('RA') && used.includes('RB')) return fail('You used the rheostat’s two end terminals A and B: the whole coil is always in circuit and moving the slider changes nothing. Use one end (A or B) and the slider terminal C.');
  if ((same('A+', 'C1') && same('A-', 'C2')) || (same('A+', 'C2') && same('A-', 'C1')))
    return fail('The ammeter is in parallel with the coil. An ammeter must be in series so the same current flows through both.');

  const rEnd = used.find(t => t !== 'RC') ?? 'RA';
  const loop = seriesLoop(find, [
    { id: 'supply', a: 'E-', b: 'E+' }, { id: 'key', a: 'K1', b: 'K2' }, { id: 'rheo', a: rEnd, b: 'RC' },
    { id: 'amm', a: 'A+', b: 'A-' }, { id: 'coil', a: 'C1', b: 'C2' },
  ]);
  if (!loop) {
    const loose = ['E+', 'E-', 'K1', 'K2', 'RC', rEnd, 'A+', 'A-', 'C1', 'C2'].filter(t => !wired(t));
    return fail(loose.length
      ? `The main loop is not closed yet — terminal${loose.length > 1 ? 's' : ''} ${loose.map(t => t.replace('-', '−').replace('R', 'rheostat ').replace('C1', 'coil P').replace('C2', 'coil Q')).join(', ')} still need${loose.length > 1 ? '' : 's'} a wire.`
      : 'The wires do not make one single loop. Follow it: eliminator + → key → rheostat (end + C) → ammeter → coil → eliminator −. Each junction should join exactly two of these.');
  }
  const across = (same('V+', 'C1') && same('V-', 'C2')) || (same('V+', 'C2') && same('V-', 'C1'));
  if (!across) {
    return fail(wired('V+') || wired('V-')
      ? 'The voltmeter must be connected directly across the two ends of the coil (P and Q) — in parallel with it, nothing else in between.'
      : 'Main loop complete. Now connect the voltmeter across the coil: one lead to P, the other to Q.');
  }
  const coil = loop.find(p => p.id === 'coil');
  const amm = loop.find(p => p.id === 'amm');
  const high = coil?.forward ? 'C1' : 'C2';
  return { ok: true, msg: '', ammSign: amm?.forward ? 1 : -1, voltSign: same('V+', high) ? 1 : -1, rheoFromA: rEnd === 'RA' };
}

function solve(E: number, rh: number, R0: number): { I: number; V: number; R: number } {
  let R = R0, I = 0;
  for (let k = 0; k < 6; k++) {
    const Rp = (R * R_VM) / (R + R_VM);
    I = E / (R_INT + R_KEY + R_LEADS + rh + R_AMM + Rp);
    R = R0 * (1 + HEAT * I * I);
  }
  const Rp = (R * R_VM) / (R + R_VM);
  return { I, V: I * Rp, R };
}

/* ── Apparatus drawings ───────────────────────────────────────────────────── */

const Eliminator: React.FC<{ volts: number; onSelect: (v: number) => void; on: boolean }> = ({ volts, onSelect, on }) => (
  <g>
    <rect x={30} y={322} width={165} height={118} rx={8} fill="#E5E7EB" stroke="#6B7280" filter="url(#lk-shadow)" />
    <text x={106} y={342} textAnchor="middle" fontSize={11} fontWeight={700} fill={LAB_COLORS.navy}>Battery eliminator</text>
    <circle cx={48} cy={360} r={4} fill={on ? '#22C55E' : '#9CA3AF'} />
    <text x={58} y={363} fontSize={8} fill={LAB_COLORS.muted}>DC out</text>
    {SUPPLIES.map((v, i) => (
      <g key={v} role="button" tabIndex={0} aria-pressed={volts === v} aria-label={`Select ${v} volt output`} className="lab-draggable"
        style={{ cursor: 'pointer', outline: 'none' }} onClick={() => onSelect(v)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(v); } }}>
        <rect x={44 + i * 38} y={380} width={32} height={22} rx={5} fill={volts === v ? '#0F766E' : '#FFFFFF'} stroke="#6B7280" />
        <text x={60 + i * 38} y={395} textAnchor="middle" fontSize={10} fontWeight={700} fill={volts === v ? '#FFFFFF' : LAB_COLORS.navy}>{v} V</text>
      </g>
    ))}
    <text x={106} y={424} textAnchor="middle" fontSize={8} fill={LAB_COLORS.muted}>output selector</text>
  </g>
);

const Rheostat: React.FC<{ pos: number; onPos: (p: number) => void; svgRef: React.RefObject<SVGSVGElement | null>; disabled: boolean }> = ({ pos, onPos, svgRef, disabled }) => {
  const toSvg = useSvgPoint(svgRef);
  const [drag, setDrag] = useState(false);
  const sx = RH.x0 + pos * (RH.x1 - RH.x0);
  const setFrom = (clientX: number, clientY: number) => {
    const p = toSvg(clientX, clientY);
    onPos(Math.max(0, Math.min(1, (p.x - RH.x0) / (RH.x1 - RH.x0))));
  };
  return (
    <g>
      <rect x={336} y={368} width={24} height={72} rx={3} fill="#374151" filter="url(#lk-shadow)" />
      <rect x={572} y={368} width={24} height={72} rx={3} fill="#374151" filter="url(#lk-shadow)" />
      <rect x={360} y={378} width={212} height={30} rx={14} fill="#F5F5F4" stroke="#A8A29E" />
      {Array.from({ length: 52 }, (_, i) => <line key={i} x1={363 + i * 4} x2={363 + i * 4} y1={379} y2={407} stroke="#B45309" strokeWidth={1.4} />)}
      <rect x={340} y={356} width={266} height={6} rx={2} fill="url(#lk-metal)" stroke="#6B7280" strokeWidth={0.6} />
      <g role="slider" tabIndex={disabled ? -1 : 0} aria-label="Rheostat sliding contact" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pos * 100)}
        className="lab-draggable" style={{ cursor: disabled ? 'not-allowed' : drag ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none' }}
        onPointerDown={e => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); }}
        onPointerMove={e => { if (drag) setFrom(e.clientX, e.clientY); }}
        onPointerUp={e => { setDrag(false); if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
        onPointerCancel={() => setDrag(false)} onLostPointerCapture={() => setDrag(false)}
        onKeyDown={e => {
          if (disabled) return;
          const d = e.key === 'ArrowRight' ? 0.01 : e.key === 'ArrowLeft' ? -0.01 : 0;
          if (d) { e.preventDefault(); onPos(Math.max(0, Math.min(1, pos + d * (e.shiftKey ? 5 : 1)))); }
        }}>
        <rect x={sx - 18} y={340} width={36} height={44} fill="transparent" />
        <rect x={sx - 11} y={350} width={22} height={18} rx={3} fill="#1F2937" />
        <path d={`M${sx - 3} 368 L${sx} 379 L${sx + 3} 368`} fill="#D4A017" />
        <rect x={sx - 4} y={342} width={8} height={8} rx={2} fill="#4B5563" />
      </g>
      <text x={466} y={458} textAnchor="middle" fontSize={10} fontWeight={700} fill="#FDE68A">Rheostat 0–{RH_MAX} Ω · drag the slider</text>
    </g>
  );
};

const CoilBoard: React.FC<{ id: string }> = ({ id }) => (
  <g>
    <rect x={715} y={410} width={170} height={30} rx={3} fill="url(#lk-wood)" stroke="#8B6F4E" filter="url(#lk-shadow)" />
    <path d={`M740 418 ${Array.from({ length: 12 }, () => 'q4 -14 8 0 t1 0').join(' ')} L868 418`} fill="none" stroke="#B45309" strokeWidth={1.8} />
    <text x={800} y={458} textAnchor="middle" fontSize={10} fontWeight={700} fill="#FDE68A">Resistance coil {id}</text>
  </g>
);

/* ── Main component ───────────────────────────────────────────────────────── */

interface Row { V: number; I: number }

export default function OhmsLawLab() {
  const svgRef = useRef<SVGSVGElement>(null);
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const rnd = useMemo(() => seeded(seed), [seed]);
  const spec = useMemo(() => {
    const pick = (opts: number[]) => opts[Math.floor(rnd() * opts.length)];
    const coil = COILS[Math.floor(rnd() * COILS.length)];
    return { coil, R0: coil.nominal * (1 + (rnd() - 0.5) * 0.02), Escale: 1 + (rnd() - 0.5) * 0.03, zA: pick([-1, -0.5, 0.5, 1]), zV: pick([-0.5, 0, 0.5]) };
  }, [rnd]);
  const kit = useAssembly(ITEM_IDS);
  const wiring = useWiring();
  const [keyClosed, setKeyClosed] = useState(false);
  const [volts, setVolts] = useState<number>(4);
  const [pos, setPos] = useState(1);
  const [zA, setZA] = useState<number | null>(null);
  const [zV, setZV] = useState<number | null>(null);
  const [entry, setEntry] = useState<[string, string]>(['', '']);
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState('');

  const zeroA = zA ?? spec.zA, zeroV = zV ?? spec.zV;
  const circuit = analyse(wiring.wires, wiring.find);
  const ready = kit.done && circuit.ok;
  const rh = (circuit.rheoFromA ? pos : 1 - pos) * RH_MAX;
  const live = ready && keyClosed ? solve(volts * spec.Escale, rh, spec.R0) : { I: 0, V: 0, R: spec.R0 };
  const shownI = circuit.ammSign * live.I + zeroA * divValue(AMM);
  const shownV = circuit.voltSign * live.V + zeroV * divValue(VOLT);
  const over = shownI > AMM.range * 1.02 || shownV > VOLT.range * 1.02;
  const reversed = keyClosed && ready && (circuit.ammSign < 0 || circuit.voltSign < 0);

  const toggleKey = () => {
    if (!kit.done) { setMsg('Set up all the apparatus first.'); return; }
    if (!circuit.ok) { setMsg(circuit.msg); return; }
    setKeyClosed(k => !k);
    setMsg(keyClosed ? 'Key opened — no current flows. Open the key between readings so the coil does not heat up.' : '');
  };
  const adjustZero = (meter: 'A' | 'V', d: number) => {
    if (keyClosed) { setMsg('Adjust a meter’s zero only with the key open (no current).'); return; }
    if (meter === 'A') setZA(Math.round((zeroA + d) * 4) / 4); else setZV(Math.round((zeroV + d) * 4) / 4);
  };

  const record = () => {
    const V = Number(entry[0]), I = Number(entry[1]);
    if (!keyClosed || !ready) { setMsg('Close the key so current flows, then read the meters.'); return; }
    if (reversed) { setMsg('A needle is deflecting backwards — open the key and swap the leads of that meter (+ must go towards the eliminator’s + side).'); return; }
    if (over) { setMsg('A meter is over-range. Increase the rheostat resistance (or choose a lower supply voltage).'); return; }
    if (entry[0].trim() === '' || entry[1].trim() === '' || Number.isNaN(V) || Number.isNaN(I)) { setMsg('Type both meter readings: V in volts and I in amperes.'); return; }
    const tolV = divValue(VOLT) / 2 + 1e-6, tolI = divValue(AMM) / 2 + 1e-6;
    if (Math.abs(V - shownV) > tolV) { setMsg(`Look at the voltmeter again — 1 small division = ${divValue(VOLT)} V. Read to the nearest division (use the magnifier).`); return; }
    if (Math.abs(I - shownI) > tolI) { setMsg(`Look at the ammeter again — 1 small division = ${divValue(AMM)} A. Read to the nearest division (use the magnifier).`); return; }
    if (rows.some(r => Math.abs(r.I - I) < divValue(AMM) * 0.99)) { setMsg('You already have a reading at this current. Move the rheostat slider to get a different current.'); return; }
    setRows(r => [...r, { V, I }]);
    setEntry(['', '']);
    setMsg(`Reading ${rows.length + 1} recorded. Open the key, move the rheostat slider, and repeat.`);
  };

  const reset = () => {
    kit.reset(); wiring.clear(); setKeyClosed(false); setPos(1); setZA(null); setZV(null);
    setRows([]); setEntry(['', '']); setMsg(''); setSeed(s => s + 7919);
  };

  /* Results from the student's own readings: slope of V–I graph. */
  const pts = rows.map(r => ({ x: r.I, y: r.V }));
  const fit = rows.length >= 2 ? fitLine(pts) : null;
  const meanR = rows.length ? rows.reduce((a, r) => a + r.V / r.I, 0) / rows.length : 0;
  const done = rows.length >= MIN_READINGS && fit !== null;
  const err = fit ? (Math.abs(fit.b - spec.coil.nominal) / spec.coil.nominal) * 100 : 0;
  const zeroed = zeroA === 0 && zeroV === 0;

  const step = !kit.done ? 0 : !circuit.ok ? 1 : !zeroed && rows.length === 0 && !keyClosed ? 2 : !keyClosed && rows.length === 0 ? 3
    : rows.length === 0 ? 4 : !done ? 5 : 7;

  const hint = !kit.done
    ? `Set up: drag each piece of apparatus from the shelf to its outlined place on the table (${kit.count}/${kit.total}).`
    : !circuit.ok ? 'Wire the circuit: click a terminal, then another. The “Circuit check” box on the right says what is still missing.'
      : !zeroed && rows.length === 0 && !keyClosed
        ? 'Before closing the key, check each meter needle sits exactly on 0. If not, turn its zero-adjust screw (↺ ↻ under the dial).'
        : !keyClosed
          ? (rows.length ? 'Move the rheostat slider to a new position, then insert the plug in the key.' : 'Start with the rheostat slider at maximum resistance, then click the plug to insert it into the key.')
          : over ? 'A needle is past full scale! Pull out the plug and increase the rheostat resistance.'
            : reversed ? 'A needle kicked backwards: that meter’s + and − leads are swapped. Open the key and rewire it.'
              : done ? 'Enough readings. Read R from the slope of your V–I graph below.'
                : 'Read the voltmeter and ammeter (magnifier in the side panel), type both values and press “Record reading”.';

  const terms = TERMINALS.map(t => ({ ...t, hidden: !kit.placed[t.item] }));

  return (
    <LabShell
      title="Ohm’s Law — V–I Characteristic of a Coil"
      subtitle="Set up the apparatus, wire the circuit yourself, then vary the current with the rheostat, read the meters and find R from the slope of the V–I graph."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={step}
      hint={hint}
      onReset={reset}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Ohm's law bench: eliminator, key, rheostat, ammeter, voltmeter and resistance coil">
          <LabDefs />
          <LabWall width={W} height={H} />
          {/* Meter shelf */}
          <rect x={575} y={337} width={440} height={10} rx={2} fill="url(#lk-wood)" stroke="#8B6F4E" />
          <rect x={590} y={347} width={8} height={TABLE_Y - 347} fill="#8B6F4E" />
          <rect x={998} y={347} width={8} height={TABLE_Y - 347} fill="#8B6F4E" />
          <LabTable y={TABLE_Y} width={W} height={H - TABLE_Y} />

          {kit.placed.supply && <Eliminator volts={volts} onSelect={v => { setVolts(v); if (keyClosed) setMsg('Changing the supply with the key closed gives a sudden jump in current — better to open the key first.'); }} on={keyClosed} />}
          {kit.placed.rheo && <Rheostat pos={pos} onPos={setPos} svgRef={svgRef} disabled={!ready} />}
          {kit.placed.coil && <CoilBoard id={spec.coil.id} />}
          {kit.placed.key && <PlugKey x={KEY.x} y={KEY.y} closed={keyClosed} onToggle={toggleKey} />}
          {kit.placed.ammeter && <ScaledMeter cx={AM_C.x} cy={AM_C.y} s={MS} spec={AMM} value={shownI} caption="Ammeter 0–1 A" onZeroAdjust={d => adjustZero('A', d)} />}
          {kit.placed.voltmeter && <ScaledMeter cx={VM_C.x} cy={VM_C.y} s={MS} spec={VOLT} value={shownV} caption="Voltmeter 0–5 V" onZeroAdjust={d => adjustZero('V', d)} />}

          <WiringLayer svgRef={svgRef} terminals={terms} wires={wiring.wires}
            onAdd={wiring.add} onRemove={i => { wiring.removeAt(i); setMsg('Wire removed.'); }}
            disabled={!kit.done || keyClosed} onMessage={setMsg} />
          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} extra={[{ label: 'Circuit wired correctly', done: circuit.ok }]} />}
          {kit.done && !circuit.ok && (
            <Panel title="Circuit check" icon={<Zap size={14} />}>
              <p className="text-sm" role="status" style={{ color: '#B45309' }}>{circuit.msg}</p>
            </Panel>
          )}
          <Panel title="Read the meters" icon={<Gauge size={14} />}>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <MeterLoupe spec={VOLT} value={kit.placed.voltmeter ? shownV : 0} title="Voltmeter" />
              <MeterLoupe spec={AMM} value={kit.placed.ammeter ? shownI : 0} title="Ammeter" />
            </div>
            <ReadingEntry labels={['V (volt)', 'I (ampere)']} values={entry}
              onChange={(i, v) => setEntry(e => (i === 0 ? [v, e[1]] : [e[0], v]))} onRecord={record} disabled={!ready} />
          </Panel>
          <Panel title="Circuit" icon={<Zap size={14} />}>
            <div className="grid grid-cols-2 gap-2">
              <LabButton variant={keyClosed ? 'danger' : 'primary'} onClick={toggleKey} disabled={!kit.done}>{keyClosed ? 'Open key' : 'Close key'}</LabButton>
              <LabButton onClick={() => { if (keyClosed) { setMsg('Open the key before removing wires.'); return; } wiring.clear(); }} disabled={!kit.done || wiring.wires.length === 0}>
                <Cable size={14} /> Remove wires
              </LabButton>
            </div>
            <div className="mt-3"><ReadoutGrid>
              <Readout label="Readings" value={`${rows.length}/${MIN_READINGS}`} tone={rows.length >= MIN_READINGS ? 'good' : 'default'} />
              <Readout label="R (slope)" value={fit ? fit.b.toFixed(2) : '—'} unit="Ω" tone={fit ? 'good' : 'default'} />
            </ReadoutGrid></div>
          </Panel>
          {msg && <p className="text-sm px-1" role="status" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          <div className="grid gap-4 md:grid-cols-2 items-start">
          <Panel title="V–I graph (your readings)">
            <XYGraph points={pts} xMax={1} yMax={5} xLabel="I (A)" yLabel="V (V)" fit={fit} live={keyClosed && ready ? { x: shownI, y: shownV } : null} />
          </Panel>
          {done && fit && (
            <ResultBanner title={`R = ${fit.b.toFixed(2)} Ω (slope of V–I graph)`}>
              <p>Your {rows.length} points lie on a straight line V = {fit.a.toFixed(3)} + {fit.b.toFixed(3)}·I, so V ∝ I — Ohm’s law is verified. Mean of V/I = {meanR.toFixed(2)} Ω.</p>
              <p>Rated value of coil {spec.coil.id}: {spec.coil.nominal} Ω ± 1 % → your error {err.toFixed(1)} %.
                {Math.abs(fit.a) > divValue(VOLT) ? ' The line does not pass through the origin — did you correct the meters’ zero error before starting?' : ' The line passes through the origin, as V = IR predicts.'}</p>
            </ResultBanner>
          )}
          </div>
          <ObservationTable
            columns={['S.No.', 'Voltmeter V (V)', 'Ammeter I (A)', 'R = V/I (Ω)']}
            rows={rows.map((r, i) => [i + 1, r.V.toFixed(2), r.I.toFixed(2), (r.V / r.I).toFixed(2)])}
            onClear={() => setRows([])}
            emptyText={`Close the key, read both meters and press “Record reading”. Take at least ${MIN_READINGS} readings at different currents.`}
          />
        </>
      }
    />
  );
}
