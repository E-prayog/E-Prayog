import React, { useRef, useState } from 'react';
import { LineChart, Music, Ruler } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, useSvgPoint, useAnimationFrame, AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, seeded,
  type Pt, type ShelfItem,
} from '../labkit';
import {
  G, MU_NOMINAL, HANGER_KG, SLOT_KG, SLOTS, FORK_TAU, FORKS, fundamental, modeResponse,
  W, H, PLANK_Y, TABLE_Y, TABLE_W, BOX, PX, WIRE_Y, PEG, PULLEY, HANG_X, HANG_TOP, HANG_BASE, DISC_H,
  FORK_ON_BOX, PAD, RACK, MASS_SHELF, cmX, xCm,
  TuningFork, Bridge, SonometerBox, Hanger, MassDisc, RubberPad, Rider, ScaleStrip, FreqGraph, SonoIcons,
} from './physics/sonometerParts';

/* ── Experiment rules ─────────────────────────────────────────────────────── */

const MIN_READINGS = 4;
const READ_TOL = 0.1;       // cm — the scale is read to the nearest millimetre
const FLY_LEVEL = 0.25;     // rider leaves the wire when the local amplitude exceeds this (fraction of peak)
const MIN_SEP = 5;          // cm between the bridges
const PHYS = LAB_COLORS.blue;
const STEPS = ['Set up apparatus', 'Load the hanger', 'Strike fork, place on box', 'Slide bridge → rider flies', 'Read bridges & record', `${MIN_READINGS}+ forks, same T`, 'f·l = constant'];
const SHELF = { x: 16, y: 494, w: 848, h: 80 };

const ITEMS: ShelfItem[] = [
  { id: 'box', name: 'Sonometer box', icon: SonoIcons.box, slot: { x: BOX.x, y: BOX.y - 40, w: BOX.w + 60, h: BOX.h + 40 },
    hint: 'The hollow sonometer box lies along the table with its pulley over the right-hand edge.' },
  { id: 'bridges', name: 'Knife-edge bridges', icon: SonoIcons.bridges, requires: ['box'], slot: { x: cmX(2), y: WIRE_Y - 6, w: 96 * PX, h: BOX.y - WIRE_Y + 10 },
    hint: 'The two bridges stand on the box under the wire.' },
  { id: 'hanger', name: 'Weight hanger', icon: SonoIcons.hanger, requires: ['box'], slot: { x: HANG_X - 28, y: HANG_TOP - 30, w: 56, h: HANG_BASE - HANG_TOP + 40 },
    hint: 'Hook the weight hanger on the end of the wire that passes over the pulley.' },
  { id: 'masses', name: 'Slotted masses', icon: SonoIcons.masses, slot: { x: MASS_SHELF.x - 70, y: PLANK_Y - 70, w: 140, h: 70 },
    hint: 'Keep the slotted masses on the side shelf (top left).' },
  { id: 'pad', name: 'Rubber pad', icon: SonoIcons.pad, slot: { x: PAD.x - 50, y: PAD.y - 46, w: 100, h: 46 },
    hint: 'The rubber pad goes on the shelf — forks are struck on it, never on the table.' },
  { id: 'forks', name: 'Tuning-fork set', icon: SonoIcons.forks, slot: { x: RACK.x - 30, y: PLANK_Y - 120, w: RACK.dx * FORKS.length + 20, h: 120 },
    hint: 'Stand the tuning-fork set on the shelf at the right.' },
  { id: 'rider', name: 'Paper rider', icon: SonoIcons.rider, requires: ['bridges'], slot: { x: cmX(20), y: WIRE_Y - 30, w: cmX(55) - cmX(20), h: 36 },
    hint: 'Place the paper rider on the wire, between the bridges.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

type Held =
  | { kind: 'mass' | 'massOff' | 'bridgeL' | 'bridgeR' | 'rider'; p: Pt; off: Pt }
  | { kind: 'fork'; fork: number; p: Pt; off: Pt };
type ForkWhere = 'pad' | 'box' | 'hand';
interface Reading { f: number; T: number; L: number; R: number; l: number }
interface Flight { t0: number; x: number }

const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const NumField: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <label className="flex flex-col gap-1 text-xs font-medium" style={{ color: LAB_COLORS.muted }}>
    {label}
    <input type="number" inputMode="decimal" step="0.1" value={value} onChange={e => onChange(e.target.value)}
      className="w-full rounded-xl px-3 py-2 text-sm border tabular-nums"
      style={{ borderColor: LAB_COLORS.line, color: LAB_COLORS.navy, fontFamily: 'var(--font-mono)' }} />
  </label>
);

/* ── Lab ──────────────────────────────────────────────────────────────────── */

export const SonometerLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const kit = useAssembly(ITEM_IDS);
  const ready = kit.done;
  /* The real wire is never exactly the nominal μ (diameter tolerance ±0.75 %). */
  const [muTrue] = useState(() => MU_NOMINAL * (1 + (seeded(Date.now() % 100000)() - 0.5) * 0.03));
  const simT = useRef(0);
  const [, setFrame] = useState(0);
  const [nMass, setNMass] = useState(3);
  const [fork, setFork] = useState<number | null>(null);
  const [forkWhere, setForkWhere] = useState<ForkWhere | null>(null);
  const [strikeT, setStrikeT] = useState(0);
  const [L, setL] = useState(10);
  const [R, setR] = useState(60);
  const [riderOn, setRiderOn] = useState(true);
  const [riderX, setRiderX] = useState(35);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [flown, setFlown] = useState<{ L: number; R: number; f: number; T: number } | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [lText, setLText] = useState('');
  const [rText, setRText] = useState('');
  const [msg, setMsg] = useState('');

  /* ── Physics of the moment ── */
  const t = simT.current;
  const T = (HANGER_KG + nMass * SLOT_KG) * G;
  const lM = (R - L) / 100;
  const f0 = fundamental(lM, T, muTrue);
  const fHz = fork !== null ? FORKS[fork] : 0;
  const forkAmp = fork !== null && forkWhere !== null ? Math.exp(-(t - strikeT) / FORK_TAU) : 0;
  const drive = forkWhere === 'box' ? forkAmp : 0;
  const modes = [1, 2, 3].map(n => (drive > 0 ? modeResponse(fHz, n * f0) : 0));
  const shape = (s: number) => modes.reduce((acc, a, k) => acc + a * Math.sin((k + 1) * Math.PI * s), 0);
  const rX = clamp(riderX, L + 0.5, R - 0.5);
  const sRider = (rX - L) / (R - L);
  const riderAmp = riderOn ? drive * Math.abs(shape(sRider)) : 0;
  const animate = ready && (forkAmp > 0.004 || flight !== null);

  useAnimationFrame(dt => {
    simT.current += dt;
    if (riderOn && riderAmp > FLY_LEVEL) {
      setRiderOn(false);
      setFlight({ t0: simT.current, x: cmX(rX) }); setRiderX(rX);
      setFlown({ L, R, f: fHz, T });
      setLText(''); setRText('');
      setMsg(`The rider jumped off! The wire is resonating with the ${fHz} Hz fork. Do not move the bridges — read both knife edges on the scale.`);
    }
    if (flight && simT.current - flight.t0 > 0.7) setFlight(null);
    setFrame(k => (k + 1) % 1_000_000);
  }, animate);

  const flownValid = !!flown && Math.abs(flown.L - L) < 0.051 && Math.abs(flown.R - R) < 0.051 && flown.T === T && flown.f === fHz;

  /* ── Drag manager (whole SVG) ── */
  const start = (e: React.PointerEvent, h: Held) => {
    if (!ready) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    setHeld(h);
  };
  const grab = (e: React.PointerEvent, anchor: Pt): { p: Pt; off: Pt } => {
    const p = toSvg(e.clientX, e.clientY);
    return { p: anchor, off: { x: p.x - anchor.x, y: p.y - anchor.y } };
  };
  const moveBridge = (which: 'L' | 'R', cm: number) => {
    const v = Math.round(cm * 20) / 20;
    if (which === 'L') setL(clamp(v, 2, R - MIN_SEP)); else setR(clamp(v, L + MIN_SEP, 98));
  };

  const onMove = (e: React.PointerEvent) => {
    if (!held) return;
    const raw = toSvg(e.clientX, e.clientY);
    const p = { x: raw.x - held.off.x, y: raw.y - held.off.y };
    setHeld({ ...held, p });
    if (held.kind === 'bridgeL') moveBridge('L', xCm(p.x));
    if (held.kind === 'bridgeR') moveBridge('R', xCm(p.x));
    if (held.kind === 'rider' && riderOn) setRiderX(clamp(xCm(p.x), L + 0.5, R - 0.5));
  };

  const loadChanged = (n: number) => {
    setNMass(n);
    if (readings.length) setMsg(`Load is now ${(HANGER_KG + n * SLOT_KG).toFixed(1)} kg. For the first law keep the tension the same for all forks — readings at a new tension form a separate set.`);
  };

  const onUp = () => {
    if (!held) return;
    const p = held.p;
    const nearHanger = Math.abs(p.x - HANG_X) < 45 && p.y > HANG_TOP - 40 && p.y < HANG_BASE + 30;
    if (held.kind === 'mass') {
      if (nearHanger && nMass < SLOTS) { loadChanged(nMass + 1); if (!readings.length) setMsg(`Slotted mass added — total load ${(HANGER_KG + (nMass + 1) * SLOT_KG).toFixed(1)} kg.`); }
      else if (!nearHanger) setMsg('Slide the slotted mass onto the weight hanger (right, below the pulley).');
    } else if (held.kind === 'massOff') {
      if (!nearHanger) loadChanged(nMass - 1);
    } else if (held.kind === 'fork') {
      const onPad = Math.abs(p.x - PAD.x) < 50 && Math.abs(p.y - PAD.y) < 50;
      const onBox = p.x > BOX.x && p.x < BOX.x + BOX.w + 20 && p.y > BOX.y - 110 && p.y < BOX.y + 30;
      const struck = fork === held.fork && forkWhere !== null && forkAmp > 0.05;
      if (onPad) {
        setFork(held.fork); setForkWhere('pad'); setStrikeT(simT.current);
        setMsg(`${FORKS[held.fork]} Hz fork struck on the rubber pad — now stand its stem on the sonometer box.`);
      } else if (onBox && struck) {
        setForkWhere('box');
        setMsg('Fork stem pressed on the box: its vibration drives the wire. Slide a bridge slowly until the rider is thrown off.');
      } else if (onBox) {
        setFork(held.fork); setForkWhere(null);
        setMsg('This fork is silent — strike it on the rubber pad first (never on the table or the box).');
      } else {
        setFork(null); setForkWhere(null);
      }
    } else if (held.kind === 'rider' && !riderOn) {
      const xc = xCm(p.x);
      if (Math.abs(p.y - WIRE_Y) < 26 && xc > L + 0.5 && xc < R - 0.5) {
        setRiderOn(true); setRiderX(xc); setFlown(null);
        setMsg('Rider back on the wire. Put it near the middle of the vibrating length.');
      } else setMsg('Hang the paper rider on the wire between the two bridges.');
    }
    setHeld(null);
  };

  /* ── Recording ── */
  const record = () => {
    if (!flown || !flownValid) { setMsg('Take the reading right after the rider flies off, without moving the bridges.'); return; }
    const lt = Number(lText), rt = Number(rText);
    if (!lText || !rText || !Number.isFinite(lt) || !Number.isFinite(rt)) { setMsg('Enter both knife-edge positions read from the magnified scale (cm, to 0.1 cm).'); return; }
    if (Math.abs(lt - L) > READ_TOL + 1e-9) { setMsg('Re-read the left bridge: read the millimetre mark exactly under the knife edge.'); return; }
    if (Math.abs(rt - R) > READ_TOL + 1e-9) { setMsg('Re-read the right bridge: read the millimetre mark exactly under the knife edge.'); return; }
    const ratio = fHz / f0;
    if (Math.abs(ratio - 2) < 0.08 || Math.abs(ratio - 3) < 0.1) {
      setMsg(`The wire was vibrating in ${Math.round(ratio)} loops, not in its fundamental mode — so this length is ${Math.round(ratio)}× too long. Move the rider to the middle and find the shortest length that throws it.`);
      setFlown(null);
      return;
    }
    const row: Reading = { f: fHz, T: round2(T), L: lt, R: rt, l: Math.round((rt - lt) * 10) / 10 };
    setReadings(r => [...r.filter(x => !(x.f === row.f && x.T === row.T)), row].sort((a, b) => a.T - b.T || a.f - b.f));
    setFlown(null); setLText(''); setRText('');
    const dup = readings.some(x => x.f === row.f && x.T === row.T);
    setMsg(`${dup ? 'Replaced the earlier reading for this fork. ' : ''}Recorded: f = ${row.f} Hz, l = ${row.l.toFixed(1)} cm, f·l = ${(row.f * row.l / 100).toFixed(1)} Hz·m. Put the rider back and repeat with another fork.`);
  };

  const reset = () => {
    kit.reset(); setNMass(3); setFork(null); setForkWhere(null); setL(10); setR(60); setRiderOn(true); setRiderX(35);
    setFlight(null); setFlown(null); setHeld(null); setReadings([]); setLText(''); setRText(''); setMsg('');
  };

  /* ── Results ── */
  const byT = new Map<number, Reading[]>();
  readings.forEach(r => byT.set(r.T, [...(byT.get(r.T) ?? []), r]));
  const set = [...byT.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const forks = new Set(set.map(r => r.f)).size;
  const done = forks >= MIN_READINGS;
  const fl = set.map(r => (r.f * r.l) / 100);
  const flMean = fl.length ? fl.reduce((a, b) => a + b, 0) / fl.length : 0;
  const spread = fl.length ? ((Math.max(...fl) - Math.min(...fl)) / flMean) * 100 : 0;
  const Tset = set[0]?.T ?? T;
  const flTheory = Math.sqrt(Tset / MU_NOMINAL) / 2;
  const muExp = flMean ? Tset / (4 * flMean * flMean) : 0;
  const pts = set.map(r => ({ x: 100 / r.l, y: r.f }));
  const slope = pts.length >= 2 ? pts.reduce((a, p) => a + p.x * p.y, 0) / pts.reduce((a, p) => a + p.x * p.x, 0) : null;

  const step = !ready ? 0 : done ? 6 : flownValid ? 4 : forkWhere === 'box' && forkAmp > 0.05 ? 3 : readings.length ? 5 : nMass === 0 ? 1 : 2;
  const hint = (() => {
    if (!ready) return `Set up: drag the sonometer box, bridges, hanger, masses, rubber pad, fork set and paper rider from the shelf onto their outlines (${kit.count}/${kit.total}).`;
    if (flownValid) return 'Resonance found. Read both knife edges on the magnified scales (to 0.1 cm), type them and press “Record reading”.';
    if (done) return 'Four or more forks at one tension: f·l is the same for all — the first law. See the result below.';
    if (forkWhere === 'box' && forkAmp > 0.05) return riderOn
      ? 'Slide the right-hand bridge slowly (drag it, or use the fine ◀ ▶ buttons). Near resonance the wire blurs; the rider is thrown off exactly at resonance.'
      : 'Put the paper rider back on the wire (drag it from the box) near the middle of the vibrating length.';
    if (forkWhere === 'box') return 'The fork has died away. Drag it back to the rubber pad to strike it again.';
    if (forkWhere === 'pad') return 'Now drag the vibrating fork and stand its stem on the sonometer box.';
    return `Tension T = Mg = ${(HANGER_KG + nMass * SLOT_KG).toFixed(1)} kg × 9.78 = ${T.toFixed(1)} N (add or remove 0.5 kg slotted masses by dragging). Pick a tuning fork from the rack and strike it on the rubber pad.`;
  })();

  /* ── Drawing helpers ── */
  const xL = cmX(L), xR = cmX(R);
  const wob = Math.sin(t * 46);
  const disp = (s: number) => 9 * drive * shape(s) * wob;
  const wirePts = Array.from({ length: 41 }, (_, k) => { const s = k / 40; return `${xL + s * (xR - xL)},${WIRE_Y + disp(s)}`; }).join(' ');
  const forkPos = (k: number): Pt => {
    if (held?.kind === 'fork' && held.fork === k) return held.p;
    if (fork === k && forkWhere === 'pad') return { x: PAD.x, y: PAD.y - 16 };
    if (fork === k && forkWhere === 'box') return FORK_ON_BOX;
    return { x: RACK.x + k * RACK.dx, y: RACK.y };
  };
  const riderPos = (): { p: Pt; rot: number } => {
    if (riderOn) return { p: { x: cmX(rX), y: WIRE_Y + disp(sRider) - 1 }, rot: 0 };
    if (flight) {
      const u = clamp((t - flight.t0) / 0.7, 0, 1);
      return { p: { x: flight.x + 22 * u, y: WIRE_Y - 70 * Math.sin(Math.PI * Math.min(u * 1.3, 1)) + (BOX.y - WIRE_Y) * u * u }, rot: 360 * u };
    }
    if (held?.kind === 'rider') return { p: held.p, rot: 0 };
    return { p: { x: clamp(cmX(riderX) + 22, BOX.x + 20, BOX.x + BOX.w - 20), y: BOX.y }, rot: 150 };
  };
  const rp = riderPos();
  const massOnShelf = SLOTS - nMass;
  const bridgeKey = (which: 'L' | 'R') => (e: React.KeyboardEvent) => {
    const d = e.shiftKey ? 1 : 0.1;
    const cur = which === 'L' ? L : R;
    if (e.key === 'ArrowLeft') { e.preventDefault(); moveBridge(which, cur - d); }
    if (e.key === 'ArrowRight') { e.preventDefault(); moveBridge(which, cur + d); }
  };

  return (
    <LabShell
      title="Sonometer — First Law of Vibrating Strings"
      subtitle="Load the wire, strike a tuning fork on the rubber pad, stand it on the box and slide the bridge until the paper rider is thrown off. Repeat with several forks at the same tension and show that f × l is constant."
      accent={PHYS}
      steps={STEPS}
      currentStep={step}
      hint={hint}
      onReset={reset}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Sonometer on the lab bench"
          onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setHeld(null)}>
          <LabDefs />
          <LabWall width={W} height={H} />
          {/* Wall shelf */}
          <rect x={20} y={PLANK_Y} width={W - 40} height={8} rx={2} fill="url(#lk-wood)" />
          <rect x={60} y={PLANK_Y + 8} width={6} height={18} fill="#8B5E34" /><rect x={W - 66} y={PLANK_Y + 8} width={6} height={18} fill="#8B5E34" />
          <LabTable y={TABLE_Y} width={TABLE_W} height={H - TABLE_Y} />

          {kit.placed.masses && Array.from({ length: massOnShelf }, (_, k) => {
            const top = k === massOnShelf - 1;
            const y = PLANK_Y - (k + 1) * DISC_H;
            const dragging = top && held?.kind === 'mass';
            return (
              <g key={k} role={top ? 'button' : undefined} tabIndex={top && ready ? 0 : -1} aria-label={top ? 'Slotted mass 0.5 kg: drag onto the hanger (Enter adds it)' : undefined}
                className={top ? 'lab-draggable' : undefined} style={{ cursor: top && ready ? 'grab' : 'default', touchAction: 'none', outline: 'none' }}
                onPointerDown={top ? e => start(e, { kind: 'mass', ...grab(e, { x: MASS_SHELF.x, y }) }) : undefined}
                onKeyDown={top ? e => { if (ready && (e.key === 'Enter' || e.key === ' ') && nMass < SLOTS) { e.preventDefault(); loadChanged(nMass + 1); } } : undefined}>
                {!dragging && <MassDisc x={MASS_SHELF.x} y={y} />}
              </g>
            );
          })}
          {kit.placed.masses && <text x={MASS_SHELF.x} y={PLANK_Y + 22} textAnchor="middle" fontSize={8.5} fill={LAB_COLORS.muted}>0.5 kg slotted masses</text>}
          {kit.placed.pad && <RubberPad />}
          {kit.placed.forks && <rect x={RACK.x - 24} y={RACK.y - 6} width={RACK.dx * FORKS.length} height={6} rx={2} fill="#8B5E34" />}

          {kit.placed.box && (
            <g>
              <SonometerBox />
              {/* Wire: peg → left bridge, vibrating segment, right bridge → pulley → hanger */}
              <polyline points={`${PEG.x},${PEG.y} ${kit.placed.bridges ? `${xL},${WIRE_Y}` : `${cmX(10)},${WIRE_Y + 18}`}`} fill="none" stroke="#64748B" strokeWidth={1.3} />
              {kit.placed.bridges
                ? <polyline points={wirePts} fill="none" stroke="#475569" strokeWidth={1.4} />
                : <line x1={cmX(10)} y1={WIRE_Y + 18} x2={cmX(60)} y2={WIRE_Y + 18} stroke="#64748B" strokeWidth={1.3} />}
              <polyline points={`${kit.placed.bridges ? `${xR},${WIRE_Y}` : `${cmX(60)},${WIRE_Y + 18}`} ${PULLEY.x - 2},${PULLEY.y - PULLEY.r}`} fill="none" stroke="#64748B" strokeWidth={1.3} />
              {kit.placed.hanger && <line x1={HANG_X} y1={PULLEY.y} x2={HANG_X} y2={HANG_TOP - 16} stroke="#64748B" strokeWidth={1.3} />}
              {drive > 0.02 && kit.placed.bridges && (
                <polygon points={`${xL},${WIRE_Y} ${Array.from({ length: 41 }, (_, k) => { const s = k / 40; return `${xL + s * (xR - xL)},${WIRE_Y - Math.abs(9 * drive * shape(s))}`; }).join(' ')} ${xR},${WIRE_Y} ${Array.from({ length: 41 }, (_, k) => { const s = 1 - k / 40; return `${xL + s * (xR - xL)},${WIRE_Y + Math.abs(9 * drive * shape(s))}`; }).join(' ')}`}
                  fill="#94A3B8" fillOpacity={0.25} />
              )}
            </g>
          )}

          {kit.placed.bridges && (['L', 'R'] as const).map(w => {
            const x = w === 'L' ? xL : xR;
            return (
              <g key={w} role="slider" tabIndex={ready ? 0 : -1} aria-label={`${w === 'L' ? 'Left' : 'Right'} bridge position (arrow keys 0.1 cm, shift 1 cm)`}
                aria-valuenow={w === 'L' ? L : R} className="lab-draggable" style={{ cursor: ready ? 'ew-resize' : 'default', touchAction: 'none', outline: 'none' }}
                onPointerDown={e => start(e, { kind: w === 'L' ? 'bridgeL' : 'bridgeR', ...grab(e, { x, y: WIRE_Y }) })}
                onKeyDown={ready ? bridgeKey(w) : undefined}>
                <rect x={x - 16} y={WIRE_Y - 6} width={32} height={BOX.y - WIRE_Y + 8} fill="transparent" />
                <Bridge x={x} active={held?.kind === (w === 'L' ? 'bridgeL' : 'bridgeR')} />
              </g>
            );
          })}
          {kit.placed.bridges && (
            <g pointerEvents="none">
              <line x1={xL} x2={xR} y1={WIRE_Y - 34} y2={WIRE_Y - 34} stroke={PHYS} strokeWidth={0.8} markerStart="url(#sn-arr)" markerEnd="url(#sn-arr)" />
              <text x={(xL + xR) / 2} y={WIRE_Y - 38} textAnchor="middle" fontSize={10} fontWeight={700} fill={PHYS}>vibrating length l</text>
            </g>
          )}

          {kit.placed.hanger && (
            <g role="button" tabIndex={ready && nMass > 0 ? 0 : -1} aria-label={`Weight hanger with ${nMass} slotted masses: drag the top mass off to remove it (Delete removes)`}
              style={{ cursor: ready && nMass > 0 ? 'grab' : 'default', touchAction: 'none', outline: 'none' }} className="lab-draggable"
              onPointerDown={e => { if (nMass > 0) start(e, { kind: 'massOff', ...grab(e, { x: HANG_X, y: HANG_BASE - nMass * DISC_H }) }); }}
              onKeyDown={e => { if (ready && nMass > 0 && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); loadChanged(nMass - 1); } }}>
              <Hanger n={held?.kind === 'massOff' ? nMass - 1 : nMass} />
            </g>
          )}

          {kit.placed.forks && FORKS.map((f, k) => {
            const pos = forkPos(k);
            const active = fork === k && forkWhere !== null;
            return (
              <g key={f} role="button" tabIndex={ready ? 0 : -1} aria-label={`${f} hertz tuning fork: drag to the rubber pad to strike it, then onto the box (Enter does both)`}
                className="lab-draggable" style={{ cursor: ready ? 'grab' : 'default', touchAction: 'none', outline: 'none' }}
                onPointerDown={e => {
                  if (!ready) return;
                  if (fork !== null && fork !== k) { setFork(null); setForkWhere(null); }
                  if (fork === k && forkWhere) setForkWhere('hand');
                  start(e, { kind: 'fork', fork: k, ...grab(e, pos) });
                }}
                onKeyDown={e => {
                  if (!ready || (e.key !== 'Enter' && e.key !== ' ')) return;
                  e.preventDefault();
                  setFork(k); setForkWhere('box'); setStrikeT(simT.current);
                  setMsg(`${f} Hz fork struck on the pad and placed on the box.`);
                }}>
                <rect x={pos.x - 16} y={pos.y - 24 - 60 * Math.sqrt(256 / f)} width={32} height={30 + 60 * Math.sqrt(256 / f)} fill="transparent" />
                <TuningFork x={pos.x} y={pos.y} f={f} amp={active ? forkAmp : 0} t={t} highlight={active} />
              </g>
            );
          })}

          {kit.placed.rider && (
            <g role="button" tabIndex={ready ? 0 : -1} aria-label={riderOn ? 'Paper rider on the wire (arrow keys move it)' : 'Paper rider on the box: drag it back onto the wire (Enter replaces it)'}
              className="lab-draggable" style={{ cursor: ready ? 'grab' : 'default', touchAction: 'none', outline: 'none' }}
              onPointerDown={e => { if (!flight) start(e, { kind: 'rider', ...grab(e, rp.p) }); }}
              onKeyDown={e => {
                if (!ready) return;
                if (!riderOn && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setRiderOn(true); setRiderX((L + R) / 2); setFlown(null); }
                if (riderOn && e.key === 'ArrowLeft') { e.preventDefault(); setRiderX(x => clamp(x - 0.5, L + 0.5, R - 0.5)); }
                if (riderOn && e.key === 'ArrowRight') { e.preventDefault(); setRiderX(x => clamp(x + 0.5, L + 0.5, R - 0.5)); }
              }}>
              <circle cx={rp.p.x} cy={rp.p.y - 4} r={12} fill="transparent" />
              <Rider x={rp.p.x} y={rp.p.y} rot={rp.rot} />
            </g>
          )}

          {held?.kind === 'mass' && <MassDisc x={held.p.x} y={held.p.y} />}
          {held?.kind === 'massOff' && <MassDisc x={held.p.x} y={held.p.y} />}

          <defs>
            <marker id="sn-arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" fill={PHYS} /></marker>
          </defs>
          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} />}
          {ready && (
            <Panel title="Bridges (fine adjustment)" icon={<Ruler size={14} />}>
              <div className="grid grid-cols-2 gap-2">
                {(['L', 'R'] as const).map(w => (
                  <div key={w} className="flex items-center gap-1">
                    <span className="text-xs font-semibold w-10">{w === 'L' ? 'Left' : 'Right'}</span>
                    <LabButton onClick={() => moveBridge(w, (w === 'L' ? L : R) - 0.1)} aria-label={`Move ${w === 'L' ? 'left' : 'right'} bridge 1 mm left`}>◀</LabButton>
                    <LabButton onClick={() => moveBridge(w, (w === 'L' ? L : R) + 0.1)} aria-label={`Move ${w === 'L' ? 'left' : 'right'} bridge 1 mm right`}>▶</LabButton>
                  </div>
                ))}
              </div>
              <p className="text-xs mt-2" style={{ color: LAB_COLORS.faint }}>Each click moves the knife edge by 1 mm. Drag the bridge on the box for big moves.</p>
              <div className="flex flex-col gap-2 mt-3">
                <ScaleStrip value={L} title="Left knife edge (magnified)" />
                <ScaleStrip value={R} title="Right knife edge (magnified)" />
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <NumField label="Left bridge (cm)" value={lText} onChange={setLText} />
                <NumField label="Right bridge (cm)" value={rText} onChange={setRText} />
              </div>
              <LabButton variant="primary" className="w-full mt-2" disabled={!flownValid} onClick={record}>Record reading</LabButton>
            </Panel>
          )}
          {ready && (
            <Panel title="Load & fork" icon={<Music size={14} />}>
              <ReadoutGrid>
                <Readout label="Load M" value={(HANGER_KG + nMass * SLOT_KG).toFixed(1)} unit="kg" />
                <Readout label="Tension T = Mg" value={T.toFixed(1)} unit="N" />
                <Readout label="Fork" value={fork !== null ? FORKS[fork] : '—'} unit={fork !== null ? 'Hz' : undefined} />
                <Readout label="Fork sound" value={forkAmp > 0.05 ? `${Math.round(forkAmp * 100)} %` : 'silent'} tone={forkAmp > 0.3 ? 'good' : 'default'} />
              </ReadoutGrid>
            </Panel>
          )}
          {msg && <p className="text-sm px-1" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          {done && (
            <ResultBanner title={`f · l = ${flMean.toFixed(1)} Hz·m — constant within ${spread.toFixed(1)} % (first law verified)`}>
              <p>At T = {Tset.toFixed(1)} N your {set.length} forks give f·l = {fl.map(v => v.toFixed(1)).join(', ')} Hz·m. Since f·l is constant, f ∝ 1/l: the f–1/l graph is a straight line through the origin (slope {slope?.toFixed(1)} Hz·m).</p>
              <p>Theory: f·l = ½√(T/μ) = ½√({Tset.toFixed(1)} / {(MU_NOMINAL * 1000).toFixed(3)}×10⁻³) = {flTheory.toFixed(1)} Hz·m → difference {((Math.abs(flMean - flTheory) / flTheory) * 100).toFixed(1)} %. Linear density from your data μ = T / 4(fl)² = {(muExp * 1000).toFixed(3)} g/m (nominal {(MU_NOMINAL * 1000).toFixed(3)} g/m).</p>
            </ResultBanner>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <ObservationTable
                columns={['S.No.', 'Fork f (Hz)', 'Tension T (N)', 'Left bridge (cm)', 'Right bridge (cm)', 'l (cm)', '1/l (m⁻¹)', 'f·l (Hz·m)']}
                rows={readings.map((r, k) => [k + 1, r.f, r.T.toFixed(1), r.L.toFixed(1), r.R.toFixed(1), r.l.toFixed(1), (100 / r.l).toFixed(2), (r.f * r.l / 100).toFixed(1)])}
                onClear={() => setReadings([])}
                emptyText="Find resonance for a fork, read both bridges and record." />
            </div>
            <Panel title="f vs 1/l" icon={<LineChart size={14} />}>
              <FreqGraph pts={pts} slope={slope} />
            </Panel>
          </div>
        </>
      }
    />
  );
};

export default SonometerLab;
