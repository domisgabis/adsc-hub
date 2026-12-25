/** Wspólne klasy Tailwind dla pól formularzy i przycisków. */
export const inputClass = 'rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none disabled:opacity-50';
export const selectClass = 'rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none disabled:opacity-50';
export const buttonClass = {
  primary: 'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-fuchsia-500 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-45',
  secondary: 'inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 py-2 text-xs font-bold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-45',
  accent: 'inline-flex items-center justify-center gap-2 rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 px-3 py-2 text-xs font-bold text-fuchsia-100 hover:bg-fuchsia-500/25 disabled:opacity-45',
  danger: 'inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-45',
  ghost: 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-45',
};

/** Pozycje paska nawigacji wewnątrz strony (SubNav): tytuł strony i jej podstrony/sekcje. */
export const subNavTitleClass = (current: boolean) =>
  `shrink-0 rounded-lg border px-2.5 py-1 text-sm font-extrabold text-white transition ${current ? 'border-cyan-400/35 bg-cyan-500/15' : 'border-transparent hover:bg-white/5'}`;
export const subNavItemClass = (current: boolean, accent = false) => {
  const tone = accent
    ? current ? 'border-fuchsia-400/45 bg-fuchsia-500/20 text-white' : 'border-fuchsia-400/25 text-fuchsia-200 hover:bg-fuchsia-500/10'
    : current ? 'border-cyan-400/35 bg-cyan-500/15 text-white' : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white';
  return `inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${accent ? 'ml-auto' : ''} ${tone}`;
};
