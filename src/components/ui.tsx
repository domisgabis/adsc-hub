import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import type { countries } from '../types/database';

type Tone = 'info' | 'success' | 'warning' | 'danger';

const TONE_CLASSES: Record<Tone, string> = {
  info: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100',
  success: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100',
  warning: 'border-amber-400/35 bg-amber-500/10 text-amber-100',
  danger: 'border-rose-500/40 bg-rose-500/10 text-rose-100',
};

const TONE_ICONS: Record<Tone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: ShieldAlert,
};

export function Notice({ tone = 'info', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  const Icon = TONE_ICONS[tone];
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs sm:text-sm ${TONE_CLASSES[tone]} ${className}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Komunikat zwrotny: { tone, text } albo null. */
export type Feedback = { tone: Tone; text: string } | null;

export function FeedbackNotice({ feedback, className }: { feedback: Feedback; className?: string }) {
  if (!feedback) return null;
  return <Notice tone={feedback.tone} className={className}>{feedback.text}</Notice>;
}

export function Flag({ country, className = 'h-5 w-7' }: {
  country?: Pick<countries, 'flag_url' | 'code' | 'name'> | null;
  className?: string;
}) {
  if (country?.flag_url) {
    return <img src={country.flag_url} alt={country.name} title={country.name} className={`${className} shrink-0 rounded object-cover`} />;
  }
  return (
    <span className={`${className} inline-flex shrink-0 items-center justify-center rounded bg-white/10 text-[9px] font-bold text-slate-300`} title={country?.name}>
      {country?.code ?? '—'}
    </span>
  );
}

export interface TabItem<T extends string | number> {
  id: T;
  label: string;
  accent?: boolean;
}

export function Tabs<T extends string | number>({ tabs, active, onChange }: { tabs: TabItem<T>[]; active: T; onChange: (id: T) => void }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold transition sm:text-sm ${active === tab.id
            ? tab.accent ? 'border-fuchsia-400/45 bg-fuchsia-500/20 text-white' : 'border-cyan-400/40 bg-cyan-500/15 text-white'
            : tab.accent ? 'border-fuchsia-400/25 text-fuchsia-200 hover:bg-fuchsia-500/10' : 'border-white/10 text-slate-300 hover:bg-white/5'}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`adsc-card rounded-2xl p-5 ${className}`}>{children}</section>;
}

export function Loading({ label = 'Wczytywanie...' }: { label?: string }) {
  return <div className="adsc-card rounded-2xl p-6 text-sm text-slate-400">{label}</div>;
}

export function AccessDenied() {
  return <div className="adsc-card rounded-2xl p-8 text-center text-sm text-slate-300">Brak dostępu do tej sekcji.</div>;
}

/** Okno modalne zamykane przyciskiem, kliknięciem w tło albo klawiszem Esc. */
export function Modal({ title, onClose, children, className = 'max-w-lg' }: { title: ReactNode; onClose: () => void; children: ReactNode; className?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <div className={`adsc-card w-full space-y-4 rounded-2xl p-5 ${className}`}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-extrabold text-white">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Zamknij">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
