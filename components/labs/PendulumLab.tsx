import React, { useRef, useState } from 'react';
import { Timer, Ruler, Gauge } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, SliderControl, LAB_COLORS,
  LabDefs, useSvgPoint, useAnimationFrame,
  AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, type ShelfItem,
} from '../labkit';

/* ── Physics model ────────────────────────────────────────────────────────────
 * Full non-linear equation θ'' = −(g/L)·sin θ − 2γ·θ', integrated with small
 * semi-implicit Euler sub-steps. The stopwatch runs in simulated time, so
 * readings stay correct at any playback speed. g = 9.78 m/s² (Bengaluru).
 */

const G_TRUE = 9.78;
const DAMPING = 0.02; // s⁻¹ (air drag, optional)
const OSC_TARGET = 20;
const MIN_READINGS = 3;
const TARGET_READINGS = 6;
const SAFE_DEG = 10;
const MAX_DEG = 25;
const STEPS = ['Set up apparatus', 'Set length L', 'Displace < 10° & release', `Time ${OSC_TARGET} oscillations`, 'Record L and t', `Repeat (${TARGET_READINGS} lengths)`, 'L–T² graph → g'];

const W = 800, H = 560;
const SHELF = { x: 16, y: 468, w: 768, h: 84 };
const PX0 = 300, PY0 = 46, CM = 3.0; // pivot and px per cm
const BENCH_Y = 432;
const SW = { x: 540, y: 24, w: 236, h: 150 };
const GR = { x: 556, y: 224, w: 210, h: 170 };
const T2_MAX = 5.2, L_MAX = 125;

type Phase = 'rest' | 'held' | 'swinging';
type Speed = 1 | 2 | 4;
interface Reading { L: number; t: number; T: number; T2: number; amp: number }
interface Sim { theta: number; omega: number; swT: number; count: number; running: boolean; cross: number[]; zero: number | null }
/** Student's reaction-time errors, measured against the bob's true mean-position crossings. */
interface Lag { start: number; stop: number }

const fmtTime = (s: number) => {
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${r.toFixed(2).padStart(5, '0')}`;
};

/** Least-squares straight line y = a + b·x. */
function fitLine(pts: { x: number; y: number }[]): { a: number; b: number } | null {
  const n = pts.length;
  if (n < 2) return null;
  const sx = pts.reduce((s, p) => s + p.x, 0), sy = pts.reduce((s, p) => s + p.y, 0);
  const sxx = pts.reduce((s, p) => s + p.x * p.x, 0), sxy = pts.reduce((s, p) => s + p.x * p.y, 0);
  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-9) return null;
  const b = (n * sxy - sx * sy) / den;
  return { a: (sy - b * sx) / n, b };
}

/* ── Apparatus shelf: the student builds the set-up before any timing ───── */
const ITEMS: ShelfItem[] = [
  { id: 'stand', name: 'Clamp stand', slot: { x: 56, y: 20, w: 160, h: BENCH_Y - 18 },
    icon: <g><rect x={-26} y={20} width={52} height={7} rx={2} fill="#334E68" /><rect x={-20} y={-26} width={5} height={46} fill="#9AA5B1" /><rect x={-20} y={-26} width={40} height={5} fill="#9AA5B1" /></g>,
    hint: 'The clamp stand stands on the table at the left, with its arm reaching over the bench.' },
  { id: 'bob', name: 'Bob on thread', requires: ['stand'], slot: { x: PX0 - 40, y: PY0, w: 80, h: 330 },
    icon: <g><line x1={0} y1={-26} x2={0} y2={10} stroke="#334E68" /><circle cx={0} cy={16} r={10} fill="#64748B" /></g>,
    hint: 'Hang the bob from the split cork in the clamp — the thread must hang freely from the pivot.' },
  { id: 'scale', name: 'Metre scale', requires: ['stand'], slot: { x: PX0 - 136, y: PY0, w: 42, h: 330 },
    icon: <g><rect x={-6} y={-28} width={12} height={56} fill="#FEF9C3" stroke="#CA8A04" />{[0, 1, 2, 3, 4, 5].map(i => <line key={i} x1={-6} x2={0} y1={-24 + i * 10} y2={-24 + i * 10} stroke="#713F12" />)}</g>,
    hint: 'Clamp the metre scale vertically beside the thread so its zero is level with the point of suspension.' },
  { id: 'watch', name: 'Stopwatch', slot: { x: SW.x - 10, y: SW.y - 20, w: SW.w + 20, h: SW.h + 30 },
    icon: <g><circle r={20} fill="#FFFFFF" stroke="#334E68" strokeWidth={2} /><rect x={-4} y={-28} width={8} height={7} fill="#334E68" /><line x1={0} y1={0} x2={0} y2={-13} stroke={LAB_COLORS.red} strokeWidth={2} /></g>,
    hint: 'Keep the stopwatch on the table at the right, where you can watch the bob and the watch together.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

const PendulumLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const sim = useRef<Sim>({ theta: 0, omega: 0, swT: 0, count: 0, running: false, cross: [], zero: null });
  const [, setFrame] = useState(0);
  const [L, setL] = useState(100);
  const [phase, setPhase] = useState<Phase>('rest');
  const [amp, setAmp] = useState(0);
  const [speed, setSpeed] = useState<Speed>(1);
  const [damped, setDamped] = useState(false);
  const [stopped, setStopped] = useState<{ t: number; n: number; lag: Lag | null } | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [msg, setMsg] = useState('');

  const s = sim.current;
  const kit = useAssembly(ITEM_IDS);
  const ready = kit.done;
  const rerender = () => setFrame(f => (f + 1) % 1_000_000);

  useAnimationFrame(dt => {
    const total = dt * speed;
    const n = Math.max(1, Math.ceil(total / 0.002));
    const h = total / n, Lm = L / 100, gam = damped ? DAMPING : 0;
    for (let i = 0; i < n; i++) {
      if (phase === 'swinging') {
        const prev = s.theta;
        s.omega += (-(G_TRUE / Lm) * Math.sin(s.theta) - 2 * gam * s.omega) * h;
        s.theta += s.omega * h;
        if (s.running && prev < 0 && s.theta >= 0) {
          /* interpolate the exact crossing instant inside the sub-step */
          const tc = s.swT + h * (-prev / (s.theta - prev));
          /* a crossing just after pressing START is the "zero" crossing, not oscillation 1 */
          if (s.cross.length === 0 && s.zero === null && tc < 0.25 * 2 * Math.PI * Math.sqrt(Lm / G_TRUE)) s.zero = tc;
          else { s.count += 1; s.cross.push(tc); }
        }
      }
      if (s.running) s.swT += h;
    }
    rerender();
  }, phase === 'swinging' || s.running);

  /* Bob: drag to displace, release to swing. Arrow keys + Enter for keyboard users. */
  const Lpx = L * CM;
  const bob = { x: PX0 + Lpx * Math.sin(s.theta), y: PY0 + Lpx * Math.cos(s.theta) };
  const setHeld = (th: number) => {
    const lim = (MAX_DEG * Math.PI) / 180;
    s.theta = Math.max(-lim, Math.min(lim, th));
    s.omega = 0;
    setPhase('held');
    rerender();
  };
  const release = () => {
    const deg = Math.abs((s.theta * 180) / Math.PI);
    if (deg < 0.5) { s.theta = 0; setPhase('rest'); return; }
    setAmp(deg);
    setPhase('swinging');
    setMsg(deg > SAFE_DEG ? `Amplitude ${deg.toFixed(0)}° is too large: T = 2π√(L/g) holds only for small angles (sin θ ≈ θ). Stop, and release from below 10°.` : '');
  };
  const onBobDown = (e: React.PointerEvent<SVGGElement>) => {
    if (!ready) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toSvg(e.clientX, e.clientY);
    setHeld(Math.atan2(p.x - PX0, p.y - PY0));
  };
  const onBobMove = (e: React.PointerEvent<SVGGElement>) => {
    if (phase !== 'held' || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const p = toSvg(e.clientX, e.clientY);
    setHeld(Math.atan2(p.x - PX0, p.y - PY0));
  };
  const onBobUp = (e: React.PointerEvent<SVGGElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (phase === 'held') release();
  };
  const onBobKey = (e: React.KeyboardEvent<SVGGElement>) => {
    const d = (Math.PI / 180) * (e.shiftKey ? 5 : 1);
    if (e.key === 'ArrowLeft') { e.preventDefault(); setHeld((phase === 'held' ? s.theta : 0) - d); }
    if (e.key === 'ArrowRight') { e.preventDefault(); setHeld((phase === 'held' ? s.theta : 0) + d); }
    if ((e.key === 'Enter' || e.key === ' ') && phase === 'held') { e.preventDefault(); release(); }
  };

  const stopBob = () => { s.theta = 0; s.omega = 0; setPhase('rest'); setAmp(0); rerender(); };
  const resetWatch = () => { s.running = false; s.swT = 0; s.count = 0; s.cross = []; s.zero = null; setStopped(null); rerender(); };
  /** Start lag = how long after a → crossing the watch was started; stop lag = how long after the last counted crossing it was stopped. */
  const measureLag = (): Lag | null => {
    const c = s.cross;
    if (c.length < 2) return null;
    const Tm = (c[c.length - 1] - c[0]) / (c.length - 1);
    const start = s.zero !== null ? -s.zero : Tm - c[0];
    return { start, stop: s.swT - c[c.length - 1] };
  };
  const toggleWatch = () => {
    if (!ready) { setMsg('Finish setting up the apparatus first.'); return; }
    if (s.running) {
      s.running = false;
      const lag = measureLag();
      setStopped({ t: s.swT, n: s.count, lag });
      const lagMsg = lag ? ` Reaction check: you started ${Math.abs(lag.start).toFixed(2)} s ${lag.start >= 0 ? 'after' : 'before'} the bob crossed the mark and stopped ${lag.stop.toFixed(2)} s after the ${s.count}th crossing (net timing error ${(lag.stop - lag.start >= 0 ? '+' : '')}${(lag.stop - lag.start).toFixed(2)} s).` : '';
      setMsg(s.count === OSC_TARGET ? lagMsg.trim() : `You stopped after ${s.count} oscillations, not ${OSC_TARGET}. Reset the stopwatch and time again.`);
    } else {
      if (phase !== 'swinging') { setMsg('Set the pendulum swinging first, then start the stopwatch as the bob passes the mean-position mark.'); return; }
      if (stopped) { s.swT = 0; s.count = 0; s.cross = []; s.zero = null; setStopped(null); }
      s.running = true;
      setMsg('');
    }
    rerender();
  };
  const changeLength = (v: number) => { setL(v); stopBob(); resetWatch(); setMsg(''); };
  /* Thread grip at the split cork: drag up/down to pull thread through the cork (1 cm steps). */
  const grip = useRef<{ y0: number; L0: number } | null>(null);
  const onGripDown = (e: React.PointerEvent<SVGGElement>) => {
    if (!ready || phase !== 'rest') { setMsg(phase !== 'rest' ? 'Stop the bob before changing the length.' : 'Finish setting up the apparatus first.'); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    grip.current = { y0: toSvg(e.clientX, e.clientY).y, L0: L };
  };
  const onGripMove = (e: React.PointerEvent<SVGGElement>) => {
    if (!grip.current) return;
    const dy = toSvg(e.clientX, e.clientY).y - grip.current.y0;
    const v = Math.max(50, Math.min(120, Math.round(grip.current.L0 + dy / CM)));
    if (v !== L) { setL(v); resetWatch(); }
  };
  const onGripUp = () => { grip.current = null; };

  const canRecord = !!stopped && stopped.n === OSC_TARGET && amp <= SAFE_DEG;
  const record = () => {
    if (!stopped) return;
    const t = Math.round(stopped.t * 100) / 100, T = t / OSC_TARGET;
    setReadings(r => [...r, { L, t, T, T2: T * T, amp }]);
    resetWatch();
    const same = readings.some(r => r.L === L);
    setMsg(`${same ? 'Note: you already have a reading at this length. ' : ''}Recorded. Now change the length (slider) and repeat.`);
  };

  /* Results from the student's readings */
  const pts = readings.map(r => ({ x: r.T2, y: r.L / 100 }));
  const distinctL = new Set(readings.map(r => r.L)).size;
  const fit = distinctL >= 2 ? fitLine(pts) : null;
  const gGraph = fit ? 4 * Math.PI ** 2 * fit.b : 0;
  const gMean = readings.length ? readings.reduce((a, r) => a + (4 * Math.PI ** 2 * (r.L / 100)) / r.T2, 0) / readings.length : 0;
  const showResult = readings.length >= MIN_READINGS && distinctL >= MIN_READINGS && fit !== null;
  const errPct = (Math.abs(gGraph - G_TRUE) / G_TRUE) * 100;
  const liveDeg = (s.theta * 180) / Math.PI;
  /* Present amplitude from energy: cos θₐ = cos θ − ω²L / 2g. */
  const curAmpDeg = phase === 'swinging'
    ? (Math.acos(Math.max(-1, Math.min(1, Math.cos(s.theta) - (s.omega ** 2 * (L / 100)) / (2 * G_TRUE)))) * 180) / Math.PI
    : Math.abs(liveDeg);

  const stepIdx = !ready ? 0 : readings.length >= TARGET_READINGS && showResult ? 7
    : canRecord ? 4 : phase === 'swinging' ? 3 : phase === 'held' ? 2 : readings.length > 0 ? 5 : 1;

  const hint = (() => {
    if (!ready) return `Set up the apparatus: drag each item from the shelf at the bottom onto its glowing outline (${kit.count}/${kit.total} placed).`;
    if (phase === 'rest') return readings.length >= TARGET_READINGS
      ? 'Six lengths done. Read g from the slope of your L–T² graph below.'
      : readings.length > 0
        ? `Change the length (now ${L} cm) with the slider, then drag the bob sideways a little (< 10°) and let go.`
        : 'Effective length L is set with the slider. Drag the bob sideways by a small angle (< 10°) and release it (or focus the bob, use ← → and press Enter).';
    if (phase === 'held') return Math.abs(liveDeg) > SAFE_DEG
      ? `${Math.abs(liveDeg).toFixed(0)}° is too large — bring it below 10° before releasing.`
      : `Displaced by ${Math.abs(liveDeg).toFixed(1)}°. Let go to release.`;
    if (amp > SAFE_DEG && !s.running && !stopped) return 'Amplitude is above 10°. Press “Stop bob” and release again from a smaller angle.';
    if (!s.running && !stopped) return `Start the stopwatch exactly as the bob crosses the green mean-position mark moving →. Each later → crossing counts one oscillation.`;
    if (s.running) return `Counting… stop the watch exactly when the count reaches ${OSC_TARGET} (${s.count}/${OSC_TARGET}).`;
    if (stopped && stopped.n === OSC_TARGET && amp > SAFE_DEG) return `This timing was taken at ${amp.toFixed(0)}° amplitude — too large for T = 2π√(L/g). Stop the bob, release it from below 10° and time again.`;
    if (canRecord) return `Time for ${OSC_TARGET} oscillations = ${stopped?.t.toFixed(2)} s. Press “Record reading”.`;
    return 'Reset the stopwatch and time again.';
  })();

  /* Graph mapping */
  const gx = (t2: number) => GR.x + (t2 / T2_MAX) * GR.w;
  const gy = (Lcm: number) => GR.y + GR.h - (Lcm / L_MAX) * GR.h;

  return (
    <LabShell
      title="Simple Pendulum — Acceleration due to Gravity"
      subtitle="Release the bob from a small angle, time 20 oscillations with the stopwatch, repeat for several lengths and find g from the slope of the L–T² graph."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={stepIdx}
      hint={hint}
      onReset={() => { stopBob(); resetWatch(); setReadings([]); setL(100); setMsg(''); kit.reset(); }}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${ready ? BENCH_Y + 26 : H}`} className="w-full h-auto select-none" role="group" aria-label="Simple pendulum bench">
          <LabDefs />
          <defs>
            <radialGradient id="pd-bob" cx="0.35" cy="0.3"><stop offset="0" stopColor="#E2E8F0" /><stop offset="1" stopColor="#475569" /></radialGradient>
          </defs>
          <LabWall width={W} height={H} />
          <LabTable y={BENCH_Y} width={W} height={H - BENCH_Y} />

          {/* Clamp stand */}
          {kit.placed.stand && <g filter="url(#lk-shadow)">
            <rect x={60} y={BENCH_Y - 12} width={150} height={12} rx={3} fill="#334E68" />
            <rect x={84} y={PY0 - 22} width={10} height={BENCH_Y - PY0 + 10} fill="url(#lk-metal)" stroke="#64748B" />
            <rect x={84} y={PY0 - 16} width={PX0 - 74} height={8} rx={2} fill="url(#lk-metal)" stroke="#64748B" />
            <path d={`M${PX0 - 12} ${PY0 - 18} h24 l-6 18 h-12 Z`} fill="#B45309" stroke="#78350F" strokeWidth={0.8} />
          </g>}

          {/* Metre scale beside the thread */}
          {kit.placed.scale && <>
          <g aria-hidden>
            <rect x={PX0 - 128} y={PY0} width={26} height={L_MAX * CM} fill="#FEF9C3" stroke="#CA8A04" strokeOpacity={0.5} />
            {Array.from({ length: L_MAX + 1 }, (_, c) => (
              <line key={c} x1={PX0 - 102} x2={PX0 - 102 - (c % 10 === 0 ? 12 : c % 5 === 0 ? 8 : 4)} y1={PY0 + c * CM} y2={PY0 + c * CM} stroke="#713F12" strokeWidth={0.6} />
            ))}
            {Array.from({ length: L_MAX / 10 + 1 }, (_, i) => (
              <text key={i} x={PX0 - 125} y={PY0 + i * 10 * CM + 3} fontSize={8} fill="#713F12">{i * 10}</text>
            ))}
            <line x1={PX0 - 100} x2={PX0 - 16} y1={PY0 + Lpx} y2={PY0 + Lpx} stroke={LAB_COLORS.blue} strokeDasharray="3 3" />
            <text x={PX0 + 14} y={PY0 + Lpx + 34} fontSize={10} fontWeight={700} fill={LAB_COLORS.blue}>L = {L} cm</text>
          </g>

          </>}

          {/* Mean-position fiducial mark */}
          {kit.placed.bob && <>
          <line x1={PX0} x2={PX0} y1={PY0 + Lpx + 22} y2={PY0 + Lpx + 40} stroke={LAB_COLORS.emerald} strokeWidth={3} />
          <path d={`M${PX0 - 6} ${PY0 + Lpx + 46} h12 l-6 -6 Z`} fill={LAB_COLORS.emerald} />

          {/* Thread + bob */}
          <line x1={PX0} y1={PY0} x2={bob.x} y2={bob.y} stroke="#334E68" strokeWidth={1.4} />
          {phase === 'held' && (
            <path d={`M${PX0} ${PY0 + 60} A60 60 0 0 ${s.theta > 0 ? 0 : 1} ${PX0 + 60 * Math.sin(s.theta)} ${PY0 + 60 * Math.cos(s.theta)}`}
              fill="none" stroke={Math.abs(liveDeg) > SAFE_DEG ? LAB_COLORS.red : LAB_COLORS.emerald} strokeWidth={2} />
          )}
          {phase === 'held' && <text x={PX0 + (s.theta > 0 ? 14 : -50)} y={PY0 + 86} fontSize={12} fontWeight={700} fill={Math.abs(liveDeg) > SAFE_DEG ? LAB_COLORS.red : LAB_COLORS.emerald}>{Math.abs(liveDeg).toFixed(1)}°</text>}
          <line x1={PX0} x2={PX0} y1={PY0} y2={PY0 + Lpx} stroke="#94A3B8" strokeDasharray="2 4" />
          <g onPointerDown={onBobDown} onPointerMove={onBobMove} onPointerUp={onBobUp} onPointerCancel={onBobUp} onKeyDown={onBobKey}
            tabIndex={0} role="slider" aria-label="Pendulum bob: arrow keys displace, Enter releases" aria-valuemin={-MAX_DEG} aria-valuemax={MAX_DEG}
            aria-valuenow={Math.round(liveDeg)} className="lab-draggable" style={{ cursor: phase === 'held' ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none' }}>
            <circle cx={bob.x} cy={bob.y} r={26} fill="transparent" />
            <circle cx={bob.x} cy={bob.y} r={14} fill="url(#pd-bob)" stroke="#1F2933" strokeWidth={1} filter="url(#lk-shadow)" />
            <rect x={bob.x - 2} y={bob.y - 19} width={4} height={6} fill="#64748B" />
          </g>

            {phase === 'rest' && ready && (
              <g onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={onGripUp}
                tabIndex={0} role="slider" aria-label="Thread length: drag down to lengthen, arrow keys adjust" aria-valuemin={50} aria-valuemax={120} aria-valuenow={L}
                onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); changeLength(Math.max(50, Math.min(120, L + (e.key === 'ArrowDown' ? 1 : -1)))); } }}
                className="lab-draggable" style={{ cursor: 'ns-resize', touchAction: 'none', outline: 'none' }}>
                <rect x={PX0 + 14} y={PY0 + 4} width={64} height={20} rx={10} fill="#FFFFFF" stroke={LAB_COLORS.blue} />
                <text x={PX0 + 46} y={PY0 + 18} textAnchor="middle" fontSize={10} fontWeight={700} fill={LAB_COLORS.blue}>↕ thread</text>
              </g>
            )}
          </>}

          {/* Stopwatch */}
          {kit.placed.watch && <g filter="url(#lk-shadow)">
            <rect x={SW.x} y={SW.y} width={SW.w} height={SW.h} rx={22} fill="#FFFFFF" stroke={s.running ? LAB_COLORS.emerald : LAB_COLORS.line} strokeWidth={s.running ? 2 : 1} />
            <g onClick={toggleWatch} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleWatch(); } }}
              tabIndex={0} role="button" aria-label={s.running ? 'Stop stopwatch' : 'Start stopwatch'} className="lab-draggable" style={{ cursor: 'pointer', outline: 'none' }}>
              <rect x={SW.x + SW.w / 2 - 22} y={SW.y - 14} width={44} height={18} rx={6} fill={s.running ? LAB_COLORS.red : LAB_COLORS.emerald} />
              <text x={SW.x + SW.w / 2} y={SW.y - 1} textAnchor="middle" fontSize={10} fontWeight={700} fill="#FFFFFF">{s.running ? 'STOP' : 'START'}</text>
            </g>
            <rect x={SW.x + 16} y={SW.y + 18} width={SW.w - 32} height={60} rx={10} fill="#ECFDF5" stroke="#A7F3D0" />
            <text x={SW.x + SW.w / 2} y={SW.y + 60} textAnchor="middle" fontSize={32} fontWeight={700} fill={LAB_COLORS.navy} style={{ fontFamily: 'var(--font-mono)' }}>{fmtTime(stopped ? stopped.t : s.swT)}</text>
            <text x={SW.x + 20} y={SW.y + 104} fontSize={12} fill={LAB_COLORS.muted}>Oscillations counted</text>
            <text x={SW.x + SW.w - 20} y={SW.y + 106} textAnchor="end" fontSize={22} fontWeight={700} fill={(stopped ? stopped.n : s.count) === OSC_TARGET ? LAB_COLORS.emerald : LAB_COLORS.navy} style={{ fontFamily: 'var(--font-mono)' }}>
              {stopped ? stopped.n : s.count}/{OSC_TARGET}
            </text>
            <text x={SW.x + 20} y={SW.y + 132} fontSize={10} fill={LAB_COLORS.faint}>Simulated time · speed ×{speed}</text>
          </g>

          }

          {/* Live L vs T² graph */}
          <g aria-label="L versus T squared graph">
            <rect x={GR.x - 40} y={GR.y - 22} width={GR.w + 56} height={GR.h + 58} rx={14} fill="#FFFFFF" stroke={LAB_COLORS.line} />
            <text x={GR.x - 28} y={GR.y - 6} fontSize={11} fontWeight={700} fill={LAB_COLORS.navy}>L (cm) vs T² (s²)</text>
            {[0, 1, 2, 3, 4, 5].map(v => (
              <g key={v}>
                <line x1={gx(v)} x2={gx(v)} y1={GR.y} y2={GR.y + GR.h} stroke={LAB_COLORS.line} />
                <text x={gx(v)} y={GR.y + GR.h + 14} textAnchor="middle" fontSize={9} fill={LAB_COLORS.muted}>{v}</text>
              </g>
            ))}
            {[0, 40, 80, 120].map(v => (
              <g key={v}>
                <line x1={GR.x} x2={GR.x + GR.w} y1={gy(v)} y2={gy(v)} stroke={LAB_COLORS.line} />
                <text x={GR.x - 6} y={gy(v) + 3} textAnchor="end" fontSize={9} fill={LAB_COLORS.muted}>{v}</text>
              </g>
            ))}
            <rect x={GR.x} y={GR.y} width={GR.w} height={GR.h} fill="none" stroke={LAB_COLORS.muted} strokeOpacity={0.5} />
            {fit && <line x1={gx(0)} y1={gy(fit.a * 100)} x2={gx(T2_MAX)} y2={gy((fit.a + fit.b * T2_MAX) * 100)} stroke={LAB_COLORS.emerald} strokeWidth={2} />}
            {readings.map((r, i) => <circle key={i} cx={gx(r.T2)} cy={gy(r.L)} r={4.5} fill={LAB_COLORS.blue} stroke="#FFFFFF" strokeWidth={1.5} />)}
            {fit && <text x={GR.x + GR.w - 4} y={GR.y + 14} textAnchor="end" fontSize={10} fontWeight={700} fill={LAB_COLORS.emerald}>slope = {(fit.b).toFixed(4)} m/s²</text>}
          </g>
          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} />}
          <Panel title="Pendulum" icon={<Ruler size={14} />}>
            <SliderControl label="Effective length L" value={L} min={50} max={120} step={1} unit="cm" onChange={changeLength} />
            <div className="grid grid-cols-2 gap-2 mt-3">
              <LabButton onClick={stopBob} disabled={phase === 'rest'}>Stop bob</LabButton>
              <LabButton active={damped} onClick={() => setDamped(d => !d)}>Air drag {damped ? 'on' : 'off'}</LabButton>
            </div>
            <div className="mt-3"><ReadoutGrid>
              <Readout label="Amplitude" value={curAmpDeg.toFixed(1)} unit="°" tone={curAmpDeg > SAFE_DEG ? 'bad' : curAmpDeg > 0 ? 'good' : 'default'} />
              <Readout label="State" value={phase === 'held' ? 'Held' : phase === 'swinging' ? 'Swinging' : 'At rest'} />
            </ReadoutGrid></div>
          </Panel>

          <Panel title="Stopwatch" icon={<Timer size={14} />}>
            <div className="grid grid-cols-2 gap-2">
              <LabButton variant={s.running ? 'danger' : 'primary'} onClick={toggleWatch}>{s.running ? 'Stop' : 'Start'}</LabButton>
              <LabButton onClick={resetWatch} disabled={s.running}>Reset</LabButton>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3">
              {([1, 2, 4] as Speed[]).map(v => <LabButton key={v} active={speed === v} onClick={() => setSpeed(v)}>×{v}</LabButton>)}
            </div>
            <p className="text-xs mt-2" style={{ color: LAB_COLORS.faint }}>Playback speed — the stopwatch keeps simulated time, but your reaction error grows at higher speed.</p>
            <LabButton variant="primary" className="w-full mt-3" disabled={!canRecord} onClick={record}>Record reading</LabButton>
          </Panel>

          <Panel title="Your readings" icon={<Gauge size={14} />}>
            <ReadoutGrid>
              <Readout label="Readings" value={`${readings.length}/${TARGET_READINGS}`} />
              <Readout label="g (graph)" value={fit ? gGraph.toFixed(2) : '—'} unit="m/s²" tone={fit ? 'good' : 'default'} />
            </ReadoutGrid>
          </Panel>
          {msg && <p className="text-sm px-1" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          {showResult && (
            <ResultBanner title={`g = ${gGraph.toFixed(2)} m/s² (from slope)`}>
              <p>Slope of L–T² graph = {fit?.b.toFixed(4)} m/s², so g = 4π² × slope = {gGraph.toFixed(2)} m/s². Mean of 4π²L/T² over your readings = {gMean.toFixed(2)} m/s².</p>
              <p>Accepted value at Bengaluru: {G_TRUE} m/s² → error {errPct.toFixed(1)} %. {Math.abs(fit?.a ?? 0) < 0.03 ? 'The line passes close to the origin, as T² = (4π²/g)·L predicts.' : 'The intercept is not near zero — check your lengths or timings.'}</p>
              {readings.length < TARGET_READINGS && <p>Add more lengths (aim for {TARGET_READINGS}) to improve the fit.</p>}
            </ResultBanner>
          )}
          <ObservationTable
            columns={['S.No.', 'L (cm)', `Time for ${OSC_TARGET} osc. (s)`, 'T (s)', 'T² (s²)']}
            rows={readings.map((r, i) => [i + 1, r.L, r.t.toFixed(2), r.T.toFixed(3), r.T2.toFixed(3)])}
            onClear={() => setReadings([])}
            emptyText={`Time ${OSC_TARGET} oscillations and press “Record reading”.`}
          />
        </>
      }
    />
  );
};

export default PendulumLab;
