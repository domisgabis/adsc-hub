import { useId, useState, type ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';

/**
 * Pytajnik z dymkiem: najechanie, fokus z klawiatury albo dotknięcie.
 * Dymek rozciąga się na szerokość najbliższego przodka z `relative`.
 */
export function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  const tipId = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={label} aria-describedby={open ? tipId : undefined}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        // Safari nie daje przyciskom fokusu po dotknięciu, a bez niego dymek by się nie zamknął.
        onClick={(event) => { event.currentTarget.focus(); setOpen(true); }}
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
        className="rounded-full p-1 text-cyan-300 transition hover:text-white">
        <CircleHelp className="h-4 w-4" />
      </button>
      {open && (
        <span id={tipId} role="tooltip" className="absolute inset-x-0 bottom-full z-30 pb-1">
          <span className="block rounded-xl border border-cyan-400/30 bg-[#0d1328] p-4 text-left text-xs leading-relaxed text-slate-200 shadow-2xl">
            {children}
          </span>
        </span>
      )}
    </span>
  );
}
