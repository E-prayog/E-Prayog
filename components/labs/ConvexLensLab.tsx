import React, { useMemo, useRef, useState } from 'react';
import { Ruler, Eye, Calculator, Flame } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS, LabDefs,
  AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, seeded, type ShelfItem,
} from '../labkit';
import {
  OB, cmX, clamp, round1, round2, BenchRail, PrincipalAxis, Upright, useRailDrag, ScaleMagnifier,
  NumField, checkReading, IndexRod, InverseGraph, focalFromGraph,
} from './physics/OpticalBench';

/* ── Optics model ─────────────────────────────────────────────────────────────
 * Thin lens, New Cartesian convention: 1/v − 1/u = 1/f, u < 0, v > 0 for a real
 * image. In magnitudes 1/|u| + 1/|v| = 1/f. Defocus: a lens of aperture A gives
 * a blur circle of diameter A·|s − v|/v on a screen at distance s. The image
 * "looks sharp" once that circle is below ~0.6 mm, so focusing by eye leaves
 * a realistic ±0.3–0.5 cm uncertainty in v. Each saddle's index pointer is a
 * few mm off its optical surface: the index rod (20.0 cm) measures this.
 */

type LensId = 'A' | 'B';
const LENSES: Record<LensId, { name: string; f: number }> = {
  A: { name: 'Lens A', f: 15.0 },
  B: { name: 'Lens B', f: 12.0 },
};
const APERTURE = 4.0;      // cm
const BLUR_OK = 0.06;      // cm — blur circle the eye accepts as "sharp"
const FLAME_H = 2.5;       // cm
const ROD = 20.0;          // index rod length, cm
const LENS_AT = 50.0;      // lens saddle clamped at the 50 cm mark
const MIN_READINGS = 5;
const VS = 10;             // vertical px per cm above/below the axis
const STEPS = ['Set up apparatus', 'Index correction', 'Light candle', 'Focus a sharp image', 'Read scale & record', `${MIN_READINGS}+ readings`, 'Find f'];

type Phase = 'setup' | 'indexU' | 'indexV' | 'perform';
interface Reading { candle: number; screen: number; u: number; v: number; f: number }

/* ── Shelf ────────────────────────────────────────────────────────────────── */

const ITEMS: ShelfItem[] = [
  { id: 'lens', name: 'Convex lens + holder', slot: { x: cmX(LENS_AT) - 34, y: OB.AXIS_Y - 70, w: 68, h: OB.RAIL_Y - OB.AXIS_Y + 86 },
    icon: <g><path d="M0 -26 Q11 0 0 26 Q-11 0 0 -26 Z" fill="#BAE6FD" stroke="#0284C7" /><rect x={-2} y={26} width={4} height={8} fill="#64748B" /></g>,
    hint: 'The lens holder is clamped at the middle of the bench (50 cm mark).' },
  { id: 'candle', name: 'Candle (object)', requires: ['lens'], slot: { x: cmX(3), y: OB.AXIS_Y - 60, w: cmX(44) - cmX(3), h: OB.RAIL_Y - OB.AXIS_Y + 76 },
    icon: <g><rect x={-6} y={-10} width={12} height={34} fill="#FEF3C7" stroke="#D97706" /><path d="M0 -26 Q6 -16 0 -10 Q-6 -16 0 -26 Z" fill="#F59E0B" /></g>,
    hint: 'The candle is the object: it goes on the bench to the LEFT of the lens.' },
  { id: 'screen', name: 'White screen', requires: ['lens'], slot: { x: cmX(56), y: OB.AXIS_Y - 70, w: cmX(98) - cmX(56), h: OB.RAIL_Y - OB.AXIS_Y + 86 },
    icon: <g><rect x={-4} y={-26} width={8} height={44} fill="#F8FAFC" stroke="#64748B" /><rect x={-2} y={18} width={4} height={10} fill="#64748B" /></g>,
    hint: 'The screen catches the image: it goes to the RIGHT of the lens.' },
  { id: 'rod', name: 'Index rod', requires: ['lens', 'candle'], slot: { x: cmX(LENS_AT - ROD) - 6, y: OB.AXIS_Y - 22, w: ROD * OB.PX + 12, h: 44 },
    icon: <g><rect x={-30} y={-2} width={60} height={4} rx={2} fill="#94A3B8" stroke="#475569" /></g>,
    hint: 'Lay the index rod along the axis, with one end touching the lens.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Drawing pieces ───────────────────────────────────────────────────────── */

const FlamePath: React.FC<{ x: number; base: number; h: number; flip?: boolean }> = ({ x, base, h, flip }) => {
  const s = flip ? 1 : -1;
  return (
    <g>
      <path d={`M${x} ${base + s * h} C${x + h * 0.34} ${base + s * h * 0.5} ${x + h * 0.34} ${base} ${x} ${base} C${x - h * 0.34} ${base} ${x - h * 0.34} ${base + s * h * 0.5} ${x} ${base + s * h} Z`} fill="#F59E0B" />
      <path d={`M${x} ${base + s * h * 0.6} C${x + h * 0.16} ${base + s * h * 0.3} ${x + h * 0.16} ${base + s * h * 0.08} ${x} ${base + s * h * 0.08} C${x - h * 0.16} ${base + s * h * 0.08} ${x - h * 0.16} ${base + s * h * 0.3} ${x} ${base + s * h * 0.6} Z`} fill="#FEF3C7" />
    </g>
  );
};

/** Front view of the screen with the projected (inverted, possibly blurred) image. */
const ScreenView: React.FC<{ lit: boolean; real: boolean; m: number; blurCm: number }> = ({ lit, real, m, blurCm }) => {
  const K = 12;
  const std = real ? Math.min(16, (blurCm / 2.2) * K) : 22;
  const bright = real ? clamp(1 / (1 + blurCm * 3) / Math.max(1, Math.sqrt(m)), 0.12, 1) : 0.18;
  const h = Math.min(FLAME_H * m, 13) * K;
  return (
    <svg viewBox="0 0 220 200" className="w-full h-auto" role="img" aria-label="Front view of the screen">
      <defs><filter id="cl-defocus" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation={std.toFixed(2)} /></filter></defs>
      <rect x={10} y={6} width={200} height={188} rx={6} fill="#F8FAFC" stroke="#CBD5E1" />
      <line x1={14} x2={206} y1={40} y2={40} stroke="#E2E8F0" strokeDasharray="3 4" />
      {lit && (
        <g filter={std > 0.15 ? 'url(#cl-defocus)' : undefined} opacity={bright}>
          {real ? <FlamePath x={110} base={40} h={h} flip /> : <circle cx={110} cy={60} r={42} fill="#FDE68A" />}
        </g>
      )}
      {!lit && <text x={110} y={110} textAnchor="middle" fontSize={11} fill={LAB_COLORS.faint}>Screen is dark — light the candle</text>}
    </svg>
  );
};

/* ── Lab ──────────────────────────────────────────────────────────────────── */

const ConvexLensLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const kit = useAssembly(ITEM_IDS);
  /** Index errors of this bench: optical surface − pointer reading (cm). */
  const err = useMemo(() => {
    const r = seeded((Date.now() & 0xffff) + 7);
    return { lens: (r() < 0.5 ? -1 : 1) * (0.3 + 0.4 * r()), candle: (r() - 0.5) * 0.6, screen: (r() - 0.5) * 0.6 };
  }, []);
  const [lensId, setLensId] = useState<LensId>('A');
  const [pos, setPos] = useState({ candle: 18, screen: 86 });
  const [lit, setLit] = useState(false);
  const [rays, setRays] = useState(false);
  const [cu, setCu] = useState<number | null>(null);
  const [cv, setCv] = useState<number | null>(null);
  const [lensRead, setLensRead] = useState<number | null>(null);
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [readings, setReadings] = useState<Reading[]>([]);
  const [msg, setMsg] = useState('');

  const f = LENSES[lensId].f;
  const lensC = LENS_AT + err.lens;
  const flameX = pos.candle + err.candle;
  const screenX = pos.screen + err.screen;
  const phase: Phase = !kit.done ? 'setup' : cu === null ? 'indexU' : cv === null ? 'indexV' : 'perform';

  /* Optics */
  const u = lensC - flameX;
  const real = u > f + 0.05;
  const v = real ? (u * f) / (u - f) : Infinity;
  const s = screenX - lensC;
  const blur = real ? (APERTURE * Math.abs(s - v)) / v : 99;
  const m = real ? v / u : 1;
  const sharp = lit && real && blur <= BLUR_OK;

  /* Index-rod contact */
  const contactU = phase === 'indexU' && Math.abs(flameX - (lensC - ROD)) < 0.05;
  const contactV = phase === 'indexV' && Math.abs(screenX - (lensC + ROD)) < 0.05;

  const move = (id: string, cm: number) => {
    setPos(p => {
      if (id === 'candle') {
        let hi = LENS_AT - 4;
        if (phase === 'indexU') hi = lensC - ROD - err.candle;
        return { ...p, candle: clamp(cm, 1, hi) };
      }
      let lo = LENS_AT + 4;
      if (phase === 'indexV') lo = lensC + ROD - err.screen;
      return { ...p, screen: clamp(cm, lo, 99.5) };
    });
  };
  const railProps = useRailDrag(svgRef, move);

  const resetAll = () => {
    kit.reset(); setPos({ candle: 18, screen: 86 }); setLit(false); setCu(null); setCv(null); setLensRead(null);
    setF1(''); setF2(''); setReadings([]); setMsg('');
  };

  /* Index correction entries */
  const submitIndexU = () => {
    if (!contactU) { setMsg('Slide the candle until the wick just touches the left end of the index rod.'); return; }
    const a = checkReading(f1, LENS_AT), b = checkReading(f2, pos.candle);
    if (!a.ok || !b.ok) { setMsg(`Re-read the scale under the ${!a.ok ? 'lens' : 'candle'} pointer (use the magnifier, least count 0.1 cm).`); return; }
    const corr = round1(ROD - (a.value - b.value));
    setLensRead(a.value); setCu(corr); setF1(''); setF2('');
    setMsg(`Observed distance = ${(a.value - b.value).toFixed(1)} cm, rod = ${ROD.toFixed(1)} cm → index correction for u = ${corr >= 0 ? '+' : ''}${corr.toFixed(1)} cm. Now the rod is on the screen side: slide the screen to touch it.`);
  };
  const submitIndexV = () => {
    if (!contactV) { setMsg('Slide the screen until it just touches the right end of the index rod.'); return; }
    const b = checkReading(f2, pos.screen);
    if (!b.ok || lensRead === null) { setMsg('Re-read the scale under the screen pointer (magnifier, 0.1 cm).'); return; }
    const corr = round1(ROD - (b.value - lensRead));
    setCv(corr); setF2(''); setPos(p => ({ ...p, screen: 86 }));
    setMsg(`Index correction for v = ${corr >= 0 ? '+' : ''}${corr.toFixed(1)} cm. Rod removed. Light the candle and start taking readings.`);
  };

  /* Record a reading */
  const record = () => {
    if (!lit) { setMsg('Light the candle first (click its wick).'); return; }
    if (!real) { setMsg(`No real image: the candle is within the focal length (u ≈ ${u.toFixed(1)} cm). Move it farther from the lens.`); return; }
    if (!sharp) { setMsg('The image on the screen is not sharp yet. Slide the screen slowly back and forth and stop where the flame is crispest.'); return; }
    const a = checkReading(f1, pos.candle), b = checkReading(f2, pos.screen);
    if (!a.ok || !b.ok || lensRead === null || cu === null || cv === null) {
      setMsg(`Your ${!a.ok ? 'candle' : 'screen'} reading does not match the scale. Read it again under the red pointer (to 0.1 cm).`);
      return;
    }
    const uu = round1(lensRead - a.value + cu), vv = round1(b.value - lensRead + cv);
    if (readings.some(r => Math.abs(r.u - uu) < 1.5)) { setMsg('You already have a reading near this object distance. Move the candle by at least 1.5 cm.'); return; }
    setReadings(r => [...r, { candle: a.value, screen: b.value, u: uu, v: vv, f: (uu * vv) / (uu + vv) }]);
    setF1(''); setF2('');
    setMsg(`Recorded u = −${uu.toFixed(1)} cm, v = +${vv.toFixed(1)} cm. Move the candle to a new position and focus again.`);
  };

  /* Results */
  const pts = readings.map(r => ({ x: 1 / r.u, y: 1 / r.v }));
  const fMean = readings.length ? readings.reduce((acc, r) => acc + r.f, 0) / readings.length : 0;
  const fGraph = readings.length >= 3 ? focalFromGraph(pts) : null;
  const done = readings.length >= MIN_READINGS;
  const errPct = (x: number) => (Math.abs(x - f) / f) * 100;

  const stepIdx = phase === 'setup' ? 0 : phase !== 'perform' ? 1 : !lit ? 2 : done ? 6 : readings.length > 0 ? 5 : sharp ? 4 : 3;

  const hint = (() => {
    if (phase === 'setup') return `Set up the optical bench: drag each item from the shelf onto its glowing outline (${kit.count}/${kit.total}).`;
    if (phase === 'indexU') return contactU
      ? 'The wick touches the rod. Read the lens and candle pointers in the magnifier and enter them below.'
      : 'Index correction: slide the candle right until its wick just touches the end of the index rod.';
    if (phase === 'indexV') return contactV
      ? 'The screen touches the rod. Read the screen pointer and enter it below.'
      : 'Now slide the screen left until it just touches the right end of the index rod.';
    if (!lit) return 'Click the candle wick to light it.';
    if (!real) return 'The candle is inside the focal length — no real image can form on the screen. Slide the candle farther left.';
    if (v > 99.5 - lensC) return 'The image forms beyond the end of the bench. Move the candle farther from the lens.';
    if (!sharp) return blur < 0.3 ? 'Almost focused — make small moves of the screen (arrow keys move it 1 mm).' : 'Slide the screen along the bench until the flame image is sharp.';
    return 'Sharp image! Read the candle and screen pointers in the magnifier, type them in and press "Record reading".';
  })();

  /* Bench geometry for drawing */
  const xL = cmX(lensC), xO = cmX(flameX), xS = cmX(screenX);
  const imgOnScreenH = real ? Math.min(FLAME_H * (s / u), 9) * VS : 0;
  const lensH = 5 * VS;

  return (
    <LabShell
      title="Convex Lens — Focal Length by u–v Method"
      subtitle="Set up the optical bench, find the index correction, then focus the candle flame on the screen for several object distances and find f from 1/f = 1/v − 1/u."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={stepIdx}
      hint={hint}
      onReset={resetAll}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${OB.W} ${OB.H}`} className="w-full h-auto select-none" role="group" aria-label="Optical bench with convex lens">
          <LabDefs />
          <LabWall width={OB.W} height={OB.H} />
          <LabTable y={OB.TABLE_Y} width={OB.W} height={OB.H - OB.TABLE_Y} />
          <BenchRail />
          <PrincipalAxis />

          {/* Rays (theory overlay) */}
          {rays && kit.done && lit && real && (
            <g stroke="#F59E0B" strokeWidth={1} opacity={0.8} fill="none" aria-hidden>
              <path d={`M${xO} ${OB.AXIS_Y - FLAME_H * VS} L${xL} ${OB.AXIS_Y - FLAME_H * VS} L${cmX(lensC + v)} ${OB.AXIS_Y + FLAME_H * m * VS}`} />
              <path d={`M${xO} ${OB.AXIS_Y - FLAME_H * VS} L${cmX(lensC + v)} ${OB.AXIS_Y + FLAME_H * m * VS}`} strokeDasharray="4 3" />
              <circle cx={cmX(lensC + f)} cy={OB.AXIS_Y} r={2.5} fill="#F59E0B" />
              <text x={cmX(lensC + f)} y={OB.AXIS_Y + 14} fontSize={9} fill="#B45309" textAnchor="middle">F</text>
              <circle cx={cmX(lensC - f)} cy={OB.AXIS_Y} r={2.5} fill="#F59E0B" />
              <text x={cmX(lensC - f)} y={OB.AXIS_Y + 14} fontSize={9} fill="#B45309" textAnchor="middle">F</text>
            </g>
          )}

          {/* Lens */}
          {kit.placed.lens && (
            <Upright cm={LENS_AT} top={OB.AXIS_Y + lensH + 4} label="Lens">
              <path d={`M${xL} ${OB.AXIS_Y - lensH} Q${xL + 13} ${OB.AXIS_Y} ${xL} ${OB.AXIS_Y + lensH} Q${xL - 13} ${OB.AXIS_Y} ${xL} ${OB.AXIS_Y - lensH} Z`}
                fill="#BAE6FD" fillOpacity={0.65} stroke="#0284C7" strokeWidth={1.4} />
              <rect x={xL - 7} y={OB.AXIS_Y + lensH - 2} width={14} height={8} rx={2} fill="#475569" />
            </Upright>
          )}

          {/* Index rod */}
          {kit.placed.rod && phase === 'indexU' && <IndexRod fromCm={lensC - ROD} toCm={lensC} length={ROD} />}
          {kit.placed.rod && phase === 'indexV' && <IndexRod fromCm={lensC} toCm={lensC + ROD} length={ROD} />}

          {/* Candle */}
          {kit.placed.candle && (
            <Upright cm={pos.candle} top={OB.AXIS_Y + 64} label="Candle" dragProps={railProps('candle', pos.candle, 'Candle', phase === 'setup' || phase === 'indexV')}>
              <rect x={xO - 7} y={OB.AXIS_Y + 2} width={14} height={62} rx={2} fill="#FEF3C7" stroke="#D97706" strokeWidth={0.8} />
              <line x1={xO} x2={xO} y1={OB.AXIS_Y - 3} y2={OB.AXIS_Y + 2} stroke="#1F2937" strokeWidth={1.4} />
              {lit && <FlamePath x={xO} base={OB.AXIS_Y - 1} h={FLAME_H * VS} />}
              {contactU && <circle cx={xO} cy={OB.AXIS_Y} r={6} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2} />}
              {phase === 'perform' && (
                <g role="button" tabIndex={0} aria-label={lit ? 'Blow out the candle' : 'Light the candle'} style={{ cursor: 'pointer' }}
                  onPointerDown={e => e.stopPropagation()}
                  onClick={() => setLit(l => !l)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); setLit(l => !l); } }}>
                  <circle cx={xO} cy={OB.AXIS_Y - 10} r={13} fill="transparent" />
                  {!lit && <text x={xO} y={OB.AXIS_Y - 14} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#B45309">light</text>}
                </g>
              )}
            </Upright>
          )}

          {/* Screen */}
          {kit.placed.screen && (
            <Upright cm={pos.screen} top={OB.AXIS_Y + 66} label="Screen" dragProps={railProps('screen', pos.screen, 'Screen', phase === 'setup' || phase === 'indexU')}>
              <rect x={xS - 3} y={OB.AXIS_Y - 64} width={8} height={130} rx={1.5} fill="#F8FAFC" stroke="#64748B" />
              {lit && real && phase === 'perform' && (
                <g opacity={clamp(1 / (1 + blur * 4), 0.15, 1)}>
                  <line x1={xS - 2} x2={xS - 2} y1={OB.AXIS_Y} y2={OB.AXIS_Y + Math.max(2, imgOnScreenH + blur * VS)} stroke="#F59E0B" strokeWidth={3} />
                </g>
              )}
              {contactV && <circle cx={xS} cy={OB.AXIS_Y} r={6} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2} />}
            </Upright>
          )}

          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={OB.SHELF} />
        </svg>
      }
      side={
        <>
          {phase === 'setup' && <SetupChecklist items={ITEMS} placed={kit.placed} />}
          <Panel title="Hand lens on the scale (LC 0.1 cm)" icon={<Ruler size={14} />}>
            <ScaleMagnifier marks={[
              ...(kit.placed.candle ? [{ id: 'c', label: 'Candle', cm: pos.candle }] : []),
              ...(kit.placed.lens ? [{ id: 'l', label: 'Lens', cm: LENS_AT, color: '#0284C7' }] : []),
              ...(kit.placed.screen ? [{ id: 's', label: 'Screen', cm: pos.screen }] : []),
            ]} />
          </Panel>

          {phase === 'indexU' && (
            <Panel title="Index correction for u" icon={<Calculator size={14} />}>
              <div className="grid grid-cols-2 gap-2">
                <NumField label="Lens reading (cm)" value={f1} onChange={setF1} />
                <NumField label="Candle reading (cm)" value={f2} onChange={setF2} />
              </div>
              <LabButton variant="primary" className="w-full mt-3" disabled={!contactU} onClick={submitIndexU}>Find correction</LabButton>
            </Panel>
          )}
          {phase === 'indexV' && (
            <Panel title="Index correction for v" icon={<Calculator size={14} />}>
              <NumField label="Screen reading (cm)" value={f2} onChange={setF2} />
              <LabButton variant="primary" className="w-full mt-3" disabled={!contactV} onClick={submitIndexV}>Find correction</LabButton>
            </Panel>
          )}

          {phase === 'perform' && (
            <>
              <Panel title="Screen (what you see)" icon={<Eye size={14} />}>
                <ScreenView lit={lit} real={real && s > 0} m={m} blurCm={blur} />
              </Panel>
              <Panel title="Record reading" icon={<Flame size={14} />}>
                <div className="grid grid-cols-2 gap-2">
                  <NumField label="Candle reading (cm)" value={f1} onChange={setF1} />
                  <NumField label="Screen reading (cm)" value={f2} onChange={setF2} />
                </div>
                <p className="text-xs mt-2" style={{ color: LAB_COLORS.faint }}>
                  Lens at {lensRead?.toFixed(1)} cm · index corrections: u {cu !== null && cu >= 0 ? '+' : ''}{cu?.toFixed(1)} cm, v {cv !== null && cv >= 0 ? '+' : ''}{cv?.toFixed(1)} cm
                </p>
                <LabButton variant="primary" className="w-full mt-3" onClick={record}>Record reading</LabButton>
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <LabButton active={lit} onClick={() => setLit(l => !l)}>{lit ? 'Blow out' : 'Light candle'}</LabButton>
                  <LabButton active={rays} onClick={() => setRays(r => !r)}>Ray diagram</LabButton>
                </div>
              </Panel>
            </>
          )}

          <Panel title="Lens under test">
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(LENSES) as LensId[]).map(id => (
                <LabButton key={id} active={lensId === id} disabled={readings.length > 0}
                  onClick={() => setLensId(id)}>{LENSES[id].name}</LabButton>
              ))}
            </div>
            <div className="mt-3"><ReadoutGrid>
              <Readout label="Readings" value={`${readings.length}/${MIN_READINGS}`} />
              <Readout label="Mean f" value={readings.length ? fMean.toFixed(2) : '—'} unit="cm" tone={done ? 'good' : 'default'} />
            </ReadoutGrid></div>
          </Panel>
          {msg && <p className="text-sm px-1" role="status" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          {done && (
            <ResultBanner title={`f = ${fMean.toFixed(2)} cm (mean of uv/(u+v))`}>
              <p>Calculation: f = uv / (u + v) with magnitudes, i.e. 1/f = 1/v − 1/u with u = −|u|. Mean over {readings.length} readings = {fMean.toFixed(2)} cm.</p>
              {fGraph && <p>From the 1/u–1/v graph: both intercepts ≈ 1/f → f = {fGraph.toFixed(2)} cm.</p>}
              <p>Accepted value for {LENSES[lensId].name}: {f.toFixed(1)} cm → error {errPct(fMean).toFixed(1)} %{fGraph ? ` (graph: ${errPct(fGraph).toFixed(1)} %)` : ''}.</p>
            </ResultBanner>
          )}
          {readings.length >= 2 && (
            <Panel title="Graph of 1/v against 1/u">
              <div className="max-w-md"><InverseGraph pts={pts} max={0.12} /></div>
            </Panel>
          )}
          <ObservationTable
            columns={['S.No.', 'Candle (cm)', 'Lens (cm)', 'Screen (cm)', 'u (cm)', 'v (cm)', 'f = uv/(u−v) (cm)', '1/u (cm⁻¹)', '1/v (cm⁻¹)']}
            rows={readings.map((r, i) => [i + 1, r.candle.toFixed(1), (lensRead ?? LENS_AT).toFixed(1), r.screen.toFixed(1),
              `−${r.u.toFixed(1)}`, `+${r.v.toFixed(1)}`, round2(r.f).toFixed(2), `−${(1 / r.u).toFixed(4)}`, (1 / r.v).toFixed(4)])}
            onClear={() => setReadings([])}
            emptyText="Focus a sharp image, read the scale and press “Record reading”."
          />
        </>
      }
    />
  );
};

export default ConvexLensLab;
