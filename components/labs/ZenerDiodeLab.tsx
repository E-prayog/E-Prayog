import React, { useMemo, useRef, useState } from 'react';
import { Gauge, Zap } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, useSvgPoint, AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, WiringLayer, useWiring,
  seriesLoop, seeded, type ShelfItem, type Terminal, type WireT,
} from '../labkit';
import { ScaledMeter, scaledPosts, MeterLoupe, ReadingEntry, divValue, type MeterSpec } from './physics/circuitKit';

/* ── Device model ─────────────────────────────────────────────────────────────
 * Silicon Zener: forward I = Is(e^{V/nVt} − 1) (knee ≈ 0.7 V); reverse: µA leakage
 * up to the knee, then a soft breakdown with dynamic resistance r_z (smooth-max).
 * The student's diode has V_Z within ±2 % of its rating.
 * Circuit: supply Vs → protective R → milliammeter (2 Ω) → diode, voltmeter
 * (1000 Ω/V) across the diode. The milliammeter also carries the voltmeter current
 * (V/Rv) — the usual loading error, visible on the 1 V range near the knee.
 * Meters: mA 0–50, 50 div (1 mA/div); voltmeter 0–1 V (0.02 V/div) or 0–10 V (0.2 V/div).
 */

type Bias = 'reverse' | 'forward';
type ZenerId = 'z51' | 'z62';
interface ZenerInfo { id: ZenerId; part: string; nominal: number; rz: number }

const ZENERS: Record<ZenerId, ZenerInfo> = {
  z51: { id: 'z51', part: '1N4733A', nominal: 5.1, rz: 7 },
  z62: { id: 'z62', part: '1N4735A', nominal: 6.2, rz: 5 },
};
const SUPPLY_MAX = 15, IS = 1e-9, N_VT = 0.052, LEAK = 2e-6, KNEE = 0.06, R_MA = 2, OHM_PER_V = 1000;
const RESISTORS = [220, 470] as const;
const MA: MeterSpec = { symbol: 'mA', range: 50, divisions: 50, labelEvery: 10 };
const V10: MeterSpec = { symbol: 'V', range: 10, divisions: 50, labelEvery: 10 };
const V1: MeterSpec = { symbol: 'V', range: 1, divisions: 50, labelEvery: 10 };
const STEPS = ['Set up apparatus', 'Wire the circuit', 'Raise supply in steps', 'Read V and mA', 'Record ≥ 8 reverse', 'Rewire: forward bias', 'Find V_Z and knee'];

function diodeCurrent(v: number, bias: Bias, vz: number, rz: number): number {
  if (bias === 'forward') return IS * (Math.exp(v / N_VT) - 1);
  return LEAK * (v / vz) + (KNEE / rz) * Math.log1p(Math.exp((v - vz) / KNEE));
}

/** Solve Vs = V + (I_d(V) + V/Rv)·(R + R_mA) by bisection. Returns diode V (V) and meter current (mA). */
function operatingPoint(vs: number, r: number, rv: number, bias: Bias, vz: number, rz: number): { v: number; i: number } {
  let lo = 0, hi = vs;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (mid + (diodeCurrent(mid, bias, vz, rz) + mid / rv) * (r + R_MA) > vs) hi = mid; else lo = mid;
  }
  return { v: lo, i: (diodeCurrent(lo, bias, vz, rz) + lo / rv) * 1000 };
}

/* ── Bench geometry ───────────────────────────────────────────────────────── */

const W = 1020, H = 620, TABLE_Y = 440;
const SHELF = { x: 16, y: H - 98, w: W - 32, h: 88 };
const MS = 1.55, AM_C = { x: 685, y: 250 }, VM_C = { x: 905, y: 250 };
const KNOB = { x: 108, y: 394, r: 26 };
const amPost = scaledPosts(AM_C.x, AM_C.y, MS), vmPost = scaledPosts(VM_C.x, VM_C.y, MS);

const TERMINALS: (Terminal & { item: string })[] = [
  { id: 'S+', x: 196, y: 330, polarity: '+', label: '+', item: 'supply' },
  { id: 'S-', x: 196, y: 414, polarity: '-', label: '−', item: 'supply' },
  { id: 'R1', x: 262, y: 424, label: 'R', item: 'res' },
  { id: 'R2', x: 368, y: 424, label: 'R', item: 'res' },
  { id: 'DA', x: 432, y: 420, label: 'p (A)', item: 'zener' },
  { id: 'DK', x: 548, y: 420, label: 'n (K)', item: 'zener' },
  { id: 'A+', ...amPost.plus, polarity: '+', item: 'ma' },
  { id: 'A-', ...amPost.minus, polarity: '-', item: 'ma' },
  { id: 'V+', ...vmPost.plus, polarity: '+', item: 'volt' },
  { id: 'V-', ...vmPost.minus, polarity: '-', item: 'volt' },
];

const meterIcon = (sym: string) => (
  <g><rect x={-22} y={-18} width={44} height={36} rx={5} fill="#1F2937" /><text y={5} textAnchor="middle" fontSize={sym.length > 1 ? 11 : 14} fontWeight={800} fill="#FFFBEB">{sym}</text></g>
);
const ITEMS: ShelfItem[] = [
  { id: 'supply', name: 'DC supply 0–15 V', slot: { x: 24, y: 276, w: 192, h: 166 },
    icon: <g><rect x={-26} y={-20} width={52} height={40} rx={4} fill="#E2E8F0" stroke="#64748B" /><rect x={-18} y={-14} width={26} height={10} fill="#0B1F33" /><circle cx={-6} cy={9} r={7} fill="#243B53" /></g>,
    hint: 'The DC power supply goes at the left end of the table.' },
  { id: 'res', name: 'Series resistor', slot: { x: 244, y: 404, w: 142, h: 38 },
    icon: <g><rect x={-24} y={-6} width={48} height={12} rx={5} fill="#E9D8C4" stroke="#8B6F4E" /><rect x={-12} y={-6} width={4} height={12} fill="#DC2626" /><rect x={-4} y={-6} width={4} height={12} fill="#DC2626" /></g>,
    hint: 'The protective resistor board sits on the table between the supply and the diode.' },
  { id: 'zener', name: 'Zener diode', slot: { x: 414, y: 398, w: 152, h: 44 },
    icon: <g><rect x={-26} y={4} width={52} height={10} fill="#C08457" /><rect x={-10} y={-6} width={20} height={10} rx={3} fill="#F97316" /><rect x={5} y={-6} width={3} height={10} fill="#111827" /></g>,
    hint: 'Put the Zener diode mount on the table, right of the resistor.' },
  { id: 'ma', name: 'Milliammeter', slot: { x: 580, y: 158, w: 212, h: 182 }, icon: meterIcon('mA'),
    hint: 'Stand the milliammeter on the meter shelf (left position).' },
  { id: 'volt', name: 'Voltmeter', slot: { x: 800, y: 158, w: 212, h: 182 }, icon: meterIcon('V'),
    hint: 'Stand the voltmeter on the meter shelf (right position).' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Circuit checking ─────────────────────────────────────────────────────── */

interface Analysis { ok: boolean; msg: string; bias: Bias; ammSign: number; voltSign: number }

function analyse(wires: WireT[], find: (t: string) => string): Analysis {
  const fail = (msg: string): Analysis => ({ ok: false, msg, bias: 'reverse', ammSign: 1, voltSign: 1 });
  const same = (a: string, b: string) => find(a) === find(b);
  const wired = (t: string) => wires.some(w => w[0] === t || w[1] === t);
  if (wires.length === 0) return fail('Wire the circuit (click a terminal, then another): supply + → resistor → milliammeter (+ → −) → diode → supply −. Then the voltmeter across the diode. For reverse bias the diode’s n-side (cathode, K) must face the + side.');
  if (same('S+', 'S-')) return fail('Short circuit across the supply! Remove the wire joining + and −.');
  if ((same('S+', 'A+') && same('S-', 'A-')) || (same('S+', 'A-') && same('S-', 'A+')))
    return fail('The milliammeter is connected straight across the supply — that would burn it out. It must be in series.');
  if (same('DA', 'DK')) return fail('The diode is shorted by a wire. Remove it.');
  if (same('R1', 'R2')) return fail('The protective resistor is shorted. Without it nothing limits the current once the Zener breaks down.');
  if ((same('A+', 'DA') && same('A-', 'DK')) || (same('A+', 'DK') && same('A-', 'DA')))
    return fail('The milliammeter is in parallel with the diode. It must be in series so it carries the diode current.');

  const noR = seriesLoop(find, [{ id: 's', a: 'S-', b: 'S+' }, { id: 'a', a: 'A+', b: 'A-' }, { id: 'd', a: 'DA', b: 'DK' }]);
  if (noR) return fail('Never connect the Zener straight to the supply — put the protective resistor in series, or the diode overheats at breakdown.');
  const loop = seriesLoop(find, [
    { id: 'supply', a: 'S-', b: 'S+' }, { id: 'res', a: 'R1', b: 'R2' }, { id: 'ma', a: 'A+', b: 'A-' }, { id: 'diode', a: 'DA', b: 'DK' },
  ]);
  if (!loop) {
    const loose = ['S+', 'S-', 'R1', 'R2', 'A+', 'A-', 'DA', 'DK'].filter(t => !wired(t));
    return fail(loose.length
      ? `The series loop is not closed — ${loose.join(', ')} still need${loose.length > 1 ? '' : 's'} a wire.`
      : 'The wires do not form one loop. Follow it: supply + → resistor → milliammeter → diode → supply −; each junction joins exactly two of these.');
  }
  const across = (same('V+', 'DA') && same('V-', 'DK')) || (same('V+', 'DK') && same('V-', 'DA'));
  if (!across) {
    return fail(wired('V+') || wired('V-')
      ? 'Connect the voltmeter directly across the diode’s two terminals (A and K) — not across the resistor or the meter.'
      : 'Series loop complete. Now connect the voltmeter across the diode.');
  }
  const d = loop.find(p => p.id === 'diode'), a = loop.find(p => p.id === 'ma');
  const bias: Bias = d?.forward ? 'forward' : 'reverse';
  const high = bias === 'forward' ? 'DA' : 'DK';
  return { ok: true, msg: '', bias, ammSign: a?.forward ? 1 : -1, voltSign: same('V+', high) ? 1 : -1 };
}

/* ── Apparatus drawings ───────────────────────────────────────────────────── */

interface SupplyProps { volts: number; onSet: (v: number) => void; svgRef: React.RefObject<SVGSVGElement | null>; disabled: boolean }

/** DC power supply with a drag-to-rotate voltage knob (270° travel). */
function Supply({ volts, onSet, svgRef, disabled }: SupplyProps) {
  const toSvg = useSvgPoint(svgRef);
  const drag = useRef<number | null>(null);
  const angle = -135 + (volts / SUPPLY_MAX) * 270;
  const angleAt = (cx: number, cy: number) => {
    const p = toSvg(cx, cy);
    return (Math.atan2(p.x - KNOB.x, -(p.y - KNOB.y)) * 180) / Math.PI;
  };
  const setFromAngle = (a: number) => onSet(Math.round(((Math.max(-135, Math.min(135, a)) + 135) / 270) * SUPPLY_MAX * 20) / 20);
  return (
    <g>
      <rect x={30} y={282} width={180} height={158} rx={10} fill="#E2E8F0" stroke="#64748B" filter="url(#lk-shadow)" />
      <text x={112} y={300} textAnchor="middle" fontSize={10.5} fontWeight={700} fill={LAB_COLORS.navy}>DC Power Supply 0–15 V</text>
      <rect x={58} y={308} width={100} height={30} rx={4} fill="#0B1F33" />
      <text x={108} y={330} textAnchor="middle" fontSize={17} fontFamily="monospace" fill="#5EEAD4">{volts.toFixed(1)} V</text>
      {Array.from({ length: 16 }).map((_, k) => {
        const a = ((-135 + k * 18) * Math.PI) / 180;
        return <line key={k} x1={KNOB.x + 31 * Math.sin(a)} y1={KNOB.y - 31 * Math.cos(a)} x2={KNOB.x + 36 * Math.sin(a)} y2={KNOB.y - 36 * Math.cos(a)} stroke="#334E68" strokeWidth={k % 5 === 0 ? 1.6 : 0.8} />;
      })}
      <g role="slider" tabIndex={disabled ? -1 : 0} aria-label="Supply voltage knob" aria-valuemin={0} aria-valuemax={SUPPLY_MAX} aria-valuenow={volts}
        aria-valuetext={`${volts.toFixed(2)} volts`} style={{ cursor: disabled ? 'not-allowed' : 'grab', touchAction: 'none', outline: 'none' }} className="lab-draggable"
        onPointerDown={e => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = angleAt(e.clientX, e.clientY) - angle; }}
        onPointerMove={e => {
          if (drag.current === null) return;
          let a = angleAt(e.clientX, e.clientY) - drag.current;
          if (a - angle > 180) a -= 360;
          if (angle - a > 180) a += 360;
          if (Math.abs(a - angle) < 90) setFromAngle(a);
        }}
        onPointerUp={e => { drag.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
        onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={e => {
          if (disabled) return;
          const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 0.05 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -0.05
            : e.key === 'PageUp' ? 1 : e.key === 'PageDown' ? -1 : e.key === 'Home' ? -SUPPLY_MAX : 0;
          if (d !== 0) { e.preventDefault(); onSet(Math.round(Math.max(0, Math.min(SUPPLY_MAX, volts + d)) * 20) / 20); }
        }}>
        <circle cx={KNOB.x} cy={KNOB.y} r={KNOB.r} fill="#243B53" stroke="#102A43" strokeWidth={2} />
        <g transform={`rotate(${angle} ${KNOB.x} ${KNOB.y})`}>
          <rect x={KNOB.x - 3} y={KNOB.y - KNOB.r + 3} width={6} height={13} rx={3} fill="#F8FAFC" />
        </g>
      </g>
      <text x={176} y={334} textAnchor="end" fontSize={10} fontWeight={700} fill="#DC2626">+</text>
      <text x={176} y={418} textAnchor="end" fontSize={10} fontWeight={700} fill="#111827">−</text>
    </g>
  );
}

const ResistorBoard: React.FC<{ r: number }> = ({ r }) => {
  const bands = r === 220 ? ['#DC2626', '#DC2626', '#92400E', '#CA8A04'] : ['#CA8A04', '#7C3AED', '#92400E', '#CA8A04'];
  return (
    <g>
      <rect x={250} y={418} width={130} height={22} rx={3} fill="url(#lk-wood)" stroke="#8B6F4E" filter="url(#lk-shadow)" />
      <line x1={262} x2={368} y1={424} y2={424} stroke="#9CA3AF" strokeWidth={1.5} />
      <rect x={290} y={416} width={50} height={16} rx={7} fill="#E9D8C4" stroke="#8B6F4E" />
      {bands.map((c, k) => <rect key={k} x={298 + k * 9} y={416} width={4} height={16} fill={c} />)}
      <text x={315} y={456} textAnchor="middle" fontSize={10} fontWeight={700} fill="#FDE68A">R = {r} Ω</text>
    </g>
  );
};

const ZenerMount: React.FC<{ part: string; nominal: number }> = ({ part, nominal }) => (
  <g>
    <rect x={420} y={412} width={140} height={28} rx={3} fill="url(#lk-wood)" stroke="#8B6F4E" filter="url(#lk-shadow)" />
    <line x1={432} x2={548} y1={420} y2={420} stroke="#9CA3AF" strokeWidth={1.5} />
    <rect x={472} y={413} width={36} height={14} rx={5} fill="#FB923C" fillOpacity={0.85} stroke="#9A3412" />
    <rect x={500} y={413} width={5} height={14} fill="#111827" />
    <text x={490} y={456} textAnchor="middle" fontSize={10} fontWeight={700} fill="#FDE68A">Zener {part} ({nominal} V) · band = K</text>
  </g>
);

/* ── Graph ────────────────────────────────────────────────────────────────── */

interface Row { bias: Bias; supply: number; v: number; i: number }

function IVGraph({ rows, live, vzNom }: { rows: Row[]; live: Row | null; vzNom: number }) {
  const gw = 360, gh = 240, ox = 250, oy = 120, vrMax = Math.ceil(vzNom + 2);
  const px = (r: Row) => (r.bias === 'forward' ? ox + (r.v / 1.2) * (gw - ox - 10) : ox - (r.v / vrMax) * (ox - 20));
  const py = (r: Row) => (r.bias === 'forward' ? oy - (Math.min(r.i, 55) / 55) * (oy - 10) : oy + (Math.min(r.i, 55) / 55) * (oy - 10));
  const line = (b: Bias) => rows.filter(r => r.bias === b).sort((a, c) => a.v - c.v).map((r, k) => `${k ? 'L' : 'M'}${px(r)} ${py(r)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${gw} ${gh}`} className="w-full h-auto" role="img" aria-label="Zener diode V–I characteristic from recorded readings">
      <line x1={10} x2={gw - 4} y1={oy} y2={oy} stroke={LAB_COLORS.navy} />
      <line x1={ox} x2={ox} y1={6} y2={gh - 6} stroke={LAB_COLORS.navy} />
      {Array.from({ length: vrMax }).map((_, k) => (
        <g key={k}>
          <line x1={ox - ((k + 1) / vrMax) * (ox - 20)} x2={ox - ((k + 1) / vrMax) * (ox - 20)} y1={oy - 3} y2={oy + 3} stroke={LAB_COLORS.navy} />
          {(k + 1) % 2 === 0 && <text x={ox - ((k + 1) / vrMax) * (ox - 20)} y={oy - 6} fontSize={8} textAnchor="middle" fill={LAB_COLORS.muted}>{k + 1}</text>}
        </g>
      ))}
      {[0.4, 0.8, 1.2].map(v => (
        <text key={v} x={ox + (v / 1.2) * (gw - ox - 10)} y={oy - 6} fontSize={8} textAnchor="middle" fill={LAB_COLORS.muted}>{v}</text>
      ))}
      {[10, 20, 30, 40, 50].map(m => (
        <g key={m}>
          <text x={ox + 4} y={oy - (m / 55) * (oy - 10) + 3} fontSize={8} fill={LAB_COLORS.muted}>{m}</text>
          <text x={ox + 4} y={oy + (m / 55) * (oy - 10) + 3} fontSize={8} fill={LAB_COLORS.muted}>{m}</text>
        </g>
      ))}
      <text x={gw - 6} y={oy + 12} fontSize={9} textAnchor="end" fill={LAB_COLORS.navy}>V_F (V)</text>
      <text x={14} y={oy + 12} fontSize={9} fill={LAB_COLORS.navy}>V_R (V)</text>
      <text x={ox - 4} y={14} fontSize={9} textAnchor="end" fill={LAB_COLORS.navy}>I_F (mA)</text>
      <text x={ox - 4} y={gh - 6} fontSize={9} textAnchor="end" fill={LAB_COLORS.navy}>I_R (mA)</text>
      <path d={line('reverse')} fill="none" stroke={LAB_COLORS.blue} strokeWidth={1.5} />
      <path d={line('forward')} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={1.5} />
      {rows.map((r, k) => <circle key={k} cx={px(r)} cy={py(r)} r={3} fill={r.bias === 'forward' ? LAB_COLORS.emerald : LAB_COLORS.blue} />)}
      {live && <circle cx={px(live)} cy={py(live)} r={5} fill="none" stroke={LAB_COLORS.amber} strokeWidth={2} />}
    </svg>
  );
}

/** Fit V = a + b·I through points with I ≥ minI; returns the I = 0 intercept (the knee / breakdown voltage). */
function kneeFromRows(rows: Row[], minI: number): { v0: number; r: number; n: number } | null {
  const pts = rows.filter(r => r.i >= minI);
  if (pts.length < 2) return null;
  const mi = pts.reduce((a, r) => a + r.i, 0) / pts.length, mv = pts.reduce((a, r) => a + r.v, 0) / pts.length;
  const sii = pts.reduce((a, r) => a + (r.i - mi) ** 2, 0);
  if (sii === 0) return null;
  const b = pts.reduce((a, r) => a + (r.i - mi) * (r.v - mv), 0) / sii;
  return { v0: mv - b * mi, r: b * 1000, n: pts.length };
}

/* ── Main component ───────────────────────────────────────────────────────── */

const ZenerDiodeLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const rnd = useMemo(() => seeded(seed), [seed]);
  const [zid, setZid] = useState<ZenerId>('z51');
  const tol = useMemo(() => 1 + (rnd() - 0.5) * 0.04, [rnd]);
  const zeroInit = useMemo(() => [-0.5, 0.5, 0][Math.floor(rnd() * 3)], [rnd]);
  const kit = useAssembly(ITEM_IDS);
  const wiring = useWiring();
  const [res, setRes] = useState<number>(220);
  const [vRange, setVRange] = useState<1 | 10>(10);
  const [supply, setSupply] = useState(0);
  const [zA, setZA] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [entry, setEntry] = useState<[string, string]>(['', '']);
  const [msg, setMsg] = useState('');

  const z = ZENERS[zid];
  const vz = z.nominal * tol;
  const zeroA = zA ?? zeroInit;
  const circuit = analyse(wiring.wires, wiring.find);
  const ready = kit.done && circuit.ok;
  const bias = circuit.bias;
  const vSpec = vRange === 10 ? V10 : V1;
  const op = ready ? operatingPoint(supply, res, OHM_PER_V * vRange, bias, vz, z.rz) : { v: 0, i: 0 };
  const shownI = circuit.ammSign * op.i + zeroA * divValue(MA);
  const shownV = circuit.voltSign * op.v;
  const overRange = shownV > vRange * 1.02 || shownI > MA.range * 1.02;
  const reversed = ready && supply > 0.2 && (circuit.ammSign < 0 || circuit.voltSign < 0) && (op.i > 0.5 || op.v > 0.05);

  const setSupplySafe = (v: number) => {
    if (!ready) { setMsg(kit.done ? circuit.msg : 'Set up the apparatus first.'); return; }
    setSupply(v);
  };
  const reset = (id: ZenerId = zid) => {
    setZid(id); setSeed(s => s + 7919); setSupply(0); setRows([]); setEntry(['', '']); setMsg(''); setVRange(10); setZA(null);
  };
  const adjustZero = (d: number) => {
    if (supply > 0) { setMsg('Set the supply to 0 V before adjusting the meter zero.'); return; }
    setZA(Math.round((zeroA + d) * 4) / 4);
  };

  const record = () => {
    const v = Number(entry[0]), i = Number(entry[1]);
    if (!ready) { setMsg(circuit.msg || 'Finish the set-up first.'); return; }
    if (reversed) { setMsg('A needle is deflecting backwards — turn the supply to 0 and swap that meter’s leads.'); return; }
    if (overRange) { setMsg('A meter is over-range. Turn the supply down (or switch the voltmeter to the 10 V range).'); return; }
    if (entry[0].trim() === '' || entry[1].trim() === '' || Number.isNaN(v) || Number.isNaN(i)) { setMsg('Type both readings: V in volts and I in mA.'); return; }
    if (Math.abs(v - shownV) > divValue(vSpec) / 2 + 1e-6) { setMsg(`Voltmeter reading is off. On the ${vRange} V range 1 small division = ${divValue(vSpec)} V — use the magnifier.`); return; }
    if (Math.abs(i - shownI) > divValue(MA) / 2 + 1e-6) { setMsg('Milliammeter reading is off. 1 small division = 1 mA — read to the nearest division.'); return; }
    if (rows.some(r => r.bias === bias && Math.abs(r.supply - supply) < 0.025)) { setMsg('You already recorded at this supply setting. Turn the knob to a new voltage.'); return; }
    setRows(r => [...r, { bias, supply, v, i }]);
    setEntry(['', '']);
    setMsg(`Reading ${rows.length + 1} recorded (${bias} bias).`);
  };

  const rev = rows.filter(r => r.bias === 'reverse'), fwd = rows.filter(r => r.bias === 'forward');
  const brk = rev.length >= 8 ? kneeFromRows(rev, 3) : null;
  const knee = fwd.length >= 4 ? kneeFromRows(fwd, 5) : null;
  const errZ = brk ? (Math.abs(brk.v0 - z.nominal) / z.nominal) * 100 : 0;

  const step = !kit.done ? 0 : !circuit.ok ? 1 : rows.length === 0 && supply === 0 ? 2 : rows.length === 0 ? 3
    : !brk ? 4 : !knee ? 5 : 7;

  const hint = !kit.done
    ? `Set up: drag each piece of apparatus from the shelf to its outlined place (${kit.count}/${kit.total}).`
    : !circuit.ok ? 'Wire the circuit: click a terminal, then another. The “Circuit check” box on the right says what is still missing.'
      : overRange ? 'A needle is past full scale! Turn the supply knob down (or switch the voltmeter to the 10 V range).'
        : reversed ? 'A needle kicked backwards — that meter is wired the wrong way round. Turn the supply to 0 and swap its leads.'
          : supply === 0 && rows.length === 0
            ? (zeroA !== 0 ? 'First check the milliammeter: its needle is not on zero. Turn its zero screw (↺ ↻), then raise the supply.' : `Diode in ${bias} bias through ${res} Ω. Drag the supply knob clockwise (or focus it and press ↑) to apply voltage.`)
            : rev.length >= 8 && !brk && bias === 'reverse'
              ? 'You have 8+ reverse readings, but fewer than 2 are past breakdown (I ≥ 3 mA). Raise the supply further and record a few readings in the steep part of the curve.'
            : fwd.length >= 4 && !knee && bias === 'forward'
              ? 'You have 4+ forward readings, but fewer than 2 are above 5 mA. Raise the supply a little more and record readings in the steep part to find the knee.'
            : brk && bias === 'reverse' && !knee
              ? 'Reverse characteristic done. Turn the supply to 0 V and rewire the diode the other way round (forward bias), use the 1 V voltmeter range.'
              : bias === 'reverse' && op.i < 1
                ? 'Current is still ~0 (only µA leakage) — keep raising the supply in ~0.5 V steps; take small steps once the current starts to rise.'
                : 'Read the voltmeter (V across the diode) and the milliammeter, type both and press “Record reading”. Then change the supply.';

  const terms = TERMINALS.map(t => ({ ...t, hidden: !kit.placed[t.item] }));

  return (
    <LabShell
      title="Zener Diode — V–I Characteristic"
      subtitle="Set up and wire the circuit yourself, raise the supply step by step, read the analogue meters, and find the breakdown voltage from your I–V curve."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={step}
      hint={hint}
      onReset={() => { kit.reset(); wiring.clear(); reset(); }}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Zener diode bench: DC supply, series resistor, Zener diode, milliammeter and voltmeter">
          <LabDefs />
          <LabWall width={W} height={H} />
          <rect x={575} y={337} width={440} height={10} rx={2} fill="url(#lk-wood)" stroke="#8B6F4E" />
          <rect x={590} y={347} width={8} height={TABLE_Y - 347} fill="#8B6F4E" />
          <rect x={998} y={347} width={8} height={TABLE_Y - 347} fill="#8B6F4E" />
          <LabTable y={TABLE_Y} width={W} height={H - TABLE_Y} />

          {kit.placed.supply && <Supply volts={supply} onSet={setSupplySafe} svgRef={svgRef} disabled={!ready} />}
          {kit.placed.res && <ResistorBoard r={res} />}
          {kit.placed.zener && <ZenerMount part={z.part} nominal={z.nominal} />}
          {kit.placed.ma && <ScaledMeter cx={AM_C.x} cy={AM_C.y} s={MS} spec={MA} value={shownI} caption="Milliammeter 0–50 mA" onZeroAdjust={adjustZero} />}
          {kit.placed.volt && <ScaledMeter cx={VM_C.x} cy={VM_C.y} s={MS} spec={vSpec} value={shownV} caption={`Voltmeter 0–${vRange} V`} />}

          <WiringLayer svgRef={svgRef} terminals={terms} wires={wiring.wires}
            onAdd={wiring.add} onRemove={i => { wiring.removeAt(i); setMsg('Wire removed.'); }}
            disabled={!kit.done || supply > 0} onMessage={setMsg} />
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
              <MeterLoupe spec={vSpec} value={kit.placed.volt ? shownV : 0} title="Voltmeter" />
              <MeterLoupe spec={MA} value={kit.placed.ma ? shownI : 0} title="Milliammeter" />
            </div>
            <ReadingEntry labels={['V (volt)', 'I (mA)']} values={entry}
              onChange={(k, v) => setEntry(e => (k === 0 ? [v, e[1]] : [e[0], v]))} onRecord={record} disabled={!ready} />
          </Panel>
          <Panel title="Circuit" icon={<Zap size={14} />}>
            <div className="grid grid-cols-2 gap-2">
              {([10, 1] as const).map(vr => (
                <LabButton key={vr} active={vRange === vr} onClick={() => setVRange(vr)}>Voltmeter {vr} V</LabButton>
              ))}
              {RESISTORS.map(r => (
                <LabButton key={r} active={res === r} disabled={supply > 0} onClick={() => setRes(r)}>R = {r} Ω</LabButton>
              ))}
              {(Object.keys(ZENERS) as ZenerId[]).map(id => (
                <LabButton key={id} active={id === zid} disabled={supply > 0} onClick={() => reset(id)}>{ZENERS[id].nominal} V Zener</LabButton>
              ))}
            </div>
            <div className="mt-3"><ReadoutGrid>
              <Readout label="Bias (from wiring)" value={ready ? (bias === 'reverse' ? 'Reverse' : 'Forward') : '—'} />
              <Readout label="Readings" value={`${rev.length} R · ${fwd.length} F`} tone={brk ? 'good' : 'default'} />
            </ReadoutGrid></div>
            <LabButton className="w-full mt-2" onClick={() => setSupplySafe(0)} disabled={supply === 0}>Turn supply to 0 V</LabButton>
          </Panel>
          {msg && <p className="text-sm px-1" role="status" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          <div className="grid gap-4 md:grid-cols-2 items-start">
            <Panel title="V–I characteristic (your readings)">
              <IVGraph rows={rows} live={ready ? { bias, supply, v: Math.max(0, shownV), i: Math.max(0, shownI) } : null} vzNom={z.nominal} />
            </Panel>
            {brk && (
              <ResultBanner title={`Breakdown voltage V_Z ≈ ${brk.v0.toFixed(2)} V`}>
                <p>The steep breakdown line through your {brk.n} readings above 3 mA, extrapolated to I = 0, gives V_Z = {brk.v0.toFixed(2)} V
                  {' '}(rated {z.nominal} V ± 5 % → difference {errZ.toFixed(1)} %). Dynamic resistance r_z = ΔV/ΔI ≈ {brk.r.toFixed(1)} Ω — tiny, so V stays almost constant while I changes: this is why a Zener is used as a voltage regulator.</p>
                {knee
                  ? <p>Forward bias: the linear part extrapolates to a knee voltage of ≈ {knee.v0.toFixed(2)} V — like any silicon diode (≈ 0.7 V).</p>
                  : <p>Next: rewire for forward bias and take at least 4 readings to find the knee voltage.</p>}
              </ResultBanner>
            )}
          </div>
          <ObservationTable
            columns={['S.No.', 'Bias', 'Supply (V)', 'Voltage across Zener V (V)', 'Current I (mA)']}
            rows={rows.map((r, k) => [k + 1, r.bias === 'reverse' ? 'Reverse' : 'Forward', r.supply.toFixed(2), r.v.toFixed(2), r.i.toFixed(1)])}
            onClear={() => setRows([])}
            emptyText="Raise the supply, read both meters and press “Record reading”. Take at least 8 reverse readings across the knee, then 4+ forward."
          />
        </>
      }
    />
  );
};

export default ZenerDiodeLab;
