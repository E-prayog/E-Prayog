import React, { useRef, useState } from 'react';
import { Ruler, Search, Cable } from 'lucide-react';
import {
  LabShell, Panel, LabButton, ObservationTable, ResultBanner, ReadoutGrid, Readout, LAB_COLORS,
  LabDefs, Draggable, useSvgPoint, type Pt,
  AssemblyLayer, useAssembly, SetupChecklist, LabWall, LabTable, type ShelfItem,
} from '../labkit';

/* ── Instrument model ─────────────────────────────────────────────────────────
 * Pitch 0.5 mm, 50 circular divisions → LC = 0.5 / 50 = 0.01 mm.
 * Exact values are integers in LC units (0.01 mm). Reading R = gap + zero error.
 * The pitch scale has whole-mm marks above the datum line and half-mm marks below.
 */

type ZeroMode = 'none' | 'positive' | 'negative';
type Contact = 'none' | 'thimble' | 'ratchet';

const PITCH = 0.5, DIVS = 50, LC = PITCH / DIVS;
const MAX_S = 11.5;
const RATCHET_STEP = 0.25; // mm per ratchet click before contact
const POSITION_VAR = [0, 1, -1, 0, 2, -1, 1];
const MIN_READINGS = 3, TARGET_READINGS = 5;
const STEPS = ['Set up apparatus', 'Pitch & least count', 'Zero error (ratchet)', 'Place wire', 'Close with ratchet', 'Read PSR + CSR', `Repeat (${TARGET_READINGS})`, 'Mean d & area'];

const W = 800, H = 560;
const TABLE_Y = 272;
const SHELF = { x: 16, y: 468, w: 768, h: 84 };
const AX = 150, AY = 140, SPX = 14; // anvil face, axis, px per mm
const SL0 = AX + 12 * SPX + 8, PZ = SL0 + 16; // sleeve start, pitch-scale zero
const TH_W = 116, TH_R = 34;
const Z = { x: 24, y: 282, w: 520, h: 166 };
const ZE_X = Z.x + 320, ZY = Z.y + 92, ZP = 70, ZC = 13; // zoom: thimble edge x, datum y, px/mm, px/division
const TRAY = { x: 566, y: 282, w: 210, h: 166 };
const TRAY_PT = { x: TRAY.x + TRAY.w / 2, y: TRAY.y + 96 };

const randInt = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const zeroUnits = (m: ZeroMode) => (m === 'none' ? 0 : m === 'positive' ? randInt(2, 6) : -randInt(2, 6));
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;
const mod = (a: number, n: number) => ((a % n) + n) % n;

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
  { id: 'gauge', name: 'Screw gauge', slot: { x: AX - 56, y: AY - 64, w: 470, h: 196 },
    icon: <g><path d="M-30 -14 V10 Q-30 22 -18 22 H10 Q20 22 20 10 V-4" fill="none" stroke="#1E3A5F" strokeWidth={7} /><rect x={-28} y={-18} width={8} height={6} fill="#9AA5B1" /><rect x={14} y={-22} width={22} height={14} rx={2} fill="#CBD2D9" stroke="#475569" /></g>,
    hint: 'Rest the screw gauge on the table with the U-frame down and the thimble to the right.' },
  { id: 'lens', name: 'Magnifying glass', requires: ['gauge'], slot: Z,
    icon: <g><circle cx={-6} cy={-6} r={15} fill="#E0F2FE" fillOpacity={0.6} stroke="#334E68" strokeWidth={3} /><line x1={5} y1={5} x2={20} y2={20} stroke="#7C2D12" strokeWidth={6} strokeLinecap="round" /></g>,
    hint: 'Place the magnifying glass on the large outline under the gauge, to read the sleeve and thimble scales.' },
  { id: 'wire', name: 'Wire sample', slot: TRAY,
    icon: <path d="M-26 10 C-10 -16 10 16 26 -10" fill="none" stroke="#EA580C" strokeWidth={4} strokeLinecap="round" />,
    hint: 'Put the wire sample on the table at the right.' },
];
const ITEM_IDS = ITEMS.map(i => i.id);

interface Reading { psr: number; csr: number; total: number; corrected: number }

const ScrewGaugeLab: React.FC = () => {
  const svgRef = useRef<SVGSVGElement>(null);
  const toSvg = useSvgPoint(svgRef);
  const drag = useRef<{ y0: number; s0: number; scale: number } | null>(null);

  const [wireUnits, setWireUnits] = useState(() => randInt(40, 95));
  const [zeroMode, setZeroMode] = useState<ZeroMode>('negative');
  const [zeUnits, setZeUnits] = useState(() => zeroUnits('negative'));
  const [s, setS] = useState(2.0);
  const [turned, setTurned] = useState(0);
  const [placed, setPlaced] = useState(false);
  const [contact, setContact] = useState<Contact>('none');
  const [lcOk, setLcOk] = useState(false);
  const [zeOk, setZeOk] = useState(false);
  const [pitchText, setPitchText] = useState('');
  const [lcText, setLcText] = useState('');
  const [zeText, setZeText] = useState('');
  const [psrText, setPsrText] = useState('');
  const [csrText, setCsrText] = useState('');
  const [wrong, setWrong] = useState(0);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [msg, setMsg] = useState('');
  const kit = useAssembly(ITEM_IDS);
  const ready = kit.done;

  const dUnits = wireUnits + POSITION_VAR[readings.length % POSITION_VAR.length];
  const dNow = dUnits / 100;
  const minS = placed ? dNow : 0;
  const atStop = near(s, minS);
  const ze = zeUnits / 100;
  const ratchetOk = atStop && contact === 'ratchet';
  const R = atStop ? (placed ? dUnits : 0) / 100 + ze : s + ze; // mm
  const rUnits = Math.round(R * 100);
  const ansPsrUnits = Math.floor(rUnits / DIVS) * DIVS;
  const ansCsr = rUnits - ansPsrUnits;
  const done = readings.length >= TARGET_READINGS;

  /* Turning the thimble (drag up/down = roll the drum) */
  const moveTo = (next: number, via: Contact) => {
    const clamped = Math.min(MAX_S, Math.max(minS, next));
    const snapped = clamped < minS + 0.004 ? minS : Math.round(clamped * 1000) / 1000;
    setTurned(t => t + Math.abs(snapped - s) / PITCH);
    setS(snapped);
    setContact(near(snapped, minS) ? (via === 'ratchet' || (contact === 'ratchet' && near(s, minS)) ? 'ratchet' : via) : 'none');
    if (near(snapped, minS) && via === 'thimble' && !near(s, minS)) setMsg('You tightened with the thimble — that can squeeze the wire. Back off a little and finish with the ratchet.');
  };
  const onDown = (scale: number) => (e: React.PointerEvent<SVGGElement>) => {
    if (!ready) { setMsg('Finish setting up the apparatus first.'); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y0: toSvg(e.clientX, e.clientY).y, s0: s, scale };
  };
  const onMove = (e: React.PointerEvent<SVGGElement>) => {
    if (!drag.current) return;
    const dy = toSvg(e.clientX, e.clientY).y - drag.current.y0;
    moveTo(drag.current.s0 + dy * drag.current.scale, 'thimble');
  };
  const onUp = (e: React.PointerEvent<SVGGElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKey = (e: React.KeyboardEvent<SVGGElement>) => {
    if (!ready) return;
    const map: Record<string, number> = { ArrowDown: LC, ArrowUp: -LC, PageDown: PITCH, PageUp: -PITCH };
    if (map[e.key] !== undefined) { e.preventDefault(); moveTo(s + map[e.key] * (e.shiftKey ? 10 : 1), 'thimble'); }
  };
  const ratchet = () => {
    if (!ready) { setMsg('Finish setting up the apparatus first.'); return; }
    if (atStop) {
      setContact('ratchet');
      setMsg('Click-click — the ratchet slips. Gentle, uniform contact: you can now take the reading.');
      return;
    }
    moveTo(Math.max(minS, s - RATCHET_STEP), 'ratchet');
    setMsg('');
  };

  const placeWire = (p: Pt): boolean => {
    const inGap = p.x > AX - 20 && p.x < AX + s * SPX + 20 && p.y > AY - 90 && p.y < AY + 90;
    const keyboard = p.x === TRAY_PT.x && p.y === TRAY_PT.y;
    if (!inGap && !keyboard) return false;
    if (s < dNow + 0.2) { setMsg('Open the gap first: turn the thimble (drag it downward) so the wire fits.'); return false; }
    setPlaced(true); setContact('none'); setMsg('');
    return true;
  };

  const checkLc = () => {
    const p = Number(pitchText), l = Number(lcText);
    if (pitchText !== '' && lcText !== '' && near(p, PITCH, 1e-6) && near(l, LC, 1e-6)) {
      setLcOk(true); setMsg('Correct: pitch = 0.5 mm per rotation; LC = pitch / 50 = 0.01 mm.');
    } else setMsg('Watch the thimble edge move along the pitch scale for one full rotation (50 divisions). That distance is the pitch; LC = pitch ÷ 50.');
  };
  const checkZe = () => {
    const v = Number(zeText);
    if (zeText !== '' && near(v, ze, 0.0005)) {
      setZeOk(true); setWrong(0); moveTo(2.0, 'thimble'); setContact('none');
      setMsg(ze === 0 ? 'Correct — no zero error.' : `Correct — zero error = ${ze > 0 ? '+' : ''}${ze.toFixed(2)} mm.`);
    } else {
      setWrong(w => w + 1);
      setMsg(ze >= 0
        ? 'If the circular-scale zero is BELOW the datum line, ZE = +(division on datum) × LC.'
        : 'The circular-scale zero is ABOVE the datum line, so ZE is negative: ZE = −(50 − n) × LC, n = division on the datum line.');
    }
  };
  const checkReading = () => {
    if (psrText === '' || csrText === '') { setMsg('Enter both the PSR (mm) and the CSR.'); return; }
    const p = Number(psrText), c = Number(csrText);
    const psrRight = near(p, ansPsrUnits / 100, 0.0005), csrRight = c === ansCsr;
    if (!psrRight || !csrRight) {
      setWrong(w => w + 1);
      setMsg(!psrRight
        ? 'PSR is wrong: it is the last visible mark on the sleeve left of the thimble edge — include a half-mm mark (below the datum) if one is uncovered.'
        : 'CSR is wrong: read the circular-scale division exactly on the datum line.');
      return;
    }
    const total = Math.round(p * 100 + c) / 100;
    const corrected = Math.round((total - ze) * 100) / 100;
    setReadings(r => [...r, { psr: p, csr: c, total, corrected }]);
    setPsrText(''); setCsrText(''); setWrong(0);
    setMsg(`Reading ${readings.length + 1} recorded. The wire has been moved to a new position — open slightly and close with the ratchet again.`);
    setS(v => v + 0.3); setContact('none');
  };

  const changeZero = (m: ZeroMode) => {
    setZeroMode(m); setZeUnits(zeroUnits(m)); setZeOk(false); setZeText(''); setPlaced(false);
    setReadings([]); setWrong(0); setContact('none'); setMsg('');
  };
  const newWire = () => {
    setWireUnits(randInt(40, 95)); setPlaced(false); setReadings([]); setS(2.0); setContact('none');
    setPsrText(''); setCsrText(''); setWrong(0); setMsg('');
  };
  const resetAll = () => { setLcOk(false); setPitchText(''); setLcText(''); setTurned(0); changeZero('negative'); newWire(); kit.reset(); };

  /* Results */
  const meanD = readings.length ? readings.reduce((a, r) => a + r.corrected, 0) / readings.length : 0;
  const area = (Math.PI * meanD ** 2) / 4;
  const trueD = wireUnits / 100;
  const errPct = trueD ? (Math.abs(meanD - trueD) / trueD) * 100 : 0;

  const stepIdx = !ready ? 0 : !lcOk ? 1 : !zeOk ? 2 : !placed ? 3 : readings.length >= MIN_READINGS && done ? 8
    : ratchetOk ? 5 : readings.length > 0 ? 6 : 4;
  const showHelp = wrong >= 2;

  const hint = (() => {
    if (!ready) return `Set up your bench: drag the screw gauge, the magnifying glass and the wire sample from the shelf onto their outlines (${kit.count}/${kit.total} placed).`;
    if (!lcOk) return turned < 1
      ? 'Turn the thimble one full rotation (drag it up/down, or focus it and use ↑ ↓ / PgUp PgDn) and watch how far its edge moves along the pitch scale.'
      : 'Now enter the pitch (mm per rotation) and the least count (mm) in the panel.';
    if (!zeOk) {
      if (!near(s, 0)) return 'Close the gap: turn the thimble up until nearly closed, then finish with the ratchet (click the ratchet knob).';
      if (contact !== 'ratchet') return 'Use the ratchet for the final contact — click the ratchet knob until it slips.';
      return 'Anvil and spindle touching. Is the circular-scale 0 on the datum line? Read the zero error from the zoom lens and enter it (mm, signed).';
    }
    if (!placed) return 'Open the gap wider than the wire (drag the thimble down), then drag the wire from the tray into the gap.';
    if (done) return 'All positions measured — see the mean diameter and cross-sectional area below.';
    if (!atStop) return 'Turn the thimble up to bring the spindle close to the wire, then click the ratchet until it slips.';
    if (contact !== 'ratchet') return 'Finish with the ratchet (click it) for gentle contact — never force the thimble.';
    return showHelp
      ? 'Help: PSR = last uncovered sleeve mark (top = whole mm, bottom = +0.5 mm). CSR = division on the datum line (highlighted).'
      : 'Gentle contact made. Read the PSR on the sleeve and the CSR on the thimble (zoom lens), enter them and record.';
  })();

  /* Drawing values */
  const edgeX = PZ + R * SPX;
  const spindleX = AX + s * SPX;
  const c = mod(R, PITCH) / LC; // circular-scale division on datum (continuous)
  const zx = (mm: number) => ZE_X + (mm - R) * ZP;
  const sleeveMarks: number[] = [];
  for (let m = Math.max(0, Math.floor(R - 5)); m <= Math.ceil(R); m++) sleeveMarks.push(m);

  return (
    <LabShell
      title="Screw Gauge — Diameter of a Wire"
      subtitle="Find the pitch and least count, check zero error with the ratchet, grip the wire gently, read PSR and CSR yourself and compute the mean diameter and cross-sectional area."
      accent={LAB_COLORS.blue}
      steps={STEPS}
      currentStep={stepIdx}
      hint={hint}
      onReset={resetAll}
      bench={
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="group" aria-label="Screw gauge bench">
          <LabDefs />
          <defs>
            <clipPath id="sg-zoom"><rect x={Z.x} y={Z.y} width={Z.w} height={Z.h} rx={14} /></clipPath>
            <clipPath id="sg-thimble"><rect x={edgeX} y={AY - TH_R} width={TH_W} height={TH_R * 2} /></clipPath>
            <linearGradient id="sg-drum" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#94A3B8" /><stop offset="0.45" stopColor="#F1F5F9" /><stop offset="1" stopColor="#64748B" />
            </linearGradient>
          </defs>
          <LabWall width={W} height={H} />
          <LabTable y={TABLE_Y} width={W} height={H - TABLE_Y} />

          {kit.placed.gauge && <>

          {/* U-frame and anvil */}
          <g filter="url(#lk-shadow)">
            <path d={`M${AX - 40} ${AY - 18} V${AY + 70} Q${AX - 40} ${AY + 120} ${AX + 10} ${AY + 120} H${SL0 - 20} Q${SL0 + 20} ${AY + 120} ${SL0 + 20} ${AY + 70} V${AY + 18} H${SL0 - 6} V${AY + 60} Q${SL0 - 6} ${AY + 96} ${SL0 - 40} ${AY + 96} H${AX + 10} Q${AX - 16} ${AY + 96} ${AX - 16} ${AY + 60} V${AY - 18} Z`}
              fill="#1E3A5F" />
            <rect x={AX - 30} y={AY - 9} width={30} height={18} fill="url(#lk-metal)" stroke="#64748B" />
            <text x={AX + 60} y={AY + 113} textAnchor="middle" fontSize={10} fill="#BFDBFE">LC 0.01 mm · pitch 0.5 mm</text>
          </g>

          {/* Wire */}
          {placed && <rect x={AX} y={AY - 70} width={dNow * SPX} height={150} rx={1} fill="#EA580C" stroke="#9A3412" strokeWidth={0.6} />}

          {/* Spindle + sleeve with pitch scale */}
          <rect x={spindleX} y={AY - 9} width={edgeX - spindleX + 4} height={18} fill="url(#lk-metal)" stroke={atStop ? LAB_COLORS.emerald : '#64748B'} strokeWidth={atStop ? 2 : 1} />
          <rect x={SL0} y={AY - 17} width={edgeX - SL0 + 2} height={34} fill="#E2E8F0" stroke="#64748B" />
          <line x1={SL0} x2={edgeX} y1={AY} y2={AY} stroke="#102A43" strokeWidth={0.8} />
          {Array.from({ length: 25 }, (_, i) => {
            const x = PZ + i * 0.5 * SPX;
            if (x > edgeX) return null;
            const whole = i % 2 === 0;
            return <line key={i} x1={x} x2={x} y1={AY} y2={whole ? AY - 8 : AY + 8} stroke="#102A43" strokeWidth={0.8} />;
          })}

          {/* Thimble: drag vertically to roll the drum */}
          <g onPointerDown={onDown(0.01)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
            tabIndex={0} role="slider" aria-label="Thimble: drag up to close, down to open; arrow keys turn one division"
            aria-valuemin={0} aria-valuemax={MAX_S} aria-valuenow={Number(s.toFixed(2))}
            className="lab-draggable" style={{ cursor: 'ns-resize', touchAction: 'none', outline: 'none' }}>
            <rect x={edgeX} y={AY - TH_R} width={TH_W} height={TH_R * 2} rx={4} fill="url(#sg-drum)" stroke="#475569" filter="url(#lk-shadow)" />
            <g clipPath="url(#sg-thimble)">
              {Array.from({ length: DIVS }, (_, j) => {
                const phi = (2 * Math.PI * (j - c)) / DIVS;
                if (Math.cos(phi) <= 0) return null;
                const y = AY - TH_R * Math.sin(phi);
                return <line key={j} x1={edgeX} x2={edgeX + (j % 5 === 0 ? 14 : 8)} y1={y} y2={y} stroke="#102A43" strokeWidth={0.8} />;
              })}
              {Array.from({ length: 14 }, (_, k) => (
                <line key={k} x1={edgeX + 50 + k * 4.5} x2={edgeX + 50 + k * 4.5} y1={AY - TH_R} y2={AY + TH_R} stroke="#475569" strokeOpacity={0.45} />
              ))}
            </g>
            <text x={edgeX + TH_W / 2} y={AY + TH_R + 16} textAnchor="middle" fontSize={10} fill={LAB_COLORS.muted}>thimble ⇅ drag</text>
          </g>

          {/* Ratchet knob */}
          <g onClick={ratchet} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ratchet(); } }}
            tabIndex={0} role="button" aria-label="Ratchet: click to close gently" className="lab-draggable" style={{ cursor: 'pointer', outline: 'none' }}>
            <rect x={edgeX + TH_W} y={AY - 18} width={14} height={36} fill="url(#lk-metal)" stroke="#64748B" />
            <rect x={edgeX + TH_W + 14} y={AY - 22} width={34} height={44} rx={6} fill={ratchetOk ? '#D1FAE5' : 'url(#sg-drum)'} stroke={ratchetOk ? LAB_COLORS.emerald : '#475569'} />
            {[0, 1, 2, 3].map(k => <line key={k} x1={edgeX + TH_W + 20 + k * 7} x2={edgeX + TH_W + 20 + k * 7} y1={AY - 18} y2={AY + 18} stroke="#475569" strokeOpacity={0.5} />)}
            <text x={edgeX + TH_W + 31} y={AY - 28} textAnchor="middle" fontSize={10} fontWeight={700} fill={LAB_COLORS.blue}>ratchet</text>
          </g>
          </>}

          {/* Zoom lens (needs the magnifying glass) */}
          {kit.placed.lens && <g aria-hidden>
          <line x1={edgeX + 6} y1={AY + TH_R + 2} x2={ZE_X} y2={Z.y} stroke={LAB_COLORS.teal} strokeDasharray="4 3" strokeOpacity={0.6} />
            <rect x={Z.x} y={Z.y} width={Z.w} height={Z.h} rx={14} fill="#FFFFFF" stroke={LAB_COLORS.teal} strokeWidth={2} />
            <g clipPath="url(#sg-zoom)">
              <rect x={Z.x} y={ZY - 34} width={ZE_X - Z.x} height={68} fill="#E2E8F0" />
              <line x1={Z.x} x2={ZE_X} y1={ZY} y2={ZY} stroke="#102A43" strokeWidth={1.6} />
              {sleeveMarks.map(m => (
                <g key={m}>
                  {zx(m) <= ZE_X && <line x1={zx(m)} x2={zx(m)} y1={ZY} y2={ZY - 24} stroke="#102A43" strokeWidth={2} />}
                  {zx(m) <= ZE_X && <text x={zx(m)} y={ZY - 40} textAnchor="middle" fontSize={13} fontWeight={700} fill={LAB_COLORS.navy}>{m}</text>}
                  {zx(m + 0.5) <= ZE_X && <line x1={zx(m + 0.5)} x2={zx(m + 0.5)} y1={ZY} y2={ZY + 24} stroke="#102A43" strokeWidth={2} />}
                </g>
              ))}
              <rect x={ZE_X} y={Z.y} width={Z.x + Z.w - ZE_X} height={Z.h} fill="url(#sg-drum)" opacity={0.55} />
              <line x1={ZE_X} x2={ZE_X} y1={Z.y} y2={Z.y + Z.h} stroke="#475569" strokeWidth={2} />
              {Array.from({ length: 15 }, (_, k) => {
                const j = Math.floor(c) - 7 + k;
                const y = ZY + (c - j) * ZC;
                const hl = showHelp && j === Math.round(c) && (ratchetOk);
                const lbl = mod(j, DIVS);
                return (
                  <g key={j}>
                    <line x1={ZE_X} x2={ZE_X + (lbl % 5 === 0 ? 30 : 18)} y1={y} y2={y} stroke={hl ? LAB_COLORS.emerald : '#102A43'} strokeWidth={hl ? 2.6 : 1.4} />
                    {lbl % 5 === 0 && <text x={ZE_X + 36} y={y + 4} fontSize={12} fontWeight={700} fill={LAB_COLORS.navy}>{lbl}</text>}
                  </g>
                );
              })}
              <line x1={ZE_X} x2={ZE_X + 70} y1={ZY} y2={ZY} stroke={LAB_COLORS.red} strokeOpacity={0.35} strokeDasharray="2 3" />
            </g>
            <text x={Z.x + 12} y={Z.y + 16} fontSize={10} fontWeight={700} fill={LAB_COLORS.teal}>MAGNIFIER · sleeve: mm above, ½ mm below datum</text>
          </g>}

          {/* Wire tray */}
          {kit.placed.wire && <>
          <rect x={TRAY.x} y={TRAY.y} width={TRAY.w} height={TRAY.h} rx={14} fill="#FFFFFF" stroke={LAB_COLORS.line} />
          <text x={TRAY.x + 12} y={TRAY.y + 18} fontSize={10} fontWeight={600} fill={LAB_COLORS.muted}>Wire sample</text>
          {!placed ? (
            <Draggable svgRef={svgRef} x={TRAY_PT.x} y={TRAY_PT.y} label="Wire: drag into the gap between anvil and spindle" disabled={!zeOk || !ready} onDrop={placeWire}>
              <path d="M-70 30 C-30 -40 30 40 70 -30" fill="none" stroke="#EA580C" strokeWidth={5} strokeLinecap="round" />
              <text y={52} textAnchor="middle" fontSize={10} fill={LAB_COLORS.muted}>copper wire</text>
            </Draggable>
          ) : <text x={TRAY_PT.x} y={TRAY_PT.y} textAnchor="middle" fontSize={11} fill={LAB_COLORS.faint}>(wire in the gauge)</text>}
          </>}
          <AssemblyLayer svgRef={svgRef} items={ITEMS} placed={kit.placed} onPlace={kit.place} onMessage={setMsg} shelf={SHELF} />
        </svg>
      }
      side={
        <>
          {!ready && <SetupChecklist items={ITEMS} placed={kit.placed} />}
          <Panel title="Instrument checks" icon={<Ruler size={14} />}>
            {!lcOk ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <NumField label="Pitch (mm)" value={pitchText} onChange={setPitchText} disabled={turned < 1} />
                  <NumField label="Least count (mm)" value={lcText} onChange={setLcText} disabled={turned < 1} />
                </div>
                <LabButton variant="primary" className="w-full mt-2" onClick={checkLc} disabled={turned < 1}>Check</LabButton>
              </>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 mb-2">
                  {(['none', 'positive', 'negative'] as ZeroMode[]).map(m => (
                    <LabButton key={m} active={zeroMode === m} onClick={() => changeZero(m)}>{m === 'none' ? 'No ZE' : m === 'positive' ? '+ZE' : '−ZE'}</LabButton>
                  ))}
                </div>
                {!zeOk && (
                  <div className="flex gap-2 items-end">
                    <NumField label="Zero error (mm, signed)" value={zeText} onChange={setZeText} placeholder="e.g. −0.03" disabled={!ratchetOk || placed} />
                    <LabButton variant="primary" onClick={checkZe} disabled={!ratchetOk || placed}>Check</LabButton>
                  </div>
                )}
              </>
            )}
            <div className="mt-3"><ReadoutGrid>
              <Readout label="Rotations turned" value={Math.min(99, turned).toFixed(1)} />
              <Readout label="Zero error" value={zeOk ? `${ze > 0 ? '+' : ''}${ze.toFixed(2)}` : '?'} unit="mm" tone={zeOk ? 'good' : 'default'} />
            </ReadoutGrid></div>
          </Panel>

          {zeOk && (
            <Panel title="Read the wire" icon={<Search size={14} />}>
              <div className="grid grid-cols-2 gap-2">
                <NumField label="PSR (mm)" value={psrText} onChange={setPsrText} placeholder="e.g. 0.5" disabled={!ratchetOk || !placed || done} />
                <NumField label="CSR (division)" value={csrText} onChange={setCsrText} placeholder="0–49" disabled={!ratchetOk || !placed || done} />
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <LabButton onClick={ratchet}>Ratchet click</LabButton>
                <LabButton variant="primary" disabled={!ratchetOk || !placed || done} onClick={checkReading}>Record</LabButton>
              </div>
              <div className="mt-3"><ReadoutGrid>
                <Readout label="Contact" value={ratchetOk ? 'Ratchet ✓' : atStop ? 'Forced' : 'Open'} tone={ratchetOk ? 'good' : atStop ? 'bad' : 'warn'} />
                <Readout label="Readings" value={`${readings.length}/${TARGET_READINGS}`} />
              </ReadoutGrid></div>
              <LabButton variant="ghost" className="w-full mt-2" onClick={newWire}><Cable size={14} /> New wire sample</LabButton>
            </Panel>
          )}
          {msg && <p className="text-sm px-1" style={{ color: LAB_COLORS.muted }}>{msg}</p>}
        </>
      }
      bottom={
        <>
          {readings.length >= MIN_READINGS && (
            <ResultBanner title={`Mean diameter d = ${meanD.toFixed(3)} mm`}>
              <p>Mean of your {readings.length} corrected readings (corrected = total − ZE = total − ({ze > 0 ? '+' : ''}{ze.toFixed(2)}) mm).</p>
              <p>Cross-sectional area A = πd²/4 = <b>{area.toFixed(4)} mm²</b> = {(area * 1e-6).toExponential(3)} m².</p>
              <p>True diameter {trueD.toFixed(2)} mm → error {errPct.toFixed(2)} %.{readings.length < TARGET_READINGS && ` Take ${TARGET_READINGS - readings.length} more reading(s) along the wire.`}</p>
            </ResultBanner>
          )}
          <ObservationTable
            columns={['S.No.', 'PSR (mm)', 'CSR', 'Total Reading (mm)', 'Corrected (mm)']}
            rows={readings.map((r, i) => [i + 1, r.psr.toFixed(1), r.csr, r.total.toFixed(2), r.corrected.toFixed(2)])}
            onClear={() => setReadings([])}
            emptyText="Grip the wire with the ratchet, read PSR and CSR, then press “Record”."
          />
        </>
      }
    />
  );
};

export default ScrewGaugeLab;
