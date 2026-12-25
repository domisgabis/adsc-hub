import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Settings2, type LucideIcon } from 'lucide-react';
import type { EditionTab } from '../lib/editionStage';
import { subNavItemClass, subNavTitleClass } from '../lib/styles';
import { SubNav } from './SubNav';
import type { TabItem } from './ui';

/** Pasek nawigacji edycji: powrót do listy, nazwa edycji (prowadzi do jej strony Start) i podstrony. */
export function EditionNav({ name, tabs, active, hrefFor, onNavigate }: {
  name: string;
  tabs: TabItem<EditionTab>[];
  active: EditionTab;
  hrefFor: (tab: EditionTab) => string;
  onNavigate: () => void;
}) {
  return (
    <SubNav label="Nawigacja edycji" active={active} lead={(
      <>
        <Link to="/editions" title="Wszystkie edycje" aria-label="Wszystkie edycje"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-slate-400 transition hover:bg-white/5 hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" /> <span className="hidden md:inline">Wszystkie edycje</span>
        </Link>
        <span aria-hidden className="h-5 w-px shrink-0 bg-white/15" />
        <Link to={hrefFor('start')} onClick={onNavigate} title={`${name} — strona główna edycji`}
          aria-current={active === 'start' ? 'page' : undefined} className={subNavTitleClass(active === 'start')}>
          {name}
        </Link>
      </>
    )}>
      {tabs.filter((tab) => tab.id !== 'start').map((tab) => (
        <Link key={tab.id} to={hrefFor(tab.id)} onClick={onNavigate} aria-current={tab.id === active ? 'page' : undefined}
          className={subNavItemClass(tab.id === active, tab.accent)}>
          {tab.id === 'manage' && <Settings2 className="h-3.5 w-3.5" />}
          {tab.label}
          {tab.live && <span className="h-2 w-2 rounded-full bg-emerald-400" role="img" aria-label="bieżący etap" title="Bieżący etap" />}
        </Link>
      ))}
    </SubNav>
  );
}

/** Nagłówek podstrony edycji; `children` — elementy pod tytułem (np. wybór heatu). */
export function EditionPageHeader({ icon: Icon, title, subtitle, children }: {
  icon: LucideIcon;
  title: string;
  subtitle: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="adsc-card space-y-4 rounded-2xl p-5 sm:p-6">
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-gradient-to-br from-fuchsia-500/20 to-cyan-500/20">
          <Icon className="h-6 w-6 text-cyan-200" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold leading-tight text-white">{title}</h1>
          <p className="mt-0.5 text-sm text-slate-400">{subtitle}</p>
        </div>
      </div>
      {children}
    </header>
  );
}
