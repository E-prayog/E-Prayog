import React, { useMemo, useRef, useState } from 'react';
import { Ruler, Eye, Calculator, Crosshair } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS, LabDefs, useSvgPoint,
  AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, seeded, type ShelfItem,
} from '../labkit';
import {
  OB, cmX, clamp, round1, round2, BenchRail, PrincipalAxis, Upright, useRailDrag, ScaleMagnifier,
  NumField, checkReading, IndexRod, InverseGraph, focalFromGraph,
} from './physics/OpticalBench';

/* ── Optics model ─────────────────────────────────────────────────────────────
 * Spherical concave mirror, f = R/2 = 15.0 cm. New Cartesian convention: object,
 * real image and f are all in front of the mirror, so u, v, f < 0 and
 * 1/v + 1/u = 1/f, i.e. f = uv/(u + v). In magnitudes 1/|u| + 1/|v| = 1/|f|.
 *
 * Method: u–v by no-parallax. The object needle's tip sits on the principal
 * axis; its real, inverted image is located by sliding the image needle until
 * the two tips stay together as the eye moves sideways. The relative sideways
 * shift seen is proportional to (needle distance − image distance), so an eye
 * can locate the image only to about ±0.2–0.3 cm — the realistic scatter.
 * The mirror's pole is a few mm in front of its saddle pointer, and each needle
 * tip is slightly off its pointer: the index rod (20.0 cm) measures this.
 */

const F_TRUE = 15.0;       // cm (magnitude)
const MIRROR_AT = 90.0;    // mirror saddle clamped at the 90 cm mark
const ROD = 20.0;          // index rod, cm
const PARALLAX_OK = 0.25;  // cm — smallest needle–image separation the eye can detect
const NEEDLE = 3.0;        // object needle length below its tip, cm
const APERTURE = 5.5;      // mirror half-height drawn, cm
const VS = 10;             // px per cm vertically
const MIN_READINGS = 5;
const STEPS = ['Set up apparatus', 'Index correction', 'Place object needle', 'Remove parallax', 'Read scale & record', `${MIN_READINGS}+ readings`, 'Find f'];

type Phase = 'setup' | 'indexU' | 'indexV' | 'perform';
interface Reading { obj: number; img: number; u: number; v: number; f: number }

/* ── Shelf ────────────────────────────────────────────────────────────────── */

const ITEMS: ShelfItem[] = [
  { id: 'mirror', name: 'Concave mirror', slot: { x: cmX(MIRROR_AT) - 34, y: OB.AXIS_Y - 72, w: 68, h: OB.RAIL_Y - OB.AXIS_Y + 88 },
    icon: <g><path d="M-4 -26 Q8 0 -4 26" fill="none" stroke="#475569" strokeWidth={5} /><path d="M-7 -26 Q5 0 -7 26" fill="none" stroke="#CBD5E1" strokeWidth={2} /></g>,
    hint: 'The mirror goes at the right end of the bench (90 cm mark), its reflecting face towards the left.' },
  { id: 'object', name: 'Object needle', requires: ['mirror'], slot: { x: cmX(4), y: OB.AXIS_Y - 50, w: cmX(82) - cmX(4), h: OB.RAIL_Y - OB.AXIS_Y + 66 },
    icon: <g><line x1={0} y1={-24} x2={0} y2={20} stroke="#334155" strokeWidth={2} /><circle cx={0} cy={22} r={4} fill="#DC2626" /></g>,
    hint: 'Needles stand on the bench in front of the mirror (to its left).' },
  { id: 'image', name: 'Image needle', requires: ['mirror'], slot: { x: cmX(4), y: OB.AXIS_Y - 50, w: cmX(82) - cmX(4), h: OB.RAIL_Y - OB.AXIS_Y + 66 },
    icon: <g><line x1={0} y1={-24} x2={0} y2={20} stroke="#334155" strokeWidth={2} /><circle cx={0} cy={22} r={4} fill="#2563EB" /></g>,
    hint: 'Needles stand on the bench in front of the mirror (to its left).' },
  { id: 'rod', name: 'Index rod', requires: ['mirror', 'object'], slot: { x: cmX(MIRROR_AT - ROD) - 6, y: OB.AXIS_Y - 22, w: ROD * OB.PX + 12, h: 44 },
    icon: <g><rect x={-30} y={-2} width={60} height={4} rx={2} fill="#94A3B8" stroke="#475569" /></g>,
    hint: 'Lay the index rod along the axis with one end touching the pole of the mirror.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

/* ── Eye view (look into the mirror along the axis) ───────────────────────── */

interface EyeViewProps { eye: number; onEye: (e: number) => void; gapCm: number; m: number; visible: boolean }

/**
 * What the student sees from the far end of the bench: the inverted image of the
 * object needle (from above) and the image needle (from below). Drag the eye
 * left/right — if the tips separate, there is parallax.
 */
const EyeView: React.FC<EyeViewProps> = ({ eye, onEye, gapCm, m, visible }) => {
  const ref = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(ref);
  const [drag, setDrag] = useState(false);
  const shift = eye * gapCm * 16; // px
  const imgLen = clamp(NEEDLE * m * 14, 18, 86);
  const setFrom = (cx: number, cy: number) => onEye(clamp((toSvg(cx, cy).x - 120) / 90, -1, 1));
  return (
    <svg ref={ref} viewBox="0 0 240 210" className="w-full h-auto select-none" role="group" aria-label="View into the mirror: check for parallax">
      <rect x={6} y={4} width={228} height={160} rx={8} fill="#0F172A" />
      <ellipse cx={120} cy={84} rx={104} ry={74} fill="#1E293B" stroke="#475569" />
      {visible ? (
        <>
          <g style={{ transform: `translateX(${-eye * 6}px)` }}>
            <line x1={120 + shift} x2={120 + shift} y1={84 - imgLen} y2={84} stroke="#CBD5E1" strokeWidth={2.2} />
            <circle cx={120 + shift} cy={84 - imgLen - 3} r={4.5} fill="#F87171" />
          </g>
          <g style={{ transform: `translateX(${-eye * 6}px)` }}>
            <line x1={120} x2={120} y1={86} y2={160} stroke="#E2E8F0" strokeWidth={2.4} />
            <circle cx={120} cy={162} r={5} fill="#60A5FA" />
          </g>
        </>
      ) : (
        <text x={120} y={88} textAnchor="middle" fontSize={10.5} fill="#94A3B8">No real image in front of the mirror</text>
      )}
      <text x={12} y={18} fontSize={9} fill="#94A3B8">image (inverted, from above)</text>
      <text x={12} y={158} fontSize={9} fill="#94A3B8">image needle</text>
      {/* Eye track */}
      <line x1={30} x2={210} y1={188} y2={188} stroke={LAB_COLORS.line} strokeWidth={4} strokeLinecap="round" />
      <g role="slider" tabIndex={0} aria-label="Move your eye sideways (arrow keys)" aria-valuemin={-1} aria-valuemax={1} aria-valuenow={round2(eye)}
        className="lab-draggable" style={{ cursor: drag ? 'grabbing' : 'grab', touchAction: 'none', outline: 'none' }}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); setFrom(e.clientX, e.clientY); }}
        onPointerMove={e => { if (drag) setFrom(e.clientX, e.clientY); }}
        onPointerUp={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); setDrag(false); }}
        onPointerCancel={() => setDrag(false)} onLostPointerCapture={() => setDrag(false)}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); onEye(clamp(eye - 0.2, -1, 1)); }
          if (e.key === 'ArrowRight') { e.preventDefault(); onEye(clamp(eye + 0.2, -1, 1)); }
        }}>
        <rect x={20} y={174} width={200} height={30} fill="transparent" />
        <ellipse cx={120 + eye * 90} cy={188} rx={14} ry={8} fill="#FFFFFF" stroke={LAB_COLORS.navy} strokeWidth={1.5} />
        <circle cx={120 + eye * 90} cy={188} r={4} fill={LAB_COLORS.navy} />
      </g>
    </svg>
  );
};

/* ── Lab ──────────────────────────────────────────────────────────────────── */

export default function ConcaveMirrorLab() {
  const svgRef = useRef<SVGSVGElement>(null);
  const kit = useAssembly(ITEM_IDS);
  const err = useMemo(() => {
    const r = seeded((Date.now() & 0xffff) + 13);
    return { pole: 0.3 + 0.4 * r(), obj: (r() - 0.5) * 0.6, img: (r() - 0.5) * 0.6 };
  }, []);
  const [pos, setPos] = useState({ obj: 52, img: 40 });
  const [eye, setEye] = useState(0);
  const [checked, setChecked] = useState(false);
  const [rays, setRays] = useState(false);
  const [cu, setCu] = useState<number | null>(null);
  const [cv, setCv] = useState<number | null>(null);
  const [mirrorRead, setMirrorRead] = useState<number | null>(null);
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [readings, setReadings] = useState<Reading[]>([]);
  const [msg, setMsg] = useState('');

  const pole = MIRROR_AT - err.pole;          // pole is in front (left) of the pointer
  const tipO = pos.obj + err.obj, tipI = pos.img + err.img;
  const phase: Phase = !kit.done ? 'setup' : cu === null ? 'indexU' : cv === null ? 'indexV' : 'perform';

  const u = pole - tipO;
  const real = u > F_TRUE + 0.05;
  const v = real ? (u * F_TRUE) / (u - F_TRUE) : Infinity;
  const onBench = real && pole - v > 1;
  const s = pole - tipI;
  const gap = onBench ? s - v : 0;
  const m = real ? v / u : 1;

  const contactU = phase === 'indexU' && Math.abs(tipO - (pole - ROD)) < 0.05;
  const contactV = phase === 'indexV' && Math.abs(tipI - (pole - ROD)) < 0.05;

  const move = (id: string, cm: number) => {
    setChecked(false);
    setPos(p => {
      const lim = (tipOff: number) => (phase === 'indexU' && id === 'obj') || (phase === 'indexV' && id === 'img')
        ? pole - ROD - tipOff : MIRROR_AT - 3;
      return id === 'obj' ? { ...p, obj: clamp(cm, 1, lim(err.obj)) } : { ...p, img: clamp(cm, 1, lim(err.img)) };
    });
  };
  const railProps = useRailDrag(svgRef, move);
  const onEye = (e: number) => { setEye(e); if (Math.abs(e) >= 0.6) setChecked(true); };

  const resetAll = () => {
    kit.reset(); setPos({ obj: 52, img: 40 }); setEye(0); setChecked(false); setCu(null); setCv(null);
    setMirrorRead(null); setF1(''); setF2(''); setReadings([]); setMsg('');
  };

  const submitIndexU = () => {
    if (!contactU) { setMsg('Slide the object needle until its tip just touches the end of the index rod.'); return; }
    const a = checkReading(f1, MIRROR_AT), b = checkReading(f2, pos.obj);
    if (!a.ok || !b.ok) { setMsg(`Re-read the scale under the ${!a.ok ? 'mirror' : 'object needle'} pointer (magnifier, least count 0.1 cm).`); return; }
    const corr = round1(ROD - (a.value - b.value));
    setMirrorRead(a.value); setCu(corr); setF1(''); setF2('');
    setMsg(`Observed separation ${(a.value - b.value).toFixed(1)} cm, rod ${ROD.toFixed(1)} cm → index correction for u = ${corr >= 0 ? '+' : ''}${corr.toFixed(1)} cm. Now slide the image needle up to the rod.`);
  };
  const submitIndexV = () => {
    if (!contactV) { setMsg('Slide the image needle until its tip just touches the end of the index rod.'); return; }
    const b = checkReading(f2, pos.img);
    if (!b.ok || mirrorRead === null) { setMsg('Re-read the scale under the image needle pointer (magnifier, 0.1 cm).'); return; }
    const corr = round1(ROD - (mirrorRead - b.value));
    setCv(corr); setF2(''); setPos({ obj: 45, img: 30 }); setChecked(false);
    setMsg(`Index correction for v = ${corr >= 0 ? '+' : ''}${corr.toFixed(1)} cm. Rod removed. Place the object needle beyond the centre of curvature and locate its image.`);
  };

  const record = () => {
    if (!real) { setMsg(`The object needle is within the focal length (u ≈ ${u.toFixed(1)} cm): the image is virtual, behind the mirror. Move it farther away.`); return; }
    if (!onBench) { setMsg('The image is beyond the end of the bench. Move the object needle farther from the mirror.'); return; }
    if (!checked) { setMsg('Check for parallax first: move your eye fully left and right in the eye view.'); return; }
    if (Math.abs(gap) > PARALLAX_OK) { setMsg(`There is still parallax — the tips separate when you move your eye. Move the image needle ${gap > 0 ? 'towards' : 'away from'} the mirror.`); return; }
    const a = checkReading(f1, pos.obj), b = checkReading(f2, pos.img);
    if (!a.ok || !b.ok || mirrorRead === null || cu === null || cv === null) {
      setMsg(`Your ${!a.ok ? 'object needle' : 'image needle'} reading does not match the scale. Read it again under the red pointer.`);
      return;
    }
    const uu = round1(mirrorRead - a.value + cu), vv = round1(mirrorRead - b.value + cv);
    if (readings.some(r => Math.abs(r.u - uu) < 1.5)) { setMsg('You already have a reading near this object distance. Move the object needle by at least 1.5 cm.'); return; }
    setReadings(r => [...r, { obj: a.value, img: b.value, u: uu, v: vv, f: (uu * vv) / (uu + vv) }]);
    setF1(''); setF2(''); setChecked(false);
    setMsg(`Recorded u = −${uu.toFixed(1)} cm, v = −${vv.toFixed(1)} cm. Move the object needle and repeat.`);
  };

  const pts = readings.map(r => ({ x: 1 / r.u, y: 1 / r.v }));
  const fMean = readings.length ? readings.reduce((a, r) => a + r.f, 0) / readings.length : 0;
  const fGraph = readings.length >= 3 ? focalFromGraph(pts) : null;
  const done = readings.length >= MIN_READINGS;
  const errPct = (x: number) => (Math.abs(x - F_TRUE) / F_TRUE) * 100;

  const stepIdx = phase === 'setup' ? 0 : phase !== 'perform' ? 1
    : done ? 6 : readings.length > 0 ? 5 : !onBench ? 2 : Math.abs(gap) <= PARALLAX_OK && checked ? 4 : 3;

  const hint = (() => {
    if (phase === 'setup') return `Set up the optical bench: drag each item from the shelf onto its glowing outline (${kit.count}/${kit.total}).`;
    if (phase === 'indexU') return contactU
      ? 'The needle tip touches the rod. Read the mirror and object-needle pointers in the magnifier and enter them.'
      : 'Index correction: slide the object needle (red head) right until its tip just touches the end of the index rod.';
    if (phase === 'indexV') return contactV
      ? 'The image needle touches the rod. Read its pointer and enter it.'
      : 'Now slide the image needle (blue head) right until its tip touches the end of the index rod.';
    if (!real) return 'Object needle is inside the focal length — its image is virtual. Slide it farther from the mirror.';
    if (!onBench) return 'The image forms beyond the bench. Move the object needle farther from the mirror (beyond C ≈ 30 cm).';
    if (!checked) return 'Look into the mirror (eye view) and drag your eye fully left and right: do the two tips separate?';
    if (Math.abs(gap) > PARALLAX_OK) return 'The tips separate as your eye moves — parallax. Slide the image needle and check again until they move together.';
    return 'No parallax: the tips move together. Read both needle pointers in the magnifier, enter them and press "Record reading".';
  })();

  /* Drawing */
  const xP = cmX(pole), xO = cmX(tipO), xI = cmX(tipI);
  const sag = 4.5;
  const mirrorPath = `M${xP - sag} ${OB.AXIS_Y - APERTURE * VS} Q${xP + sag} ${OB.AXIS_Y} ${xP - sag} ${OB.AXIS_Y + APERTURE * VS}`;
  const imgX = cmX(pole - v);

  return (
    <LabShell
      title="Concave Mirror — Focal Length by u–v (No-Parallax) Method"
      subtitle="Set up the bench, find the index corrections, then locate the real inverted image of the object needle with the image needle by removing parallax. f = uv/(u + v)."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={stepIdx}
      hint={hint}
      onReset={resetAll}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${OB.W} ${OB.H}`} className="w-full h-auto select-none" role="group" aria-label="Optical bench with concave mirror">
          <LabDefs />
          <LabWall width={OB.W} height={OB.H} />
          <LabTable y={OB.TABLE_Y} width={OB.W} height={OB.H - OB.TABLE_Y} />
          <BenchRail />
          <PrincipalAxis />

          {rays && phase === 'perform' && real && (
            <g stroke="#F59E0B" strokeWidth={1} fill="none" opacity={0.85} aria-hidden>
              <path d={`M${xO} ${OB.AXIS_Y + NEEDLE * VS} L${xP} ${OB.AXIS_Y + NEEDLE * VS} L${imgX} ${OB.AXIS_Y - NEEDLE * m * VS}`} />
              <path d={`M${xO} ${OB.AXIS_Y + NEEDLE * VS} L${cmX(pole - 2 * F_TRUE)} ${OB.AXIS_Y} L${imgX} ${OB.AXIS_Y - NEEDLE * m * VS}`} strokeDasharray="4 3" />
              {onBench && <line x1={imgX} x2={imgX} y1={OB.AXIS_Y} y2={OB.AXIS_Y - NEEDLE * m * VS} stroke="#F87171" strokeWidth={2} strokeDasharray="3 2" />}
              {[['F', F_TRUE], ['C', 2 * F_TRUE]].map(([n, d]) => (
                <g key={n as string}>
                  <circle cx={cmX(pole - (d as number))} cy={OB.AXIS_Y} r={2.5} fill="#F59E0B" />
                  <text x={cmX(pole - (d as number))} y={OB.AXIS_Y + 14} textAnchor="middle" fontSize={9} fill="#B45309">{n}</text>
                </g>
              ))}
            </g>
          )}

          {kit.placed.mirror && (
            <Upright cm={MIRROR_AT} top={OB.AXIS_Y + APERTURE * VS + 4} label="Mirror">
              <path d={mirrorPath} fill="none" stroke="#475569" strokeWidth={6} />
              <path d={mirrorPath} fill="none" stroke="#E2E8F0" strokeWidth={2} transform="translate(-3 0)" />
              <rect x={xP} y={OB.AXIS_Y + APERTURE * VS - 2} width={14} height={8} rx={2} fill="#475569" />
            </Upright>
          )}

          {kit.placed.rod && phase === 'indexU' && <IndexRod fromCm={pole - ROD} toCm={pole} length={ROD} />}
          {kit.placed.rod && phase === 'indexV' && <IndexRod fromCm={pole - ROD} toCm={pole} length={ROD} />}

          {kit.placed.image && (
            <Upright cm={pos.img} top={OB.AXIS_Y + NEEDLE * VS + 6} label="Image needle"
              dragProps={railProps('img', pos.img, 'Image needle', phase === 'setup' || phase === 'indexU')}>
              <line x1={xI} x2={xI} y1={OB.AXIS_Y} y2={OB.AXIS_Y + NEEDLE * VS} stroke="#334155" strokeWidth={1.6} />
              <circle cx={xI} cy={OB.AXIS_Y + NEEDLE * VS + 3} r={4} fill="#2563EB" />
              {contactV && <circle cx={xI} cy={OB.AXIS_Y} r={6} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2} />}
            </Upright>
          )}
          {kit.placed.object && (
            <Upright cm={pos.obj} top={OB.AXIS_Y + NEEDLE * VS + 6} label="Object needle"
              dragProps={railProps('obj', pos.obj, 'Object needle', phase === 'setup' || phase === 'indexV')}>
              <line x1={xO} x2={xO} y1={OB.AXIS_Y} y2={OB.AXIS_Y + NEEDLE * VS} stroke="#334155" strokeWidth={1.6} />
              <circle cx={xO} cy={OB.AXIS_Y + NEEDLE * VS + 3} r={4} fill="#DC2626" />
              {contactU && <circle cx={xO} cy={OB.AXIS_Y} r={6} fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2} />}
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
              ...(kit.placed.object ? [{ id: 'o', label: 'Object needle', cm: pos.obj }] : []),
              ...(kit.placed.image ? [{ id: 'i', label: 'Image needle', cm: pos.img, color: '#2563EB' }] : []),
              ...(kit.placed.mirror ? [{ id: 'm', label: 'Mirror', cm: MIRROR_AT, color: '#475569' }] : []),
            ]} />
          </Panel>

          {phase === 'indexU' && (
            <Panel title="Index correction for u" icon={<Calculator size={14} />}>
              <div className="grid grid-cols-2 gap-2">
                <NumField label="Mirror reading (cm)" value={f1} onChange={setF1} />
                <NumField label="Object needle (cm)" value={f2} onChange={setF2} />
              </div>
              <LabButton variant="primary" className="w-full mt-3" disabled={!contactU} onClick={submitIndexU}>Find correction</LabButton>
            </Panel>
          )}
          {phase === 'indexV' && (
            <Panel title="Index correction for v" icon={<Calculator size={14} />}>
              <NumField label="Image needle (cm)" value={f2} onChange={setF2} />
              <LabButton variant="primary" className="w-full mt-3" disabled={!contactV} onClick={submitIndexV}>Find correction</LabButton>
            </Panel>
          )}

          {phase === 'perform' && (
            <>
              <Panel title="Eye view — check parallax" icon={<Eye size={14} />}>
                <EyeView eye={eye} onEye={onEye} gapCm={gap} m={m} visible={onBench} />
                <p className="text-xs mt-1" style={{ color: LAB_COLORS.faint }}>Drag the eye sideways. Tips that stay together = no parallax.</p>
              </Panel>
              <Panel title="Record reading" icon={<Crosshair size={14} />}>
                <div className="grid grid-cols-2 gap-2">
                  <NumField label="Object needle (cm)" value={f1} onChange={setF1} />
                  <NumField label="Image needle (cm)" value={f2} onChange={setF2} />
                </div>
                <p className="text-xs mt-2" style={{ color: LAB_COLORS.faint }}>
                  Mirror at {mirrorRead?.toFixed(1)} cm · index corrections: u {cu !== null && cu >= 0 ? '+' : ''}{cu?.toFixed(1)} cm, v {cv !== null && cv >= 0 ? '+' : ''}{cv?.toFixed(1)} cm
                </p>
                <LabButton variant="primary" className="w-full mt-3" onClick={record}>Record reading</LabButton>
                <LabButton className="w-full mt-2" active={rays} onClick={() => setRays(r => !r)}>Ray diagram (theory)</LabButton>
              </Panel>
            </>
          )}

          <Panel>
            <ReadoutGrid>
              <Readout label="Readings" value={`${readings.length}/${MIN_READINGS}`} />
              <Readout label="Mean f" value={readings.length ? `−${fMean.toFixed(2)}` : '—'} unit="cm" tone={done ? 'good' : 'default'} />
            </ReadoutGrid>
          </Panel>
          {msg && <p className="text-sm px-1" role="status" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          {done && (
            <ResultBanner title={`f = −${fMean.toFixed(2)} cm (mean of uv/(u+v))`}>
              <p>With u, v &lt; 0 (in front of the mirror): f = uv/(u + v). Mean over {readings.length} readings: |f| = {fMean.toFixed(2)} cm, R = 2f ≈ {(2 * fMean).toFixed(1)} cm.</p>
              {fGraph && <p>From the 1/u–1/v graph: both intercepts ≈ 1/|f| → |f| = {fGraph.toFixed(2)} cm.</p>}
              <p>Accepted value: |f| = {F_TRUE.toFixed(1)} cm → error {errPct(fMean).toFixed(1)} %{fGraph ? ` (graph: ${errPct(fGraph).toFixed(1)} %)` : ''}. The mirror equation 1/v + 1/u = 1/f is verified when every row gives nearly the same f.</p>
            </ResultBanner>
          )}
          {readings.length >= 2 && (
            <Panel title="Graph of 1/v against 1/u (magnitudes)">
              <div className="max-w-md"><InverseGraph pts={pts} max={0.08} /></div>
            </Panel>
          )}
          <ObservationTable
            columns={['S.No.', 'Mirror (cm)', 'Object needle (cm)', 'Image needle (cm)', 'u (cm)', 'v (cm)', 'f = uv/(u+v) (cm)', '1/|u| (cm⁻¹)', '1/|v| (cm⁻¹)']}
            rows={readings.map((r, i) => [i + 1, (mirrorRead ?? MIRROR_AT).toFixed(1), r.obj.toFixed(1), r.img.toFixed(1),
              `−${r.u.toFixed(1)}`, `−${r.v.toFixed(1)}`, `−${round2(r.f).toFixed(2)}`, (1 / r.u).toFixed(4), (1 / r.v).toFixed(4)])}
            onClear={() => setReadings([])}
            emptyText="Remove parallax, read the scale and press “Record reading”."
          />
        </>
      }
    />
  );
}
