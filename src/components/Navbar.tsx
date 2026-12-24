import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, ChevronDown, Info, Library, ListMusic, Menu, Settings, X } from 'lucide-react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { managementMenu } from '../lib/permissions';
import { ReportButton } from './ReportButton';
import { Flag } from './ui';

export function Navbar() {
  const { profile, country } = useAuthAndProfile();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);
  const managementRef = useRef<HTMLDivElement>(null);
  const managementItems = managementMenu(profile?.role);
  const managementActive = location.pathname.startsWith('/management');

  useEffect(() => {
    function closeOutside(event: MouseEvent) {
      if (managementRef.current && !managementRef.current.contains(event.target as Node)) {
        setManagementOpen(false);
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setManagementOpen(false);
        setMobileOpen(false);
      }
    }
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  const closeAll = () => {
    setMobileOpen(false);
    setManagementOpen(false);
  };

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-xl px-3 py-2 text-sm font-semibold transition ${isActive
      ? 'border border-cyan-400/35 bg-cyan-500/15 text-white'
      : 'border border-transparent text-slate-300 hover:bg-white/8 hover:text-white'}`;

  const links = (
    <>
      <NavLink to="/editions" className={navClass} onClick={closeAll}>
        <span className="inline-flex items-center gap-2"><ListMusic className="h-4 w-4 text-cyan-400" />Edycje</span>
      </NavLink>
      <NavLink to="/database" className={navClass} onClick={closeAll}>
        <span className="inline-flex items-center gap-2"><Library className="h-4 w-4 text-violet-400" />Archiwum</span>
      </NavLink>
      <NavLink to="/stats" className={navClass} onClick={closeAll}>
        <span className="inline-flex items-center gap-2"><BarChart3 className="h-4 w-4 text-amber-400" />Statystyki</span>
      </NavLink>
      <NavLink to="/about" className={navClass} onClick={closeAll}>
        <span className="inline-flex items-center gap-2 whitespace-nowrap"><Info className="h-4 w-4 text-emerald-400" />O konkursie</span>
      </NavLink>
    </>
  );

  const profileLink = (extra: string) => (
    <NavLink to="/profile" onClick={closeAll}
      className={({ isActive }) => `items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${isActive ? 'border-cyan-400/35 bg-cyan-500/15' : 'border-white/10 bg-white/5 hover:bg-white/10'} ${extra}`}
      aria-label="Mój profil">
      <Flag country={country} className="h-5 w-7" />
      <span className="max-w-36 truncate font-bold lg:max-w-20 xl:max-w-36 text-white">{profile?.display_name || 'Mój profil'}</span>
    </NavLink>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#060814]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
        <NavLink to="/" end onClick={closeAll} aria-label="ADSC Hub — strona główna"
          className={({ isActive }) => `-ml-2 flex shrink-0 items-center gap-2.5 rounded-xl border py-1 pl-1.5 pr-3 transition ${isActive
            ? 'border-cyan-400/35 bg-cyan-500/15'
            : 'border-transparent hover:bg-white/8'}`}>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 font-black text-slate-950">A</span>
          <span className="font-extrabold text-white">ADSC <span className="text-cyan-400">Hub</span></span>
        </NavLink>

        <nav className="hidden flex-1 items-center gap-1 lg:flex" aria-label="Główna nawigacja">
          {links}
          {managementItems.length > 0 && (
            <div ref={managementRef} className="relative">
              <button type="button" onClick={() => setManagementOpen((open) => !open)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${managementActive ? 'border-fuchsia-400/45 bg-fuchsia-500/15 text-white' : 'border-fuchsia-400/20 text-slate-200 hover:bg-white/8'}`}
                aria-expanded={managementOpen} aria-haspopup="menu">
                <Settings className="h-4 w-4 text-fuchsia-400" />Zarządzanie
                <ChevronDown className={`h-4 w-4 transition ${managementOpen ? 'rotate-180' : ''}`} />
              </button>
              {managementOpen && (
                <div className="absolute left-0 mt-2 w-72 rounded-2xl border border-white/10 bg-[#0d1328] p-2 shadow-2xl" role="menu">
                  {managementItems.map((item) => (
                    <NavLink key={item.to} to={item.to} onClick={closeAll} role="menuitem"
                      className={({ isActive }) => `block rounded-xl px-3 py-2.5 text-sm hover:bg-white/8 hover:text-white ${isActive ? 'bg-white/8 text-white' : 'text-slate-200'}`}>
                      {item.label}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          )}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {/* <span className="hidden h-8 w-px bg-white/10 lg:block" aria-hidden="true" /> */}
          <ReportButton className="flex" onOpen={closeAll} />
          {profileLink('hidden sm:flex')}
          <button type="button" onClick={() => setMobileOpen((value) => !value)}
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-200 lg:hidden"
            aria-label={mobileOpen ? 'Zamknij menu' : 'Otwórz menu'} aria-expanded={mobileOpen}>
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {mobileOpen && (
        <div className="grid gap-1 border-t border-white/10 bg-[#080c1d] px-4 py-3 lg:hidden">
          {links}
          {managementItems.length > 0 && (
            <div className="mt-1 rounded-xl border border-fuchsia-400/20 p-2">
              <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-bold uppercase tracking-wider text-fuchsia-300">
                <Settings className="h-4 w-4" />Zarządzanie
              </div>
              <div className="grid gap-1">
                {managementItems.map((item) => (
                  <NavLink key={item.to} to={item.to} onClick={closeAll}
                    className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/8">
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          )}
          {profileLink('mt-1 flex sm:hidden')}
        </div>
      )}
    </header>
  );
}
