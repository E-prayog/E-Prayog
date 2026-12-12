/**
 * E-Prayog LabKit — shared building blocks for hands-on 2D simulations.
 *
 * Every lab composes the same pieces so students meet one consistent workbench:
 *   <LabShell>      page frame: title, step tracker, bench, side panel, table
 *   <StepTracker>   procedure checklist that ticks off as the student works
 *   <Panel>         titled card for controls / readouts
 *   <Readout>       digital instrument display
 *   <SliderControl> labelled range input with live value
 *   <LabButton>     primary / secondary / ghost / danger buttons
 *   <Hint>          coaching line telling the student what to do next
 *   <ObservationTable> recorded readings with clear + CSV export
 */
import React from 'react';
import { CheckCircle2, Circle, Download, Lightbulb, RotateCcw, Trash2 } from 'lucide-react';

export const LAB_COLORS = {
  emerald: '#087F5B',
  emeraldDeep: '#066649',
  teal: '#14B8A6',
  lime: '#A3E635',
  navy: '#102A43',
  muted: '#486581',
  faint: '#829AB1',
  bench: '#F1F5F9',
  line: 'rgba(16,42,67,0.12)',
  white: '#FFFFFF',
  amber: '#F59E0B',
  red: '#DC2626',
  blue: '#2563EB',
} as const;

/* ───────────────────────── Layout ───────────────────────── */

interface LabShellProps {
  title: string;
  subtitle?: string;
  accent?: string;
  steps?: string[];
  currentStep?: number;
  bench: React.ReactNode;
  side?: React.ReactNode;
  bottom?: React.ReactNode;
  hint?: React.ReactNode;
  onReset?: () => void;
}

export const LabShell: React.FC<LabShellProps> = ({
  title, subtitle, accent = LAB_COLORS.emerald, steps, currentStep = 0,
  bench, side, bottom, hint, onReset,
}) => (
  <div className="lab-kit w-full flex flex-col gap-4 p-3 sm:p-4" style={{ color: LAB_COLORS.navy }}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="inline-block size-2.5 rounded-full" style={{ background: accent }} />
          <h3 className="text-lg sm:text-xl font-semibold tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>{title}</h3>
        </div>
        {subtitle && <p className="text-sm mt-1" style={{ color: LAB_COLORS.muted }}>{subtitle}</p>}
      </div>
      {onReset && (
        <LabButton variant="ghost" onClick={onReset} aria-label="Reset experiment">
          <RotateCcw size={15} /> Reset
        </LabButton>
      )}
    </header>

    {steps && steps.length > 0 && <StepTracker steps={steps} current={currentStep} accent={accent} />}
    {hint && <Hint accent={accent}>{hint}</Hint>}

    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <section
        aria-label="Virtual lab bench"
        className={`${side ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-2xl overflow-hidden relative self-start`}
        style={{
          background: 'linear-gradient(180deg,#FFFFFF 0%,#F4F8FB 100%)',
          border: `1px solid ${LAB_COLORS.line}`,
          boxShadow: '0 1px 2px rgba(16,42,67,0.04), 0 8px 24px -12px rgba(16,42,67,0.12)',
        }}
      >
        {bench}
      </section>
      {side && <aside className="lg:col-span-4 flex flex-col gap-3">{side}</aside>}
    </div>

    {bottom}
  </div>
);

/* ───────────────────────── Steps ───────────────────────── */

export const StepTracker: React.FC<{ steps: string[]; current: number; accent?: string }> = ({
  steps, current, accent = LAB_COLORS.emerald,
}) => (
  <ol className="flex gap-2 overflow-x-auto pb-1" aria-label="Experiment steps">
    {steps.map((s, i) => {
      const done = i < current;
      const active = i === current;
      return (
        <li
          key={s}
          aria-current={active ? 'step' : undefined}
          className="flex items-center gap-1.5 shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors"
          style={{
            background: active ? accent : done ? `${accent}14` : '#FFFFFF',
            color: active ? '#FFFFFF' : done ? accent : LAB_COLORS.muted,
            border: `1px solid ${active ? accent : LAB_COLORS.line}`,
          }}
        >
          {done ? <CheckCircle2 size={13} /> : <Circle size={13} />}
          <span>{i + 1}. {s}</span>
        </li>
      );
    })}
  </ol>
);

export const Hint: React.FC<{ children: React.ReactNode; accent?: string }> = ({ children, accent = LAB_COLORS.emerald }) => (
  <div
    role="status"
    aria-live="polite"
    className="flex items-start gap-2 rounded-xl px-3 py-2 text-sm min-h-[3.25rem]"
    style={{ background: `${accent}10`, border: `1px solid ${accent}33`, color: LAB_COLORS.navy }}
  >
    <Lightbulb size={16} className="mt-0.5 shrink-0" style={{ color: accent }} />
    <span>{children}</span>
  </div>
);

/* ───────────────────────── Panels & controls ───────────────────────── */

export const Panel: React.FC<{ title?: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }> = ({
  title, icon, children, className = '',
}) => (
  <div
    className={`rounded-2xl p-4 ${className}`}
    style={{ background: '#FFFFFF', border: `1px solid ${LAB_COLORS.line}`, boxShadow: '0 1px 2px rgba(16,42,67,0.04)' }}
  >
    {title && (
      <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: LAB_COLORS.muted }}>
        {icon}{title}
      </h4>
    )}
    {children}
  </div>
);

export const Readout: React.FC<{ label: string; value: string | number; unit?: string; tone?: 'default' | 'good' | 'warn' | 'bad' }> = ({
  label, value, unit, tone = 'default',
}) => {
  const toneColor = { default: LAB_COLORS.navy, good: LAB_COLORS.emerald, warn: '#B45309', bad: LAB_COLORS.red }[tone];
  return (
    <div className="rounded-xl px-3 py-2" style={{ background: LAB_COLORS.bench, border: `1px solid ${LAB_COLORS.line}` }}>
      <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: LAB_COLORS.muted }}>{label}</div>
      <div className="text-lg font-semibold tabular-nums" style={{ fontFamily: 'var(--font-mono)', color: toneColor }}>
        {value}{unit && <span className="text-xs font-normal ml-1" style={{ color: LAB_COLORS.muted }}>{unit}</span>}
      </div>
    </div>
  );
};

export const ReadoutGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="grid grid-cols-2 gap-2">{children}</div>
);

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  disabled?: boolean;
  format?: (v: number) => string;
}

export const SliderControl: React.FC<SliderProps> = ({ label, value, min, max, step = 1, unit, onChange, disabled, format }) => {
  const id = React.useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-sm">
        <label htmlFor={id} className="font-medium">{label}</label>
        <span className="tabular-nums text-sm" style={{ fontFamily: 'var(--font-mono)', color: LAB_COLORS.emerald }}>
          {format ? format(value) : value}{unit ? ` ${unit}` : ''}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={e => onChange(Number(e.target.value))}
        className="lab-range w-full"
      />
    </div>
  );
};

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export const LabButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; active?: boolean }> = ({
  variant = 'secondary', active, className = '', children, ...rest
}) => {
  const styles: Record<ButtonVariant, React.CSSProperties> = {
    primary: { background: LAB_COLORS.emerald, color: '#FFFFFF', border: `1px solid ${LAB_COLORS.emerald}` },
    secondary: { background: active ? `${LAB_COLORS.emerald}14` : '#FFFFFF', color: active ? LAB_COLORS.emerald : LAB_COLORS.navy, border: `1px solid ${active ? LAB_COLORS.emerald : LAB_COLORS.line}` },
    ghost: { background: 'transparent', color: LAB_COLORS.muted, border: '1px solid transparent' },
    danger: { background: '#FFFFFF', color: LAB_COLORS.red, border: '1px solid rgba(220,38,38,0.3)' },
  };
  return (
    <button
      type="button"
      className={`lab-btn inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed ${className}`}
      style={styles[variant]}
      {...rest}
    >
      {children}
    </button>
  );
};

/* ───────────────────────── Observation table ───────────────────────── */

interface ObservationTableProps {
  columns: string[];
  rows: (string | number)[][];
  onClear?: () => void;
  title?: string;
  emptyText?: string;
}

export const ObservationTable: React.FC<ObservationTableProps> = ({
  columns, rows, onClear, title = 'Observation table', emptyText = 'No readings recorded yet. Use “Record reading” on the bench.',
}) => {
  const exportCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [columns, ...rows].map(r => r.map(esc).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'observations.csv';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Panel>
      <div className="flex items-center justify-between mb-3 gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: LAB_COLORS.muted }}>{title}</h4>
        <div className="flex gap-1">
          {rows.length > 0 && (
            <LabButton variant="ghost" onClick={exportCsv} aria-label="Download CSV"><Download size={14} /> CSV</LabButton>
          )}
          {onClear && rows.length > 0 && (
            <LabButton variant="ghost" onClick={onClear} aria-label="Clear table"><Trash2 size={14} /> Clear</LabButton>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              {columns.map(c => (
                <th key={c} className="text-left font-semibold px-3 py-2 whitespace-nowrap" style={{ background: LAB_COLORS.bench, color: LAB_COLORS.navy, borderBottom: `1px solid ${LAB_COLORS.line}` }}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={columns.length} className="px-3 py-4 text-center" style={{ color: LAB_COLORS.faint }}>{emptyText}</td></tr>
            ) : rows.map((r, i) => (
              <tr key={i} style={{ borderBottom: `1px solid ${LAB_COLORS.line}` }}>
                {r.map((cell, j) => (
                  <td key={j} className="px-3 py-2 tabular-nums whitespace-nowrap" style={{ fontFamily: typeof cell === 'number' ? 'var(--font-mono)' : undefined }}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
};

/* ───────────────────────── Result ───────────────────────── */

export const ResultBanner: React.FC<{ title: string; children: React.ReactNode; tone?: 'good' | 'info' }> = ({ title, children, tone = 'good' }) => {
  const c = tone === 'good' ? LAB_COLORS.emerald : LAB_COLORS.blue;
  return (
    <div className="rounded-2xl p-4" style={{ background: `${c}0F`, border: `1px solid ${c}40` }}>
      <div className="flex items-center gap-2 font-semibold" style={{ color: c }}><CheckCircle2 size={18} /> {title}</div>
      <div className="text-sm mt-1.5" style={{ color: LAB_COLORS.navy }}>{children}</div>
    </div>
  );
};
