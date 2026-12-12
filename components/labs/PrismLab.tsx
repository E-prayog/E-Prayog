import React, { useRef, useState } from 'react';
import { Eye, LineChart, Ruler } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, useSvgPoint, AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable,
  type Pt, type ShelfItem,
} from '../labkit';
import {
  A_DEG, N_GLASS, SPECTRUM, W, H, BOARD, PA, PB, PC, P_IN, N1o, N2o, INC_LEN,
  add, sub, mul, dot, norm, clamp, angleBetween, angleFrom, incidentDir, trace, lineMeet, perpDist,
  beyondAC, beforeAB, quadFit, prismIndex, trueDm, type Reading,
} from './physics/prismOptics';
import { MapPin, Protractor, AngleStrip, SightView, DeviationGraph, PrismIcons } from './physics/prismParts';

/* ── Experiment rules ─────────────────────────────────────────────────────── */

const MIN_READINGS = 5;
const ALIGN_TOL = 1.0;      // board units: a pin hides the images when within this of the true ray
const MIN_PIN_GAP = 60;     // pins closer than this make the drawn line unreliable
const READ_TOL = 0.5;       // degrees: protractor read to the nearest half degree
const PHYS = LAB_COLORS.blue;
const STEPS = ['Set up apparatus', 'Set angle i', 'Stick P₁, P₂', 'Align P₃, P₄', 'Read e and δ', `${MIN_READINGS}+ readings`, 'Dₘ and n'];
const SHELF = { x: 16, y: 470, w: 828, h: 84 };
const CUSHION = { x: 46, y: 372, w: 130, h: 50 };

type Phase = 'incident' | 'pinsIn' | 'look' | 'read';
type PinId = 'p1' | 'p2' | 'p3' | 'p4';
type Pins = Record<PinId, Pt | null>;
const NO_PINS: Pins = { p1: null, p2: null, p3: null, p4: null };
const HOME: Record<PinId, Pt> = { p1: { x: 70, y: 406 }, p2: { x: 98, y: 406 }, p3: { x: 126, y: 406 }, p4: { x: 154, y: 406 } };
const PIN_NAME: Record<PinId, string> = { p1: 'P₁', p2: 'P₂', p3: 'P₃', p4: 'P₄' };

const ITEMS: ShelfItem[] = [
  { id: 'board', name: 'Drawing board + sheet', icon: PrismIcons.board, slot: BOARD,
    hint: 'The drawing board with the white sheet goes flat on the table.' },
  { id: 'prism', name: 'Glass prism', icon: PrismIcons.prism, requires: ['board'], slot: { x: PB.x - 10, y: PA.y - 10, w: PC.x - PB.x + 20, h: PB.y - PA.y + 20 },
    hint: 'Stand the prism on its refracting face exactly over the triangle traced on the sheet.' },
  { id: 'pins', name: 'Pins (cushion)', icon: PrismIcons.pins, requires: ['board'], slot: CUSHION,
    hint: 'Keep the pin cushion in the corner of the board, away from the light path.' },
  { id: 'protractor', name: 'Protractor', icon: PrismIcons.protractor, requires: ['prism'], slot: { x: 620, y: 40, w: 180, h: 80 },
    hint: 'Keep the protractor at the top-right corner of the board; you will lay it on each normal.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

const line = (a: Pt, b: Pt, props: React.SVGProps<SVGLineElement>) => <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...props} />;
const inBoard = (p: Pt) => p.x > BOARD.x + 8 && p.x < BOARD.x + BOARD.w - 8 && p.y > BOARD.y + 8 && p.y < BOARD.y + BOARD.h - 8;

const NumField: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <label className="flex flex-col gap-1 text-xs font-medium" style={{ color: LAB_COLORS.muted }}>
    {label}
    <input type="number" inputMode="decimal" step="0.5" value={value} onChange={e => onChange(e.target.value)}
      className="w-full rounded-xl px-3 py-2 text-sm border tabular-nums"
      style={{ borderColor: LAB_COLORS.line, color: LAB_COLORS.navy, fontFamily: 'var(--font-mono)' }} />
  </label>
);

/* ── Lab ──────────────────────────────────────────────────────────────────── */

const PrismLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const kit = useAssembly(ITEM_IDS);
  const ready = kit.done;
  const [i, setI] = useState(40);
  const [phase, setPhase] = useState<Phase>('incident');
  const [pins, setPins] = useState<Pins>(NO_PINS);
  const [white, setWhite] = useState(false);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [eText, setEText] = useState('');
  const [dText, setDText] = useState('');
  const [msg, setMsg] = useState('');
  const [aiming, setAiming] = useState(false);

  const dIn = incidentDir(i);
  const uOut = mul(dIn, -1);                       // from P_IN back towards the source
  const tr = trace(i, N_GLASS);
  const tir = !tr || !tr.out;

  /* Offsets of P3/P4 from the true emergent ray, as seen through face AC */
  const off = (p: Pt | null) => (p && tr?.out ? perpDist(p, tr.E, tr.out) : null);
  const o3 = off(pins.p3), o4 = off(pins.p4);
  const gap34 = pins.p3 && pins.p4 ? Math.hypot(pins.p3.x - pins.p4.x, pins.p3.y - pins.p4.y) : 0;
  const aligned = o3 !== null && o4 !== null && Math.abs(o3) <= ALIGN_TOL && Math.abs(o4) <= ALIGN_TOL;

  /* The emergent line the student actually drew through P3 and P4 */
  const student = (() => {
    if (phase !== 'read' || !pins.p3 || !pins.p4 || !tr?.out) return null;
    let v = norm(sub(pins.p4, pins.p3));
    if (dot(v, tr.out) < 0) v = mul(v, -1);
    const Es = lineMeet(pins.p3, v, PA, sub(PC, PA)) ?? tr.E;
    const O = lineMeet(P_IN, dIn, Es, v);
    return { v, Es, O, e: angleBetween(v, N2o), d: angleBetween(dIn, v) };
  })();

  /* ── Actions ── */
  const aimAt = (p: Pt) => setI(clamp(Math.round(angleFrom(N1o, sub(p, P_IN), true)), 20, 85));
  const drawIncident = () => {
    if (tir) { setMsg(`At i = ${i}° the light is totally internally reflected at face AC — nothing emerges. Use a larger angle of incidence.`); return; }
    if (readings.some(r => r.i === i)) { setMsg(`You already have a reading at i = ${i}°. Choose another angle.`); return; }
    setPhase('pinsIn');
    setMsg('Incident ray drawn. Push pins P₁ and P₂ into this pencil line, well apart (≥ 6 cm).');
  };

  const dropPin = (id: PinId, p: Pt) => {
    const back = (m: string) => { setPins(s => ({ ...s, [id]: null })); setMsg(m); };
    if (id === 'p1' || id === 'p2') {
      if (phase !== 'pinsIn') { setMsg('P₁ and P₂ are fixed for this angle. Use “New sheet” to start a new angle.'); return; }
      const t = dot(sub(p, P_IN), uOut);
      if (Math.abs(perpDist(p, P_IN, uOut)) > 10 || t < 28 || t > INC_LEN + 12 || !beforeAB(p)) {
        back(`${PIN_NAME[id]} must be pushed into the pencil line of the incident ray, outside the prism.`);
        return;
      }
      const next = { ...pins, [id]: add(P_IN, mul(uOut, t)) };
      setPins(next);
      if (next.p1 && next.p2) {
        const gap = Math.abs(dot(sub(next.p1, next.p2), uOut));
        if (gap < MIN_PIN_GAP) { setMsg('P₁ and P₂ are too close — a short base makes the line direction uncertain. Move one further out.'); return; }
        setPhase('look');
        setMsg('Now look through face AC (sight view). Push P₃ and then P₄ into the sheet so that both hide the images of P₁ and P₂.');
      } else setMsg(`${PIN_NAME[id]} fixed on the incident line.`);
      return;
    }
    if (phase !== 'look') { setMsg(phase === 'read' ? 'The emergent ray is already drawn.' : 'First fix P₁ and P₂ on the incident ray.'); return; }
    if (!inBoard(p) || !beyondAC(p)) { back(`${PIN_NAME[id]} goes on the far side of face AC, where you look through the prism.`); return; }
    setPins(s => ({ ...s, [id]: p }));
    setMsg('');
  };

  const nudge = (id: 'p3' | 'p4', dir: 1 | -1, big: boolean) => {
    const p = pins[id];
    if (!p || !tr?.out || phase !== 'look') return;
    const perp = { x: -tr.out.y, y: tr.out.x };
    setPins(s => ({ ...s, [id]: add(p, mul(perp, dir * (big ? 1 : 0.25))) }));
  };

  const drawEmergent = () => {
    if (!aligned) { setMsg('Not yet: in the sight view both P₃ and P₄ must sit exactly in line with the images of P₁ and P₂.'); return; }
    if (gap34 < MIN_PIN_GAP) { setMsg('P₃ and P₄ are aligned but too close together. Move P₄ further from the prism and re-align.'); return; }
    setPhase('read');
    setEText(''); setDText('');
    setMsg('Emergent ray drawn through P₃P₄. Lay the protractor on the normal at E to read e, and at O (where the incident ray, produced, meets it) to read δ.');
  };

  const record = () => {
    if (!student) return;
    const e = Number(eText), d = Number(dText);
    if (!eText || !Number.isFinite(e)) { setMsg('Enter the angle of emergence e read from the magnified protractor.'); return; }
    if (!dText || !Number.isFinite(d)) { setMsg('Enter the angle of deviation δ read from the magnified protractor.'); return; }
    if (Math.abs(e - student.e) > READ_TOL) { setMsg('Check e again: read where the pencil line crosses the rim, to the nearest half degree.'); return; }
    if (Math.abs(d - student.d) > READ_TOL) { setMsg('Check δ again: it is the angle between the produced incident ray and the emergent ray.'); return; }
    const row = { i, e: Math.round(e * 2) / 2, d: Math.round(d * 2) / 2 };
    setReadings(r => [...r, row].sort((a, b) => a.i - b.i));
    const check = row.i + row.e - A_DEG;
    setMsg(`Recorded i = ${row.i}°, e = ${row.e}°, δ = ${row.d}°. Check: i + e − A = ${check.toFixed(1)}° ${Math.abs(check - row.d) <= 1 ? '≈ δ ✓' : '— differs from δ, re-check your pins'}. Take a new sheet for the next angle.`);
    newSheet(false);
  };

  const newSheet = (clearMsg = true) => {
    setPhase('incident'); setPins(NO_PINS); setEText(''); setDText('');
    if (clearMsg) setMsg('');
  };
  const reset = () => { newSheet(); setI(40); setReadings([]); setWhite(false); kit.reset(); };

  /* ── Results ── */
  const q = quadFit(readings);
  const vertexI = q && q.c > 0 ? -q.b / (2 * q.c) : null;
  const minRead = readings.length ? readings.reduce((m, r) => (r.d < m.d ? r : m)) : null;
  const useFit = !!q && vertexI !== null && readings.length >= 4 && vertexI > readings[0].i && vertexI < readings[readings.length - 1].i;
  const Dm = useFit && q && vertexI !== null ? q.a + q.b * vertexI + q.c * vertexI * vertexI : minRead?.d ?? 0;
  const nCalc = prismIndex(Dm);
  const done = readings.length >= MIN_READINGS;
  const bracketed = !!minRead && readings[0].d > minRead.d && readings[readings.length - 1].d > minRead.d;

  const step = !ready ? 0 : done ? 6 : phase === 'incident' ? (readings.length ? 5 : 1) : phase === 'pinsIn' ? 2 : phase === 'look' ? 3 : 4;
  const hint = (() => {
    if (!ready) return `Set up: drag the drawing board, prism, pin cushion and protractor from the shelf onto their outlines (${kit.count}/${kit.total}).`;
    if (phase === 'incident') {
      if (done && !bracketed) return 'Your smallest δ is at the end of your range — take angles on both sides of the minimum so the curve turns up again.';
      if (done) return 'Enough readings. Dₘ is the bottom of the i–δ curve; the refractive index is worked out below.';
      return 'The protractor sits on the normal at face AB. Drag the end of the pencil ray around it to choose the angle of incidence (read i on the magnified rim, arrow keys ±1°), then press “Draw incident ray”. Spread angles from about 30° to 70°.';
    }
    if (phase === 'pinsIn') return 'Drag pins from the red cushion and push them into the incident pencil line (P₁ far, P₂ nearer the prism).';
    if (phase === 'look') {
      if (aligned && gap34 >= MIN_PIN_GAP) return 'P₃ and P₄ both hide the images — press “Draw emergent ray”.';
      return 'Looking through face AC: move P₃ and P₄ (drag, or fine-move with the arrow buttons) until they stand exactly behind the images of P₁ and P₂ in the sight view.';
    }
    return 'Read e (between the emergent ray and the normal at E) and δ (at O) from the magnified protractor rims to the nearest 0.5°, type them and record.';
  })();

  const handle = add(P_IN, mul(uOut, INC_LEN));

  return (
    <LabShell
      title="Glass Prism — Angle of Minimum Deviation"
      subtitle="Trace rays through an equilateral prism with pins exactly as on the practical sheet: fix the incident ray, align the emergent pins by eye, read e and δ with the protractor, plot i–δ and find n."
      accent={PHYS}
      steps={STEPS}
      currentStep={step}
      hint={hint}
      onReset={reset}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Drawing board with glass prism, pins and protractor"
          onPointerMove={e => { if (aiming) aimAt(toSvg(e.clientX, e.clientY)); }}
          onPointerUp={() => setAiming(false)} onPointerCancel={() => setAiming(false)}>
          <LabDefs />
          <LabWall width={W} height={H} />
          <LabTable y={BOARD.y + BOARD.h + 4} width={W} height={H - BOARD.y - BOARD.h - 4} />

          {/* Traced outline of where the prism stands (always on the sheet) */}
          {kit.placed.board && (
            <g>
              <rect x={BOARD.x} y={BOARD.y} width={BOARD.w} height={BOARD.h} rx={4} fill="#C8A27A" filter="url(#lk-shadow)" />
              <rect x={BOARD.x + 12} y={BOARD.y + 10} width={BOARD.w - 24} height={BOARD.h - 20} fill="#FFFFFF" stroke="#E2E8F0" />
              {[[BOARD.x + 18, BOARD.y + 16], [BOARD.x + BOARD.w - 18, BOARD.y + 16], [BOARD.x + 18, BOARD.y + BOARD.h - 16], [BOARD.x + BOARD.w - 18, BOARD.y + BOARD.h - 16]].map(([x, y]) => (
                <circle key={`${x}-${y}`} cx={x} cy={y} r={3} fill="#94A3B8" />
              ))}
              <path d={`M${PA.x} ${PA.y} L${PB.x} ${PB.y} L${PC.x} ${PC.y}Z`} fill="none" stroke="#64748B" strokeWidth={0.9} strokeDasharray="3 3" />
              <text x={BOARD.x + 22} y={BOARD.y + 30} fontSize={10.5} fontWeight={600} fill={LAB_COLORS.muted}>White sheet pinned to the drawing board · prism angle A = {A_DEG}°</text>
            </g>
          )}

          {kit.placed.prism && (
            <g>
              <path d={`M${PA.x} ${PA.y} L${PB.x} ${PB.y} L${PC.x} ${PC.y}Z`} fill="#E0F2FE" fillOpacity={0.55} stroke="#334E68" strokeWidth={1.6} />
              <path d={`M${PA.x} ${PA.y + 14} L${PA.x - 6} ${PA.y + 26}`} stroke="#FFFFFF" strokeWidth={2} opacity={0.7} />
              <text x={PA.x} y={PA.y - 8} textAnchor="middle" fontSize={11} fontWeight={700} fill={LAB_COLORS.navy}>A</text>
              <text x={PB.x - 12} y={PB.y + 14} fontSize={11} fontWeight={700} fill={LAB_COLORS.navy}>B</text>
              <text x={PC.x + 4} y={PC.y + 14} fontSize={11} fontWeight={700} fill={LAB_COLORS.navy}>C</text>
            </g>
          )}
          {kit.placed.pins && (
            <g>
              <rect x={CUSHION.x} y={CUSHION.y + 22} width={CUSHION.w} height={24} rx={10} fill="#B91C1C" />
              <text x={CUSHION.x + CUSHION.w / 2} y={CUSHION.y + 60} textAnchor="middle" fontSize={9} fill={LAB_COLORS.muted}>pin cushion</text>
            </g>
          )}

          {ready && (
            <g>
              {/* Normal at P_IN and the protractor on it */}
              {line(add(P_IN, mul(N1o, 120)), sub(P_IN, mul(N1o, 40)), { stroke: '#94A3B8', strokeDasharray: '4 4' })}
              {phase === 'incident' && <Protractor c={P_IN} n={N1o} r={100} flip />}

              {/* Incident ray (pencil) */}
              {line(handle, P_IN, { stroke: phase === 'incident' ? '#64748B' : '#334155', strokeWidth: phase === 'incident' ? 1.2 : 1.6, strokeDasharray: phase === 'incident' ? '6 3' : undefined })}
              {phase === 'incident' && (
                <g role="slider" tabIndex={0} aria-label={`Incident ray, angle of incidence ${i} degrees`} aria-valuenow={i} aria-valuemin={20} aria-valuemax={85}
                  className="lab-draggable" style={{ cursor: 'grab', touchAction: 'none', outline: 'none' }}
                  onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setAiming(true); }}
                  onKeyDown={e => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setI(v => clamp(v + 1, 20, 85)); }
                    if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setI(v => clamp(v - 1, 20, 85)); }
                  }}>
                  <circle cx={handle.x} cy={handle.y} r={16} fill={PHYS} opacity={0.12} />
                  <circle cx={handle.x} cy={handle.y} r={6} fill="#FFFFFF" stroke={PHYS} strokeWidth={2} />
                  <text x={handle.x + 10} y={handle.y - 8} fontSize={10} fontWeight={700} fill={PHYS}>drag</text>
                </g>
              )}

              {/* Light path (shown once the pins prove it) */}
              {phase === 'read' && student && (
                <g>
                  {line(P_IN, student.Es, { stroke: '#334155', strokeWidth: 1.4 })}
                  {line(add(student.Es, mul(N2o, 110)), sub(student.Es, mul(N2o, 40)), { stroke: '#94A3B8', strokeDasharray: '4 4' })}
                  <Protractor c={student.Es} n={N2o} r={62} flip={false} />
                  {line(student.Es, add(student.Es, mul(student.v, 270)), { stroke: '#334155', strokeWidth: 1.6 })}
                  {student.O && (
                    <g>
                      {line(P_IN, add(student.O, mul(dIn, 90)), { stroke: '#F59E0B', strokeDasharray: '5 4' })}
                      {line(student.Es, student.O, { stroke: '#F59E0B', strokeDasharray: '5 4' })}
                      <path d={`M${add(student.O, mul(dIn, 40)).x} ${add(student.O, mul(dIn, 40)).y} A40 40 0 0 1 ${add(student.O, mul(student.v, 40)).x} ${add(student.O, mul(student.v, 40)).y}`}
                        fill="none" stroke={LAB_COLORS.emerald} strokeWidth={2} />
                      <text x={add(student.O, mul(norm(add(dIn, student.v)), 54)).x} y={add(student.O, mul(norm(add(dIn, student.v)), 54)).y} fontSize={12} fontWeight={700} fill={LAB_COLORS.emerald}>δ</text>
                      <circle cx={student.O.x} cy={student.O.y} r={2.5} fill={LAB_COLORS.emerald} />
                      <text x={student.O.x + 6} y={student.O.y - 6} fontSize={10} fontWeight={700} fill={LAB_COLORS.emerald}>O</text>
                    </g>
                  )}
                  <text x={student.Es.x + 6} y={student.Es.y + 14} fontSize={10} fontWeight={700} fill={LAB_COLORS.navy}>E</text>
                </g>
              )}

              {/* White light: dispersion fan through the prism */}
              {white && phase !== 'incident' && SPECTRUM.map(s => {
                const t = trace(i, s.n);
                if (!t || !t.out) return null;
                return (
                  <g key={s.name} opacity={0.85}>
                    {line(P_IN, t.E, { stroke: s.color, strokeWidth: 1 })}
                    {line(t.E, add(t.E, mul(t.out, 230)), { stroke: s.color, strokeWidth: 1.6 })}
                  </g>
                );
              })}

              {/* Pins */}
              {(['p1', 'p2', 'p3', 'p4'] as PinId[]).map(id => {
                const isIn = id === 'p1' || id === 'p2';
                const usable = isIn ? phase === 'pinsIn' : phase === 'look';
                const at = pins[id] ?? HOME[id];
                if (!pins[id] && !usable) return <g key={id} opacity={0.55}><circle cx={at.x} cy={at.y - 14} r={5} fill={isIn ? LAB_COLORS.red : PHYS} /><line x1={at.x} x2={at.x} y1={at.y} y2={at.y - 12} stroke="#64748B" /></g>;
                return (
                  <MapPin key={id} svgRef={svgRef} at={at} color={isIn ? LAB_COLORS.red : PHYS} name={PIN_NAME[id]}
                    label={`Pin ${PIN_NAME[id]}`} disabled={!usable}
                    onDrop={p => dropPin(id, p)}
                    onNudge={isIn ? undefined : (dir, big) => nudge(id as 'p3' | 'p4', dir, big)} />
                );
              })}
              <circle cx={P_IN.x} cy={P_IN.y} r={2.5} fill={LAB_COLORS.navy} />
            </g>
          )}

          {kit.placed.protractor && !ready && (
            <path d="M650 110 A60 60 0 0 1 770 110 Z" fill="#DBEAFE" stroke={PHYS} />
          )}
          {ready && phase !== 'incident' && phase !== 'read' && (
            <path d="M650 110 A60 60 0 0 1 770 110 Z" fill="#DBEAFE" fillOpacity={0.7} stroke={PHYS} />
          )}

          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} />}
          {ready && (
            <Panel title={phase === 'read' ? 'Protractor readings (magnified)' : 'Protractor at face AB (magnified)'} icon={<Ruler size={14} />}>
              {phase === 'read' && student ? (
                <div className="flex flex-col gap-2">
                  <AngleStrip value={student.e} title="At E: emergent ray from the normal → e" />
                  <AngleStrip value={student.d} title="At O: produced incident ray to emergent ray → δ" color={LAB_COLORS.emerald} />
                  <div className="grid grid-cols-2 gap-2">
                    <NumField label="e (°)" value={eText} onChange={setEText} />
                    <NumField label="δ (°)" value={dText} onChange={setDText} />
                  </div>
                  <LabButton variant="primary" onClick={record}>Record reading</LabButton>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <AngleStrip value={i} title="Incident ray from the normal → i" />
                  <LabButton variant="primary" disabled={phase !== 'incident'} onClick={drawIncident}>Draw incident ray</LabButton>
                </div>
              )}
            </Panel>
          )}
          {ready && phase !== 'incident' && (
            <Panel title="Sight view through face AC" icon={<Eye size={14} />}>
              <SightView active={phase === 'look' || phase === 'read'} p3={o3} p4={o4} tol={ALIGN_TOL} />
              {phase === 'look' && (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  {(['p3', 'p4'] as const).map(id => (
                    <div key={id} className="flex items-center gap-1">
                      <span className="text-xs font-semibold w-7">{PIN_NAME[id]}</span>
                      <LabButton disabled={!pins[id]} onClick={() => nudge(id, -1, false)} aria-label={`Move ${id} left`}>◀</LabButton>
                      <LabButton disabled={!pins[id]} onClick={() => nudge(id, 1, false)} aria-label={`Move ${id} right`}>▶</LabButton>
                    </div>
                  ))}
                </div>
              )}
              {phase === 'look' && <LabButton variant="primary" className="w-full mt-2" disabled={!pins.p3 || !pins.p4} onClick={drawEmergent}>Draw emergent ray</LabButton>}
            </Panel>
          )}
          {ready && (
            <Panel>
              <ReadoutGrid>
                <Readout label="Prism angle A" value={A_DEG} unit="°" />
                <Readout label="Readings" value={`${readings.length}/${MIN_READINGS}`} tone={done ? 'good' : 'default'} />
              </ReadoutGrid>
              <div className="flex flex-col gap-2 mt-3">
                {phase !== 'incident' && <LabButton variant="ghost" onClick={() => newSheet()}>New sheet (change i)</LabButton>}
                <LabButton active={white} onClick={() => setWhite(w => !w)}>{white ? 'Back to sodium light' : 'Try white light (dispersion)'}</LabButton>
              </div>
            </Panel>
          )}
          {msg && <p className="text-sm px-1" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          {done && (
            <ResultBanner title={`Dₘ = ${Dm.toFixed(1)}°  →  n = ${nCalc.toFixed(3)}`}>
              <p>{useFit ? 'From the bottom of the parabola fitted to your i–δ points' : 'From your smallest recorded deviation'}, Dₘ = {Dm.toFixed(1)}°
                {vertexI !== null && useFit && <> at i ≈ {vertexI.toFixed(1)}°</>}. n = sin((A + Dₘ)/2) / sin(A/2) = sin({((A_DEG + Dm) / 2).toFixed(1)}°) / sin 30° = <b>{nCalc.toFixed(3)}</b>.</p>
              <p>Accepted n (crown glass, sodium light) = {N_GLASS} (Dₘ = {trueDm(N_GLASS).toFixed(1)}°) → error {((Math.abs(nCalc - N_GLASS) / N_GLASS) * 100).toFixed(2)} %. At minimum deviation i = e and the ray inside the prism runs parallel to the base BC.</p>
            </ResultBanner>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <ObservationTable columns={['S.No.', 'Angle of incidence i (°)', 'Angle of emergence e (°)', 'Angle of deviation δ (°)', 'i + e − A (°)']}
                rows={readings.map((r, k) => [k + 1, r.i, r.e.toFixed(1), r.d.toFixed(1), (r.i + r.e - A_DEG).toFixed(1)])} onClear={() => setReadings([])}
                emptyText="Trace a ray, read e and δ, and record it here." />
            </div>
            <Panel title="i – δ curve" icon={<LineChart size={14} />}>
              <DeviationGraph readings={readings} q={q} />
            </Panel>
          </div>
        </>
      }
    />
  );
};

export default PrismLab;
