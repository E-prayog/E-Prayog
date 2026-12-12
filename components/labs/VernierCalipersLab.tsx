import React, { useRef, useState } from 'react';
import { Ruler, Search, Target } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, Draggable, useSvgPoint, type Pt,
  AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, type ShelfItem,
} from '../labkit';

/* ── Instrument model ─────────────────────────────────────────────────────────
 * Main scale: 1 MSD = 1 mm. Vernier: 10 VSD = 9 MSD → 1 VSD = 0.9 mm.
 * LC = 1 MSD − 1 VSD = 0.1 mm = 0.01 cm. All exact values are kept as integers
 * in units of LC (0.01 cm) so readings never suffer floating-point drift.
 */

type Shape = 'sphere' | 'cylinder' | 'cube';
type ZeroMode = 'none' | 'positive' | 'negative';

const LC = 0.01;
const SHAPES: Record<Shape, { name: string; color: string; range: [number, number] }> = {
  sphere: { name: 'Marble (sphere)', color: '#60A5FA', range: [150, 260] },
  cylinder: { name: 'Brass cylinder', color: '#D97706', range: [120, 240] },
  cube: { name: 'Wooden cube', color: '#C08457', range: [140, 270] },
};
const CYL_LEN = 4.0; // cm, given length of the cylinder
/** Small real-world irregularity of the object at different positions (LC units). */
const POSITION_VAR = [0, 1, -1, 0, 1, -1, 0, 2];
const STEPS = ['Set up apparatus', 'Least count', 'Zero error', 'Place object', 'Close jaws', 'Read MSR + VSD', 'Repeat (≥3)', 'Mean & volume'];
const MIN_READINGS = 3;
const MAX_READINGS = 6;

const W = 800, H = 560;
const TABLE_Y = 280;
const SHELF = { x: 16, y: 468, w: 768, h: 84 };
const X0 = 120, PX = 46, SCALE_CM = 13, MAX_GAP = 11.5;
const BEAM_Y = 62, BEAM_H = 40, JAW_BOTTOM = 255, OBJ_CY = 178;
const Z = { x: 24, y: 290, w: 540, h: 150 };
const ZPX = 26; // zoom: px per mm
const TRAY = { x: 584, y: 290, w: 192, h: 150 };
const TRAY_PT = { x: TRAY.x + TRAY.w / 2, y: TRAY.y + 92 };

const randInt = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const zeroUnits = (m: ZeroMode) => (m === 'none' ? 0 : m === 'positive' ? randInt(2, 6) : -randInt(2, 6));
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;

/* ── Drawing helpers ─────────────────────────────────────────────────────── */

const ObjectShape: React.FC<{ shape: Shape; d: number; cx: number; cy: number }> = ({ shape, d, cx, cy }) => {
  const r = (d * PX) / 2, c = SHAPES[shape].color;
  if (shape === 'sphere') return (
    <g filter="url(#lk-shadow)">
      <circle cx={cx} cy={cy} r={r} fill="url(#vc-ball)" stroke="#1E40AF" strokeOpacity={0.4} />
      <ellipse cx={cx - r * 0.35} cy={cy - r * 0.4} rx={r * 0.25} ry={r * 0.15} fill="#FFFFFF" opacity={0.7} />
    </g>
  );
  if (shape === 'cylinder') return (
    <g filter="url(#lk-shadow)">
      <rect x={cx - r} y={cy - 52} width={2 * r} height={104} fill={c} stroke="#92400E" strokeOpacity={0.5} />
      <ellipse cx={cx} cy={cy - 52} rx={r} ry={9} fill="#FBBF24" stroke="#92400E" strokeOpacity={0.5} />
      <rect x={cx - r * 0.6} y={cy - 44} width={r * 0.25} height={92} fill="#FFFFFF" opacity={0.25} />
    </g>
  );
  return (
    <g filter="url(#lk-shadow)">
      <rect x={cx - r} y={cy - r} width={2 * r} height={2 * r} rx={3} fill={c} stroke="#7C2D12" strokeOpacity={0.5} />
      {[0.3, 0.55, 0.8].map(f => <path key={f} d={`M${cx - r} ${cy - r + 2 * r * f} q${r} -6 ${2 * r} 0`} fill="none" stroke="#7C2D12" strokeOpacity={0.2} />)}
    </g>
  );
};

interface NumFieldProps { label: string; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean }
const NumField: React.FC<NumFieldProps> = ({ label, value, onChange, placeholder, disabled }) => (
  <label className="flex flex-col gap-1 text-xs font-medium" style={{ color: LAB_COLORS.muted }}>
    {label}
    <input type="number" inputMode="decimal" step="any" value={value} placeholder={placeholder} disabled={disabled}
      onChange={e => onChange(e.target.value)}
      className="w-full rounded-xl px-3 py-2 text-sm border tabular-nums disabled:opacity-50"
      style={{ borderColor: LAB_COLORS.line, color: LAB_COLORS.navy, fontFamily: 'var(--font-mono)' }} />
  </label>
);

/* ── Apparatus shelf ─────────────────────────────────────────────────────── */

const ITEMS: ShelfItem[] = [
  { id: 'caliper', name: 'Vernier calipers', slot: { x: X0 - 80, y: BEAM_Y - 48, w: SCALE_CM * PX + 130, h: JAW_BOTTOM - BEAM_Y + 60 },
    icon: <g><rect x={-32} y={-18} width={64} height={8} rx={2} fill="#9AA5B1" stroke="#64748B" /><path d="M-30 -10 V14 L-22 10 V-10 Z" fill="#9AA5B1" stroke="#64748B" /><path d="M-6 -20 h14 v30 l-6 4 v-26 h-8 Z" fill="#CBD2D9" stroke="#64748B" /></g>,
    hint: 'Lay the Vernier calipers flat along the top of the table, jaws pointing down.' },
  { id: 'lens', name: 'Magnifying glass', requires: ['caliper'], slot: Z,
    icon: <g><circle cx={-6} cy={-6} r={15} fill="#E0F2FE" fillOpacity={0.6} stroke="#334E68" strokeWidth={3} /><line x1={5} y1={5} x2={20} y2={20} stroke="#7C2D12" strokeWidth={6} strokeLinecap="round" /></g>,
    hint: 'Hold the magnifying glass over the vernier scale — place it on the large outline below the calipers.' },
  { id: 'box', name: 'Object box', slot: TRAY,
    icon: <g><rect x={-26} y={-8} width={52} height={24} rx={3} fill="#C08457" stroke="#7C2D12" /><circle cx={-8} cy={-10} r={8} fill={SHAPES.sphere.color} /><rect x={4} y={-20} width={12} height={12} fill="#D97706" /></g>,
    hint: 'Keep the box of objects on the table at the right, within reach.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Lab ──────────────────────────────────────────────────────────────────── */

interface Reading { msr: number; vsd: number; total: number; corrected: number }

const VernierCalipersLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const grab = useRef<number | null>(null);

  const [shape, setShape] = useState<Shape>('sphere');
  const [trueUnits, setTrueUnits] = useState(() => randInt(...SHAPES.sphere.range));
  const [zeroMode, setZeroMode] = useState<ZeroMode>('positive');
  const [zeUnits, setZeUnits] = useState(() => zeroUnits('positive'));
  const [gap, setGap] = useState(3.2);
  const [placed, setPlaced] = useState(false);
  const [lcOk, setLcOk] = useState(false);
  const [zeOk, setZeOk] = useState(false);
  const [lcText, setLcText] = useState('');
  const [zeText, setZeText] = useState('');
  const [msrText, setMsrText] = useState('');
  const [vsdText, setVsdText] = useState('');
  const [wrong, setWrong] = useState(0);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [msg, setMsg] = useState('');
  const kit = useAssembly(ITEM_IDS);
  const ready = kit.done;

  const dUnits = trueUnits + POSITION_VAR[readings.length % POSITION_VAR.length];
  const dNow = dUnits / 100;
  const minGap = placed ? dNow : 0;
  const closedEmpty = !placed && near(gap, 0);
  const touching = placed && near(gap, dNow);
  const ze = zeUnits / 100;
  /* Exact reading (LC units) when jaws rest on something; otherwise continuous. */
  const readUnits = closedEmpty ? zeUnits : touching ? dUnits + zeUnits : Math.round((gap + ze) * 1000) / 10;
  const vzMm = (gap + ze) * 10; // vernier zero position on main scale (mm)
  const ansMsr = Math.floor(readUnits / 10) / 10;
  const ansVsd = Math.round(readUnits - Math.floor(readUnits / 10) * 10);
  const done = readings.length >= MAX_READINGS;

  const clampGap = (v: number) => {
    const lo = minGap;
    if (v < lo + 0.004) return lo;
    return Math.min(MAX_GAP, Math.round(v * 1000) / 1000);
  };

  /* Movable jaw: pointer drag (mouse / pen / touch) + arrow keys. */
  const jawX = X0 + gap * PX;
  const onJawDown = (e: React.PointerEvent<SVGGElement>) => {
    if (!ready) { setMsg('Finish setting up the apparatus first.'); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = toSvg(e.clientX, e.clientY).x - jawX;
  };
  const onJawMove = (e: React.PointerEvent<SVGGElement>) => {
    if (grab.current === null) return;
    const p = toSvg(e.clientX, e.clientY);
    setGap(clampGap((p.x - grab.current - X0) / PX));
  };
  const onJawUp = (e: React.PointerEvent<SVGGElement>) => {
    grab.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onJawKey = (e: React.KeyboardEvent<SVGGElement>) => {
    if (!ready) return;
    const step = e.shiftKey ? 0.1 : LC;
    if (e.key === 'ArrowLeft') { e.preventDefault(); setGap(g => clampGap(g - step)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); setGap(g => clampGap(g + step)); }
  };

  const placeObject = (p: Pt): boolean => {
    const inJaws = p.x > X0 - 20 && p.x < jawX + 20 && p.y > BEAM_Y && p.y < JAW_BOTTOM + 30;
    const keyboard = p.x === TRAY_PT.x && p.y === TRAY_PT.y;
    if (!inJaws && !keyboard) return false;
    if (!zeOk) { setMsg('First check the zero error with the jaws closed and nothing between them.'); return false; }
    if (gap < dNow + 0.05) { setMsg('The jaws are too narrow for the object — slide the movable jaw to the right first.'); return false; }
    setPlaced(true); setMsg('');
    return true;
  };

  const checkLc = () => {
    const v = Number(lcText);
    if (lcText !== '' && near(v, LC, 1e-9)) { setLcOk(true); setMsg('Correct: LC = 1 MSD − 1 VSD = 1 mm − 0.9 mm = 0.1 mm = 0.01 cm.'); }
    else setMsg('Not quite. 10 VSD = 9 MSD, so 1 VSD = 0.9 mm. LC = 1 MSD − 1 VSD, written in cm.');
  };
  const checkZe = () => {
    const v = Number(zeText);
    if (zeText !== '' && near(v, ze, 0.0005)) {
      setZeOk(true); setWrong(0);
      setMsg(ze === 0 ? 'Correct — no zero error.' : `Correct — zero error = ${ze > 0 ? '+' : ''}${ze.toFixed(2)} cm. It will be subtracted from every reading.`);
      setGap(3.2);
    } else {
      setWrong(w => w + 1);
      setMsg(ze >= 0
        ? 'Check again: if the vernier 0 is to the RIGHT of main 0, ZE = +(coinciding division × LC).'
        : 'Check again: vernier 0 is to the LEFT of main 0, so ZE is negative: ZE = −(10 − n) × LC, where n is the coinciding division.');
    }
  };
  const checkReading = () => {
    const m = Number(msrText), n = Number(vsdText);
    if (msrText === '' || vsdText === '') { setMsg('Enter both the MSR (cm) and the coinciding vernier division.'); return; }
    const msrRight = near(m, ansMsr, 0.0005), vsdRight = n === ansVsd;
    if (!msrRight || !vsdRight) {
      setWrong(w => w + 1);
      setMsg(!msrRight
        ? 'MSR is wrong: read the last main-scale mark just to the LEFT of the vernier zero (in cm, e.g. 2.3).'
        : 'VSD is wrong: find the vernier line that is exactly in line with ANY main-scale line.');
      return;
    }
    const total = Math.round((m * 100 + n)) / 100;
    const corrected = Math.round((total - ze) * 100) / 100;
    setReadings(r => [...r, { msr: m, vsd: n, total, corrected }]);
    setMsrText(''); setVsdText(''); setWrong(0);
    setMsg(`Reading ${readings.length + 1} recorded. The object has been turned to a new position — open the jaw slightly and close it again.`);
    setGap(g => Math.min(MAX_GAP, g + 0.35));
  };

  const newObject = (s: Shape) => {
    setShape(s); setTrueUnits(randInt(...SHAPES[s].range)); setPlaced(false); setReadings([]);
    setGap(3.2); setMsrText(''); setVsdText(''); setWrong(0); setMsg('');
  };
  const changeZero = (m: ZeroMode) => {
    setZeroMode(m); setZeUnits(zeroUnits(m)); setZeOk(false); setZeText(''); setPlaced(false); setReadings([]); setWrong(0); setMsg('');
  };
  const resetAll = () => {
    setLcOk(false); setLcText(''); changeZero('positive'); newObject('sphere'); kit.reset();
  };

  /* Result from the student's own readings */
  const meanD = readings.length ? readings.reduce((a, r) => a + r.corrected, 0) / readings.length : 0;
  const trueMean = trueUnits / 100;
  const volume = shape === 'sphere' ? (Math.PI * meanD ** 3) / 6 : shape === 'cylinder' ? (Math.PI * meanD ** 2 * CYL_LEN) / 4 : meanD ** 3;
  const volFormula = shape === 'sphere' ? 'V = πD³/6' : shape === 'cylinder' ? `V = πD²l/4 (l = ${CYL_LEN.toFixed(2)} cm)` : 'V = a³';
  const pctErr = trueMean ? (Math.abs(meanD - trueMean) / trueMean) * 100 : 0;

  const stepIdx = !ready ? 0 : !lcOk ? 1 : !zeOk ? 2 : !placed ? 3 : readings.length >= MIN_READINGS ? (done ? 8 : 7)
    : touching ? 5 : readings.length > 0 ? 6 : 4;

  const hint = (() => {
    if (!ready) return `Set up your bench: drag the calipers, the magnifying glass and the object box from the shelf onto their outlines (${kit.count}/${kit.total} placed).`;
    if (!lcOk) return 'Look at the zoom lens: 10 vernier divisions cover 9 main-scale mm. Work out the least count and type it (in cm) in the panel.';
    if (!zeOk) return closedEmpty
      ? 'Jaws closed with nothing between them. Is the vernier 0 exactly on the main 0? Read the zero error from the zoom lens and enter it (cm, with sign).'
      : 'Drag the movable jaw (or focus it and press ←) all the way left until the jaws touch, to check for zero error.';
    if (!placed) return `Open the jaws wider than the object, then drag the ${SHAPES[shape].name.toLowerCase()} from the tray into the jaws.`;
    if (done) return 'All positions measured. See your mean diameter and volume below.';
    if (!touching) return 'Slide the movable jaw left until it just touches the object (← / → nudge 0.01 cm, Shift for 0.1 cm).';
    if (wrong >= 2) return 'Help is on: the coinciding vernier line is highlighted in green in the zoom lens.';
    return 'Jaws touching. In the zoom lens, read the MSR (main mark left of vernier 0) and the vernier division that lines up with a main mark. Enter both and record.';
  })();

  /* Zoom lens geometry */
  const zCenter = vzMm + 4.5;
  const zcx = Z.x + Z.w / 2;
  const zx = (mm: number) => zcx + (mm - zCenter) * ZPX;
  const edgeY = Z.y + 78;
  const mainTicks: number[] = [];
  for (let m = Math.max(0, Math.ceil(zCenter - 11)); m <= Math.floor(zCenter + 11); m++) mainTicks.push(m);
  const showHelp = wrong >= 2 && (closedEmpty || touching);
  const coincide = (() => {
    const u = ((readUnits % 10) + 10) % 10;
    return Math.round(u);
  })();

  return (
    <LabShell
      title="Vernier Calipers — Diameter & Volume"
      subtitle="Find the least count and zero error, close the jaws on the object, read the main and vernier scales yourself, and compute the mean diameter and volume."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={stepIdx}
      hint={hint}
      onReset={resetAll}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Vernier calipers bench">
          <LabDefs />
          <defs>
            <radialGradient id="vc-ball" cx="0.35" cy="0.3"><stop offset="0" stopColor="#DBEAFE" /><stop offset="1" stopColor={SHAPES.sphere.color} /></radialGradient>
            <clipPath id="vc-zoom"><rect x={Z.x} y={Z.y} width={Z.w} height={Z.h} rx={14} /></clipPath>
          </defs>
          <LabWall width={W} height={H} />
          <LabTable y={TABLE_Y} width={W} height={H - TABLE_Y} />

          {kit.placed.caliper && <>

          {/* Fixed frame: main scale beam + fixed jaws */}
          <g filter="url(#lk-shadow)">
            <rect x={X0 - 70} y={BEAM_Y} width={SCALE_CM * PX + 110} height={BEAM_H} rx={4} fill="url(#lk-metal)" stroke="#64748B" />
            <path d={`M${X0 - 40} ${BEAM_Y + BEAM_H} H${X0} V${JAW_BOTTOM} L${X0 - 16} ${JAW_BOTTOM - 10} L${X0 - 40} ${BEAM_Y + BEAM_H + 30} Z`} fill="url(#lk-metal)" stroke="#64748B" />
            <path d={`M${X0 - 26} ${BEAM_Y} V${BEAM_Y - 40} L${X0} ${BEAM_Y - 26} V${BEAM_Y}`} fill="url(#lk-metal)" stroke="#64748B" />
          </g>
          {Array.from({ length: SCALE_CM * 10 + 1 }, (_, m) => (
            <line key={m} x1={X0 + (m * PX) / 10} x2={X0 + (m * PX) / 10} y1={BEAM_Y + BEAM_H} y2={BEAM_Y + BEAM_H - (m % 10 === 0 ? 14 : m % 5 === 0 ? 10 : 6)} stroke="#102A43" strokeWidth={0.8} />
          ))}
          {Array.from({ length: SCALE_CM + 1 }, (_, c) => (
            <text key={c} x={X0 + c * PX} y={BEAM_Y + 16} textAnchor="middle" fontSize={10} fontWeight={600} fill={LAB_COLORS.navy}>{c}</text>
          ))}
          <text x={X0 + SCALE_CM * PX + 18} y={BEAM_Y + 16} fontSize={9} fill={LAB_COLORS.muted}>cm</text>

          {/* Object (placed) */}
          {placed && <ObjectShape shape={shape} d={dNow} cx={X0 + (dNow * PX) / 2} cy={OBJ_CY} />}

          {/* Movable jaw + vernier plate */}
          <g transform={`translate(${jawX} 0)`} onPointerDown={onJawDown} onPointerMove={onJawMove} onPointerUp={onJawUp} onPointerCancel={onJawUp}
            onKeyDown={onJawKey} tabIndex={0} role="slider" aria-label="Movable jaw" aria-valuemin={0} aria-valuemax={MAX_GAP}
            aria-valuenow={Number(gap.toFixed(2))} aria-valuetext={touching || closedEmpty ? 'jaws touching' : 'open'}
            className="lab-draggable" style={{ cursor: 'ew-resize', touchAction: 'none', outline: 'none' }}>
            <g filter="url(#lk-shadow)">
              <rect x={-6} y={BEAM_Y - 6} width={78} height={BEAM_H + 34} rx={5} fill="#E4E7EB" fillOpacity={0.92} stroke={touching || closedEmpty ? LAB_COLORS.emerald : '#64748B'} strokeWidth={touching || closedEmpty ? 2 : 1} />
              <path d={`M0 ${BEAM_Y + BEAM_H + 28} V${JAW_BOTTOM} L16 ${JAW_BOTTOM - 10} L40 ${BEAM_Y + BEAM_H + 28} Z`} fill="url(#lk-metal)" stroke="#64748B" />
              <path d={`M0 ${BEAM_Y - 6} V${BEAM_Y - 40} L26 ${BEAM_Y - 6}`} fill="url(#lk-metal)" stroke="#64748B" />
              <rect x={30} y={BEAM_Y + BEAM_H + 6} width={30} height={14} rx={4} fill="#94A3B8" />
            </g>
            {Array.from({ length: 11 }, (_, i) => {
              const x = ze * PX + (i * 0.9 * PX) / 10;
              return <line key={i} x1={x} x2={x} y1={BEAM_Y + BEAM_H} y2={BEAM_Y + BEAM_H + (i % 5 === 0 ? 12 : 8)} stroke={LAB_COLORS.blue} strokeWidth={0.9} />;
            })}
            <rect x={-4} y={BEAM_Y + BEAM_H - 2} width={0.9 * PX + 8} height={26} fill="none" stroke={LAB_COLORS.teal} strokeDasharray="3 2" rx={3} />
            <text x={36} y={JAW_BOTTOM + 16} textAnchor="middle" fontSize={10} fill={LAB_COLORS.muted}>drag ⇆</text>
          </g>
          </>}

          {/* Zoom lens on the vernier (needs the magnifying glass) */}
          {kit.placed.lens && <g aria-hidden>
          <line x1={jawX + 20} y1={BEAM_Y + BEAM_H + 24} x2={zcx} y2={Z.y} stroke={LAB_COLORS.teal} strokeDasharray="4 3" strokeOpacity={0.6} />
            <rect x={Z.x} y={Z.y} width={Z.w} height={Z.h} rx={14} fill="#FFFFFF" stroke={LAB_COLORS.teal} strokeWidth={2} />
            <g clipPath="url(#vc-zoom)">
              <rect x={Z.x} y={Z.y + 18} width={Z.w} height={edgeY - Z.y - 18} fill="#EEF2F6" />
              <rect x={zx(vzMm) - 8} y={edgeY} width={10 * 0.9 * ZPX + 16} height={50} fill="#EFF6FF" />
              {mainTicks.map(m => (
                <g key={m}>
                  <line x1={zx(m)} x2={zx(m)} y1={edgeY} y2={edgeY - (m % 10 === 0 ? 34 : m % 5 === 0 ? 26 : 18)} stroke="#102A43" strokeWidth={1.4} />
                  {m % 10 === 0 && <text x={zx(m)} y={edgeY - 40} textAnchor="middle" fontSize={13} fontWeight={700} fill={LAB_COLORS.navy}>{m / 10}</text>}
                </g>
              ))}
              {Array.from({ length: 11 }, (_, i) => {
                const x = zx(vzMm + 0.9 * i), hl = showHelp && i === coincide;
                return (
                  <g key={i}>
                    <line x1={x} x2={x} y1={edgeY} y2={edgeY + (i % 5 === 0 ? 28 : 20)} stroke={hl ? LAB_COLORS.emerald : LAB_COLORS.blue} strokeWidth={hl ? 2.6 : 1.4} />
                    <text x={x} y={edgeY + 42} textAnchor="middle" fontSize={11} fontWeight={i % 5 === 0 ? 700 : 500} fill={hl ? LAB_COLORS.emerald : LAB_COLORS.blue}>{i}</text>
                  </g>
                );
              })}
              <line x1={Z.x} x2={Z.x + Z.w} y1={edgeY} y2={edgeY} stroke="#64748B" />
            </g>
            <text x={Z.x + 12} y={Z.y + 14} fontSize={10} fontWeight={700} fill={LAB_COLORS.teal}>MAGNIFIER · main scale (mm, cm labels) above · vernier (10 div) below</text>
          </g>}

          {/* Object tray */}
          {kit.placed.box && <>
          <rect x={TRAY.x} y={TRAY.y} width={TRAY.w} height={TRAY.h} rx={14} fill="#FFFFFF" stroke={LAB_COLORS.line} />
          <text x={TRAY.x + 12} y={TRAY.y + 18} fontSize={10} fontWeight={600} fill={LAB_COLORS.muted}>Object tray</text>
          {!placed && (
            <Draggable svgRef={svgRef} x={TRAY_PT.x} y={TRAY_PT.y} label={`${SHAPES[shape].name}: drag between the jaws`} disabled={!ready} onDrop={placeObject}>
              <g transform={`scale(${Math.min(1, 110 / (dNow * PX))})`}><ObjectShape shape={shape} d={dNow} cx={0} cy={0} /></g>
            </Draggable>
          )}
          {placed && <text x={TRAY_PT.x} y={TRAY_PT.y} textAnchor="middle" fontSize={11} fill={LAB_COLORS.faint}>(object in the jaws)</text>}
          </>}
          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} />}
          <Panel title="Object" icon={<Target size={14} />}>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(SHAPES) as Shape[]).map(s => <LabButton key={s} active={shape === s} onClick={() => newObject(s)}>{SHAPES[s].name.split(' ')[0]}</LabButton>)}
            </div>
            <p className="text-xs mt-2" style={{ color: LAB_COLORS.faint }}>Each new object has an unknown size. {shape === 'cylinder' && `Cylinder length l = ${CYL_LEN.toFixed(2)} cm (given).`}</p>
          </Panel>

          <Panel title="Instrument checks" icon={<Ruler size={14} />}>
            {!lcOk ? (
              <div className="flex gap-2 items-end">
                <NumField label="Least count (cm)" value={lcText} onChange={setLcText} placeholder="LC = ?" disabled={!ready} />
                <LabButton variant="primary" onClick={checkLc} disabled={!ready}>Check</LabButton>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 mb-3">
                  {(['none', 'positive', 'negative'] as ZeroMode[]).map(m => (
                    <LabButton key={m} active={zeroMode === m} onClick={() => changeZero(m)}>{m === 'none' ? 'No ZE' : m === 'positive' ? '+ZE' : '−ZE'}</LabButton>
                  ))}
                </div>
                {!zeOk ? (
                  <div className="flex gap-2 items-end">
                    <NumField label="Zero error (cm, signed)" value={zeText} onChange={setZeText} placeholder="e.g. +0.03" disabled={!closedEmpty} />
                    <LabButton variant="primary" onClick={checkZe} disabled={!closedEmpty}>Check</LabButton>
                  </div>
                ) : null}
              </>
            )}
            <div className="mt-3"><ReadoutGrid>
              <Readout label="Least count" value={lcOk ? '0.01' : '?'} unit="cm" tone={lcOk ? 'good' : 'default'} />
              <Readout label="Zero error" value={zeOk ? `${ze > 0 ? '+' : ''}${ze.toFixed(2)}` : '?'} unit="cm" tone={zeOk ? 'good' : 'default'} />
            </ReadoutGrid></div>
          </Panel>

          {placed && (
            <Panel title="Read the scales" icon={<Search size={14} />}>
              <div className="grid grid-cols-2 gap-2">
                <NumField label="MSR (cm)" value={msrText} onChange={setMsrText} placeholder="e.g. 2.3" disabled={!touching || done} />
                <NumField label="Coinciding VSD" value={vsdText} onChange={setVsdText} placeholder="0–9" disabled={!touching || done} />
              </div>
              <LabButton variant="primary" className="w-full mt-3" disabled={!touching || done} onClick={checkReading}>Check &amp; record reading</LabButton>
              <div className="mt-3"><ReadoutGrid>
                <Readout label="Jaws" value={touching ? 'Touching' : 'Open'} tone={touching ? 'good' : 'warn'} />
                <Readout label="Readings" value={`${readings.length}/${MAX_READINGS}`} />
              </ReadoutGrid></div>
            </Panel>
          )}
          {msg && <p className="text-sm px-1" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          {readings.length >= MIN_READINGS && (
            <ResultBanner title={`Mean diameter D = ${meanD.toFixed(3)} cm`}>
              <p>From your {readings.length} corrected readings (corrected = observed − ZE = observed − ({ze > 0 ? '+' : ''}{ze.toFixed(2)}) cm).</p>
              <p>Volume: {volFormula} = <b>{volume.toFixed(3)} cm³</b>.</p>
              <p>True diameter {trueMean.toFixed(2)} cm → error {pctErr.toFixed(2)} %. Maximum possible error of one reading = LC / D × 100 = {(LC / Math.max(meanD, 0.01) * 100).toFixed(2)} %.</p>
            </ResultBanner>
          )}
          <ObservationTable
            columns={['S.No.', 'MSR (cm)', 'VSD', 'Total Reading (cm)', 'Corrected Reading (cm)']}
            rows={readings.map((r, i) => [i + 1, r.msr.toFixed(1), r.vsd, r.total.toFixed(2), r.corrected.toFixed(2)])}
            onClear={() => setReadings([])}
            emptyText="Close the jaws on the object, read MSR and VSD, then press “Check & record reading”."
          />
        </>
      }
    />
  );
};

export default VernierCalipersLab;
