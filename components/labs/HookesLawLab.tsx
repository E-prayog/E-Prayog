import React, { useMemo, useRef, useState } from 'react';
import { Eye, Weight } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, Draggable, useAnimationFrame, useSvgPoint, pointInRect,
  AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, seeded,
  type Pt, type Rect, type ShelfItem,
} from '../labkit';

/* ── Physics model ────────────────────────────────────────────────────────────
 * Helical spring, F = k·x within the elastic limit. Slotted masses are 50 g
 * nominal with a ±0.5 g manufacturing tolerance (fixed per session), so the
 * student's F = (nominal m)·g carries the same small scatter as a real lab.
 * Beyond the elastic limit the spring yields (extra extension) and keeps a
 * permanent set after unloading. The hanger bounces with the true spring–mass
 * dynamics ω = √(k/m) and light air damping, and must come to rest before a
 * reading. The pointer sits 1 cm in front of the scale, so an eye that is not
 * level with it sees a shifted (parallax) reading.
 */

type SpringId = 'steel' | 'soft' | 'stiff';
type Dir = 'loading' | 'unloading';

interface SpringInfo { id: SpringId; name: string; k: number; maxLoad: number; color: string }

/** k in N/m; maxLoad = elastic limit as slotted load (g). */
const SPRINGS: Record<SpringId, SpringInfo> = {
  steel: { id: 'steel', name: 'Steel spring', k: 25, maxLoad: 300, color: '#64748B' },
  soft: { id: 'soft', name: 'Soft spring', k: 20, maxLoad: 300, color: '#B45309' },
  stiff: { id: 'stiff', name: 'Stiff spring', k: 40, maxLoad: 400, color: '#334E68' },
};
const G = 9.78;                 // m/s², Bengaluru
const SLOT_G = 50, TRAY_COUNT = 8, HANGER_G = 50;
const MASS_TOL_G = 0.5;         // ± tolerance of each slotted mass
const ZETA = 0.1;               // damping ratio (air + internal friction)
const READ_TOL = 0.1;           // cm — one smallest division
const GAP_CM = 1, EYE_CM = 25;  // pointer-to-scale gap, eye-to-pointer distance
const PLASTIC = 1.0;            // extra compliance factor beyond the elastic limit

function extensionCm(loadG: number, s: SpringInfo, permSet: number): number {
  const linear = ((loadG / 1000) * G / s.k) * 100;
  const over = Math.max(0, loadG - s.maxLoad);
  return linear + ((over / 1000) * G / s.k) * 100 * PLASTIC + permSet;
}
const permanentSet = (maxLoadReached: number, s: SpringInfo): number =>
  (Math.max(0, maxLoadReached - s.maxLoad) / SLOT_G) * 0.45;

interface Reading { load?: number; unload?: number }

/* ── Bench geometry ───────────────────────────────────────────────────────── */

const W = 760, BENCH_Y = 470, H = 596;
const SHELF: Rect = { x: 16, y: 500, w: 728, h: 88 };
const SX = 220, SPRING_TOP = 36;
const SCX = 290, SC_TOP = 50, PX = 9; // scale: y = SC_TOP + reading(cm)·PX
const yOf = (cm: number) => SC_TOP + cm * PX;
const EYE_X = SCX + 92;
const TRAY_REST: Pt = { x: 470, y: 452 };
const TRAY_ZONE: Rect = { x: 380, y: 380, w: 200, h: 100 };
const MG = { x: 510, y: 30, w: 230, h: 300 };
const isKey = (p: Pt, r: Pt) => p.x === r.x && p.y === r.y;

/* ── SVG parts ────────────────────────────────────────────────────────────── */

function SpringCoil({ y1, color }: { y1: number; color: string }) {
  const top = SPRING_TOP + 10, bot = y1 - 10, n = 16, step = (bot - top) / n;
  let d = `M${SX} ${SPRING_TOP} V${top}`;
  for (let i = 0; i < n; i++) d += ` L${SX + (i % 2 === 0 ? 11 : -11)} ${top + step * (i + 0.5)}`;
  d += ` L${SX} ${bot} V${y1}`;
  return <path d={d} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" />;
}

function SlottedMass({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x - 20} y={y - 8} width={40} height={8} rx={2} fill="url(#lk-metal)" stroke="#52606D" strokeWidth={0.8} />
      <rect x={x - 2} y={y - 8} width={4} height={5} fill="#52606D" />
    </g>
  );
}

function MetreScale() {
  return (
    <g aria-hidden>
      <rect x={SCX} y={SC_TOP - 8} width={44} height={40 * PX + 16} fill="url(#lk-wood)" stroke="#A27B5C" />
      {Array.from({ length: 401 }).map((_, i) => {
        const cm = i / 10;
        if (i % 5 !== 0) return null;
        const major = i % 10 === 0, five = i % 50 === 0;
        return (
          <g key={i}>
            <line x1={SCX} x2={SCX + (five ? 16 : major ? 10 : 5)} y1={yOf(cm)} y2={yOf(cm)} stroke="#3E2C1C" strokeWidth={major ? 1 : 0.5} />
            {five && <text x={SCX + 20} y={yOf(cm) + 3.5} fontSize={9} fill="#3E2C1C">{cm}</text>}
          </g>
        );
      })}
      <text x={SCX + 22} y={SC_TOP - 12} textAnchor="middle" fontSize={9} fill={LAB_COLORS.muted}>cm</text>
    </g>
  );
}

/** Magnified view of the scale as seen from the student's eye (includes parallax). */
function Magnifier({ apparent, level }: { apparent: number; level: boolean }) {
  const cx = MG.x + 110, cy = MG.y + MG.h / 2 + 8, ppc = 48, top = MG.y + 36, bottom = MG.y + MG.h - 30;
  const ticks: number[] = [];
  for (let t = Math.ceil((apparent - 2.6) * 10); t <= Math.floor((apparent + 2.6) * 10); t++) if (t >= 0 && t <= 400) ticks.push(t);
  return (
    <g>
      <rect x={MG.x} y={MG.y} width={MG.w} height={MG.h} rx={14} fill="#FFFFFF" stroke={LAB_COLORS.line} filter="url(#lk-shadow)" />
      <text x={MG.x + 14} y={MG.y + 22} fontSize={12} fontWeight={700} fill={LAB_COLORS.navy}>What your eye sees (magnified)</text>
      <clipPath id="hk-mag"><rect x={cx - 40} y={top} width={110} height={bottom - top} /></clipPath>
      <rect x={cx - 40} y={top} width={80} height={bottom - top} fill="url(#lk-wood)" stroke="#A27B5C" />
      <g clipPath="url(#hk-mag)">
        {ticks.map(t => {
          const y = cy + (t / 10 - apparent) * ppc, major = t % 10 === 0, half = t % 5 === 0;
          return (
            <g key={t}>
              <line x1={cx - 40} x2={cx - 40 + (major ? 34 : half ? 24 : 14)} y1={y} y2={y} stroke="#3E2C1C" strokeWidth={major ? 1.6 : 0.9} />
              {major && <text x={cx + 2} y={y + 4} fontSize={13} fontWeight={700} fill="#3E2C1C">{t / 10}</text>}
            </g>
          );
        })}
      </g>
      <path d={`M${cx - 58} ${cy - 5} L${cx - 41} ${cy} L${cx - 58} ${cy + 5} Z`} fill={LAB_COLORS.red} />
      <line x1={MG.x + 10} x2={cx - 56} y1={cy} y2={cy} stroke={LAB_COLORS.red} strokeWidth={2} />
      <text x={MG.x + 14} y={MG.y + MG.h - 22} fontSize={10.5} fontWeight={700} fill={level ? LAB_COLORS.emerald : '#B45309'}>
        {level ? '✓ Eye level with pointer — no parallax' : '⚠ Eye not level — parallax error!'}
      </text>
      <text x={MG.x + 14} y={MG.y + MG.h - 8} fontSize={10} fill={LAB_COLORS.muted}>Smallest division = 1 mm (0.1 cm)</text>
    </g>
  );
}

function FxGraph({ pts, k }: { pts: Pt[]; k: number | null }) {
  const gw = 340, gh = 220, ox = 48, oy = 190, xMax = Math.max(0.05, ...pts.map(p => p.x)) * 1.15, yMax = Math.max(0.5, ...pts.map(p => p.y)) * 1.15;
  const px = (x: number) => ox + (x / xMax) * (gw - ox - 12), py = (y: number) => oy - (y / yMax) * (oy - 14);
  return (
    <svg viewBox={`0 0 ${gw} ${gh}`} className="w-full h-auto" role="img" aria-label="Graph of load F against extension x">
      <line x1={ox} y1={oy} x2={gw - 8} y2={oy} stroke={LAB_COLORS.navy} />
      <line x1={ox} y1={oy} x2={ox} y2={8} stroke={LAB_COLORS.navy} />
      {[0.25, 0.5, 0.75, 1].map(f => (
        <g key={f}>
          <line x1={ox} x2={gw - 8} y1={py(yMax * f)} y2={py(yMax * f)} stroke={LAB_COLORS.line} />
          <text x={ox - 4} y={py(yMax * f) + 3} fontSize={8} textAnchor="end" fill={LAB_COLORS.muted}>{(yMax * f).toFixed(2)}</text>
          <text x={px(xMax * f)} y={oy + 12} fontSize={8} textAnchor="middle" fill={LAB_COLORS.muted}>{(xMax * f * 100).toFixed(1)}</text>
        </g>
      ))}
      <text x={(gw + ox) / 2} y={gh - 4} fontSize={10} textAnchor="middle" fill={LAB_COLORS.navy}>Extension x (cm)</text>
      <text x={10} y={oy / 2} fontSize={10} textAnchor="middle" fill={LAB_COLORS.navy} transform={`rotate(-90 10 ${oy / 2})`}>Load F (N)</text>
      {k !== null && <line x1={px(0)} y1={py(0)} x2={px(xMax)} y2={py(k * xMax)} stroke={LAB_COLORS.blue} strokeWidth={1.5} strokeDasharray="5 3" />}
      {pts.map((p, i) => <circle key={i} cx={px(p.x)} cy={py(p.y)} r={3.5} fill={LAB_COLORS.emerald} />)}
    </svg>
  );
}

/* ── Apparatus shelf ──────────────────────────────────────────────────────── */

const ITEMS: ShelfItem[] = [
  { id: 'stand', name: 'Rigid stand', slot: { x: 84, y: 12, w: 168, h: BENCH_Y - 10 },
    icon: <g><rect x={-26} y={20} width={52} height={7} rx={2} fill="#9AA5B1" /><rect x={-20} y={-26} width={5} height={46} fill="#9AA5B1" /><rect x={-20} y={-26} width={40} height={5} fill="#9AA5B1" /></g>,
    hint: 'The rigid stand goes on the table at the left; its arm holds the spring.' },
  { id: 'spring', name: 'Helical spring', requires: ['stand'], slot: { x: SX - 26, y: SPRING_TOP - 6, w: 52, h: 120 },
    icon: <path d="M0 -26 V-20 L9 -16 L-9 -10 L9 -4 L-9 2 L9 8 L-9 14 L0 18 V24" fill="none" stroke="#64748B" strokeWidth={2.2} />,
    hint: 'Hook the spring onto the end of the stand arm so it hangs vertically.' },
  { id: 'scale', name: 'Metre scale', requires: ['stand'], slot: { x: SCX - 8, y: SC_TOP - 16, w: 60, h: 40 * PX + 32 },
    icon: <g><rect x={-7} y={-28} width={14} height={56} fill="#E9D8C4" stroke="#A27B5C" />{[0, 1, 2, 3, 4, 5].map(i => <line key={i} x1={-7} x2={0} y1={-24 + i * 10} y2={-24 + i * 10} stroke="#3E2C1C" />)}</g>,
    hint: 'Clamp the metre scale vertically just behind the spring, zero at the top.' },
  { id: 'hanger', name: 'Hanger + pointer', requires: ['spring'], slot: { x: SX - 40, y: 130, w: 120, h: 110 },
    icon: <g><line x1={0} y1={-24} x2={0} y2={14} stroke="#52606D" strokeWidth={2.5} /><rect x={-18} y={14} width={36} height={5} rx={2} fill="#52606D" /><line x1={0} y1={-18} x2={26} y2={-18} stroke={LAB_COLORS.red} strokeWidth={1.6} /></g>,
    hint: 'Hang the hanger (with its pointer) from the bottom hook of the spring.' },
  { id: 'masses', name: '50 g slotted masses', slot: { x: TRAY_ZONE.x, y: BENCH_Y - 80, w: TRAY_ZONE.w, h: 80 },
    icon: <g>{[0, 1, 2, 3].map(i => <rect key={i} x={-20} y={14 - i * 9} width={40} height={8} rx={2} fill="#9AA5B1" stroke="#52606D" strokeWidth={0.8} />)}</g>,
    hint: 'Keep the box of slotted masses on the table near the hanger.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Main component ───────────────────────────────────────────────────────── */

const STEPS = ['Set up apparatus', 'Note zero reading', 'Load masses one by one', 'Read pointer at eye level', 'Unload & re-read', 'Plot F vs x → k'];

const newSession = () => ({
  r0: Math.round((8 + Math.random() * 3) * 10) / 10,
  seed: Math.floor(Math.random() * 1e9),
});

const HookesLawLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const kit = useAssembly(ITEM_IDS);
  const ready = kit.done;
  const [springId, setSpringId] = useState<SpringId>('steel');
  const [session, setSession] = useState(newSession);
  const [n, setN] = useState(0);
  const [maxN, setMaxN] = useState(0);
  const [dir, setDir] = useState<Dir>('loading');
  const [readings, setReadings] = useState<Record<number, Reading>>({});
  const [motion, setMotion] = useState({ pos: 0, vel: 0 });
  const [eyeY, setEyeY] = useState(SC_TOP + 30);
  const [entry, setEntry] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [hover, setHover] = useState<'hanger' | 'tray' | null>(null);
  const eyeDrag = useRef(false);

  const spring = SPRINGS[springId];
  /** Actual mass of each slotted mass, g (nominal 50 g ± 0.5 g). */
  const masses = useMemo(() => {
    const rnd = seeded(session.seed);
    return Array.from({ length: TRAY_COUNT }, () => SLOT_G + (rnd() * 2 - 1) * MASS_TOL_G);
  }, [session.seed]);
  const loadOf = (count: number) => masses.slice(0, count).reduce((a, b) => a + b, 0);
  const permSet = permanentSet(loadOf(maxN), spring);
  const eq = extensionCm(loadOf(n), spring, permSet);
  const omega = Math.sqrt(spring.k / ((HANGER_G + loadOf(n)) / 1000));
  const settled = Math.abs(motion.pos - eq) < 0.02 && Math.abs(motion.vel) < 0.3;
  const reading = session.r0 + motion.pos;
  const pointerY = yOf(reading);
  const eyeOffsetCm = (pointerY - eyeY) / PX;
  const apparent = reading + (eyeOffsetCm * GAP_CM) / EYE_CM;
  const level = Math.abs(eyeOffsetCm) < 1;
  const overLimit = n * SLOT_G > spring.maxLoad;
  const cur = readings[n] ?? {};
  const slot: keyof Reading = dir === 'loading' ? 'load' : 'unload';
  const recordedHere = cur[slot] !== undefined;

  /* True spring–mass motion (cm units), semi-implicit Euler in sub-steps. */
  useAnimationFrame(dt => setMotion(m => {
    const steps = Math.max(1, Math.ceil(dt / 0.002)), h = dt / steps;
    let { pos, vel } = m;
    for (let i = 0; i < steps; i++) {
      vel += (-omega * omega * (pos - eq) - 2 * ZETA * omega * vel) * h;
      pos += vel * h;
    }
    return Math.abs(pos - eq) < 0.002 && Math.abs(vel) < 0.02 ? { pos: eq, vel: 0 } : { pos, vel };
  }), ready && !(motion.pos === eq && motion.vel === 0));

  const reset = (id: SpringId = springId) => {
    setSpringId(id); setSession(newSession());
    setN(0); setMaxN(0); setDir('loading'); setReadings({}); setMotion({ pos: 0, vel: 0 });
    setEntry(''); setFeedback(null);
  };

  const canAdd = ready && dir === 'loading' && settled && recordedHere && n < TRAY_COUNT;
  const canRemove = ready && dir === 'unloading' && settled && recordedHere && n > 0;

  const addMass = () => {
    if (!canAdd) {
      if (ready && !recordedHere) setFeedback('Record the pointer reading for the present load before adding another mass.');
      else if (ready && !settled) setFeedback('Let the hanger come to rest first.');
      return;
    }
    const next = n + 1;
    setN(next); setMaxN(m => Math.max(m, next));
    setFeedback(next * SLOT_G > spring.maxLoad ? 'Warning: elastic limit exceeded! The spring may not return to its original length.' : null);
  };
  const removeMass = () => {
    if (!canRemove) return;
    setN(v => v - 1);
    setFeedback(null);
  };

  const record = () => {
    const v = Number(entry);
    if (entry.trim() === '' || Number.isNaN(v)) { setFeedback('Type the pointer reading in cm, e.g. 12.4'); return; }
    if (!settled) { setFeedback('Wait until the hanger stops oscillating before reading.'); return; }
    const truth = session.r0 + eq;
    if (Math.abs(v - truth) > READ_TOL + 1e-9) {
      setFeedback(!level && Math.abs(v - apparent) <= READ_TOL + 1e-9
        ? `Parallax error: your eye is ${Math.abs(eyeOffsetCm).toFixed(0)} cm ${eyeOffsetCm > 0 ? 'above' : 'below'} the pointer. Drag the eye marker level with the pointer and read again.`
        : 'Not quite. Count the big (cm) marks, then the small (mm) marks below them, with your eye level with the pointer.');
      return;
    }
    const value = Math.round(v * 10) / 10;
    setReadings(r => ({ ...r, [n]: { ...r[n], [slot]: value } }));
    setEntry('');
    setFeedback(`Recorded ${value.toFixed(1)} cm for ${n * SLOT_G} g (${dir}).`);
  };

  /* Eye marker: drag vertically to bring your line of sight level with the pointer. */
  const moveEye = (y: number) => setEyeY(Math.max(SC_TOP - 4, Math.min(BENCH_Y - 30, y)));

  /* Derived table + result from the student's own readings */
  const loads = Array.from({ length: maxN + 1 }, (_, i) => i).filter(i => readings[i]);
  const meanOf = (r: Reading): number | null => {
    const vals = [r.load, r.unload].filter((v): v is number => v !== undefined);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const zeroMean = readings[0] ? meanOf(readings[0]) : null;
  const rows = loads.map((i, idx) => {
    const r = readings[i], m = meanOf(r);
    const x = m !== null && zeroMean !== null ? m - zeroMean : null;
    return [idx + 1, i * SLOT_G, r.load?.toFixed(1) ?? '—', r.unload?.toFixed(1) ?? '—', m?.toFixed(2) ?? '—',
      x === null ? '—' : x.toFixed(2), ((i * SLOT_G) / 1000 * G).toFixed(3)];
  });
  const complete = loads.filter(i => readings[i].load !== undefined && readings[i].unload !== undefined);
  const pts: Pt[] = zeroMean === null ? [] : complete.map(i => ({ x: ((meanOf(readings[i]) ?? 0) - zeroMean) / 100, y: (i * SLOT_G) / 1000 * G }));
  const fitK = (() => {
    const p = pts.filter(q => q.y <= (spring.maxLoad / 1000) * G + 1e-9);
    if (p.length < 3) return null;
    const mx = p.reduce((a, q) => a + q.x, 0) / p.length, my = p.reduce((a, q) => a + q.y, 0) / p.length;
    const sxx = p.reduce((a, q) => a + (q.x - mx) ** 2, 0);
    return sxx > 0 ? p.reduce((a, q) => a + (q.x - mx) * (q.y - my), 0) / sxx : null;
  })();
  const zeroShift = readings[0]?.load !== undefined && readings[0]?.unload !== undefined ? readings[0].unload - readings[0].load : 0;
  const done = dir === 'unloading' && n === 0 && readings[0]?.unload !== undefined;

  const step = !ready ? 0 : done ? 6 : dir === 'unloading' ? 4 : readings[0]?.load === undefined ? 1 : recordedHere ? 2 : 3;

  const hint = !ready
    ? `Set up the apparatus: drag each item from the shelf onto its glowing outline (${kit.count}/${kit.total} placed).`
    : !settled
      ? 'The hanger is oscillating. Wait for it to come to rest before reading the pointer.'
      : !recordedHere
        ? !level
          ? 'Drag the eye marker (right of the scale) until your line of sight is level with the pointer, then read it.'
          : `Read the pointer on the magnified scale (to 0.1 cm), type it and press “Record reading” (${dir}, ${n * SLOT_G} g).`
        : dir === 'loading'
          ? n >= TRAY_COUNT
            ? 'All masses are on the hanger. Press “Begin unloading”.'
            : n >= 4
              ? 'Drag another 50 g mass onto the hanger, or press “Begin unloading” to take readings while removing masses.'
              : 'Drag one 50 g slotted mass from the box onto the hanger (or focus it and press Enter).'
          : n > 0
            ? 'Lift the top mass off the hanger and drop it back in the box, then read the pointer again.'
            : 'All readings done. Study the F–x graph and the spring constant below.';

  const hangerPlaced = kit.placed.hanger;
  const springEnd = hangerPlaced ? pointerY : yOf(session.r0) - 8;

  return (
    <LabShell
      title="Hooke's Law — Spring Constant"
      subtitle="Set up the spring, load it in 50 g steps reading the pointer at eye level, then unload. The slope of F vs x gives k."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={step}
      hint={hint}
      onReset={() => { reset(); kit.reset(); setEyeY(SC_TOP + 30); }}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${ready ? BENCH_Y + 30 : H}`} className="w-full h-auto select-none" role="group" aria-label="Spring hanging beside a vertical metre scale with a box of slotted masses">
          <LabDefs />
          <LabWall width={W} height={H} />
          <LabTable y={BENCH_Y} width={W} height={H - BENCH_Y} />

          {kit.placed.stand && (
            <g filter="url(#lk-shadow)">
              <rect x={90} y={BENCH_Y - 10} width={150} height={10} rx={2} fill="url(#lk-metal)" />
              <rect x={110} y={18} width={7} height={BENCH_Y - 26} fill="url(#lk-metal)" />
              <rect x={110} y={24} width={SX - 100} height={7} fill="url(#lk-metal)" />
              {kit.placed.scale && <rect x={SCX - 6} y={SC_TOP - 14} width={56} height={6} fill="url(#lk-metal)" />}
            </g>
          )}
          {kit.placed.scale && <MetreScale />}
          {kit.placed.spring && <SpringCoil y1={springEnd} color={spring.color} />}

          {hangerPlaced && (
            <g>
              <line x1={SX} y1={pointerY} x2={SCX + 2} y2={pointerY} stroke={LAB_COLORS.red} strokeWidth={1.6} />
              <path d={`M${SCX - 6} ${pointerY - 3} L${SCX + 2} ${pointerY} L${SCX - 6} ${pointerY + 3}Z`} fill={LAB_COLORS.red} />
              <line x1={SX} y1={pointerY} x2={SX} y2={pointerY + 78} stroke="#52606D" strokeWidth={2.5} />
              <rect x={SX - 24} y={pointerY + 76} width={48} height={5} rx={2} fill="#52606D" />
              {Array.from({ length: n }).map((_, i) => <SlottedMass key={i} x={SX} y={pointerY + 76 - i * 8} />)}
              <text x={SX - 30} y={pointerY + 96} fontSize={10} fill={LAB_COLORS.muted}>hanger · {n * SLOT_G} g</text>
              {hover === 'hanger' && <rect x={SX - 34} y={pointerY + 6} width={68} height={82} rx={8} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2} strokeDasharray="5 3" />}
              {overLimit && <text x={SX - 100} y={pointerY + 116} fontSize={11} fontWeight={700} fill={LAB_COLORS.red}>Beyond elastic limit!</text>}
            </g>
          )}

          {/* Box of slotted masses */}
          {kit.placed.masses && (
            <g>
              <rect x={TRAY_ZONE.x} y={BENCH_Y - 14} width={TRAY_ZONE.w} height={14} rx={3} fill="#CBD5E1" stroke={hover === 'tray' ? LAB_COLORS.emerald : '#94A3B8'} strokeWidth={hover === 'tray' ? 2.5 : 1} />
              {Array.from({ length: Math.max(0, TRAY_COUNT - n - 1) }).map((_, i) => <SlottedMass key={i} x={530} y={BENCH_Y - 14 - i * 8} />)}
              <text x={TRAY_ZONE.x + 100} y={BENCH_Y + 22} textAnchor="middle" fontSize={10} fill="#FFF7ED">Slotted masses (50 g ± 0.5 g) · {TRAY_COUNT - n} left</text>
              {ready && n < TRAY_COUNT && (
                <Draggable svgRef={svgRef} {...TRAY_REST} disabled={!canAdd} label="50 gram slotted mass: put on hanger"
                  onDrag={p => setHover(pointInRect(p, { x: SX - 60, y: pointerY, w: 120, h: 110 }) ? 'hanger' : null)}
                  onDrop={p => { setHover(null); if (isKey(p, TRAY_REST) || pointInRect(p, { x: SX - 60, y: pointerY, w: 120, h: 110 })) addMass(); }}>
                  <SlottedMass x={0} y={0} />
                  <text y={-12} textAnchor="middle" fontSize={9} fill={LAB_COLORS.navy}>50 g</text>
                </Draggable>
              )}
            </g>
          )}
          {ready && n > 0 && dir === 'unloading' && (
            <Draggable svgRef={svgRef} x={SX} y={pointerY + 76 - (n - 1) * 8} disabled={!canRemove} label="Top mass on hanger: lift off into the box"
              onDrag={p => setHover(pointInRect(p, TRAY_ZONE) ? 'tray' : null)}
              onDrop={p => { setHover(null); if (isKey(p, { x: SX, y: pointerY + 76 - (n - 1) * 8 }) || pointInRect(p, TRAY_ZONE)) removeMass(); }}>
              <rect x={-22} y={-10} width={44} height={12} fill="transparent" stroke={canRemove ? LAB_COLORS.emerald : 'none'} strokeDasharray="3 2" />
            </Draggable>
          )}

          {/* Student's eye: drag to the pointer's level to avoid parallax */}
          {ready && (
            <g>
              <line x1={EYE_X} y1={SC_TOP - 4} x2={EYE_X} y2={BENCH_Y - 30} stroke={LAB_COLORS.line} strokeDasharray="2 4" />
              <line x1={EYE_X - 14} y1={eyeY} x2={SCX + 2} y2={pointerY} stroke={level ? LAB_COLORS.emerald : '#D97706'} strokeWidth={1.2} strokeDasharray="4 3" />
              <g role="slider" tabIndex={0} aria-label="Eye position: drag or use arrow keys to bring it level with the pointer"
                aria-valuemin={0} aria-valuemax={40} aria-valuenow={Math.round((eyeY - SC_TOP) / PX)}
                className="lab-draggable" style={{ cursor: 'ns-resize', touchAction: 'none', outline: 'none' }}
                onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); eyeDrag.current = true; moveEye(toSvg(e.clientX, e.clientY).y); }}
                onPointerMove={e => { if (eyeDrag.current) moveEye(toSvg(e.clientX, e.clientY).y); }}
                onPointerUp={() => { eyeDrag.current = false; }}
                onPointerCancel={() => { eyeDrag.current = false; }}
                onKeyDown={e => {
                  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); moveEye(eyeY + (e.key === 'ArrowDown' ? 1 : -1) * (e.shiftKey ? 9 : 3)); }
                }}>
                <rect x={EYE_X - 24} y={eyeY - 16} width={56} height={32} fill="transparent" />
                <ellipse cx={EYE_X} cy={eyeY} rx={14} ry={8} fill="#FFFFFF" stroke={LAB_COLORS.navy} strokeWidth={1.4} />
                <circle cx={EYE_X - 4} cy={eyeY} r={4.2} fill={LAB_COLORS.navy} />
                <text x={EYE_X + 18} y={eyeY + 4} fontSize={9} fontWeight={700} fill={level ? LAB_COLORS.emerald : '#B45309'}>eye</text>
              </g>
            </g>
          )}

          {ready && <Magnifier apparent={apparent} level={level} />}
          {ready && (
            <text x={MG.x + 14} y={MG.y + MG.h + 22} fontSize={11} fontWeight={600} fill={settled ? LAB_COLORS.emerald : '#B45309'}>
              {settled ? 'Hanger at rest — take the reading' : 'Oscillating…'}
            </text>
          )}

          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setFeedback} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} />}
          <Panel title="Spring" icon={<Weight size={14} />}>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(SPRINGS) as SpringId[]).map(id => (
                <LabButton key={id} active={id === springId} onClick={() => reset(id)}>{SPRINGS[id].name.split(' ')[0]}</LabButton>
              ))}
            </div>
            <p className="text-xs mt-2" style={{ color: LAB_COLORS.muted }}>Elastic limit of this spring ≈ {spring.maxLoad} g of slotted load. Changing spring restarts the readings.</p>
            <ReadoutGrid>
              <div className="mt-3"><Readout label="Load" value={n * SLOT_G} unit="g" tone={overLimit ? 'bad' : 'default'} /></div>
              <div className="mt-3"><Readout label="Mode" value={dir === 'loading' ? 'Loading' : 'Unloading'} /></div>
            </ReadoutGrid>
            {dir === 'loading' && (
              <LabButton className="w-full mt-3" disabled={n < 4 || !recordedHere} onClick={() => { setDir('unloading'); setFeedback('Now record the reading at maximum load again, then remove masses one at a time.'); }}>
                Begin unloading
              </LabButton>
            )}
          </Panel>
          <Panel title="Read the pointer" icon={<Eye size={14} />}>
            <div className="flex gap-2">
              <input type="number" step={0.1} min={0} max={40} inputMode="decimal" aria-label="Pointer reading in cm"
                className="w-full rounded-xl px-3 py-2 text-sm border" style={{ borderColor: LAB_COLORS.line }}
                value={entry} onChange={e => setEntry(e.target.value)} placeholder="cm"
                onKeyDown={e => { if (e.key === 'Enter') record(); }} disabled={!ready || recordedHere} />
              <LabButton variant="primary" onClick={record} disabled={!ready || recordedHere || !settled}>Record reading</LabButton>
            </div>
            {feedback && <p className="text-xs mt-2" style={{ color: LAB_COLORS.muted }}>{feedback}</p>}
          </Panel>
          <Panel title="F vs x graph">
            <FxGraph pts={pts} k={fitK} />
          </Panel>
        </>
      }
      bottom={
        <>
          {fitK !== null && (
            <ResultBanner title={`Spring constant k ≈ ${fitK.toFixed(1)} N/m`}>
              Slope of your best-fit F–x line (within the elastic limit, {pts.length} points with both loading and unloading readings, F = mg with g = {G} m/s²).
              {' '}The points lie on a straight line through the origin, so F ∝ x — Hooke's law is verified.
              {done && Math.abs(zeroShift) >= 0.2 && <> {' '}Your unloaded zero reading moved by {zeroShift.toFixed(1)} cm: the spring was stretched beyond its elastic limit and has a permanent set.</>}
              {' '}Calibrated value for this spring: {spring.k} N/m (error {(Math.abs(fitK - spring.k) / spring.k * 100).toFixed(1)} %; slotted masses are only 50 g ± 0.5 g and readings are to ± 0.1 cm).
            </ResultBanner>
          )}
          <ObservationTable
            columns={['S.No.', 'Load m (g)', 'Reading loading (cm)', 'Reading unloading (cm)', 'Mean reading (cm)', 'Extension x (cm)', 'F = mg (N)']}
            rows={rows}
            onClear={() => reset()}
            emptyText="Set up the apparatus, then read the pointer with no slotted mass and press “Record reading”."
          />
        </>
      }
    />
  );
};

export default HookesLawLab;
