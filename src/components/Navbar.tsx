import { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { BarChart3, Database, ListMusic, Menu, Settings, User as UserIcon, X } from 'lucide-react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';

export function Navbar() {
  const { profile, country, hasPanelAccess } = useAuthAndProfile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);
  const managementRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function closeOutside(event: MouseEvent) {
      if (managementRef.current && !managementRef.current.contains(event.target as Node)) {
        setManagementOpen(false);
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setManagementOpen(false);
    }
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  const managementItems = (() => {
    const role = profile?.role;
    if (role === 'admin') {
      return [
        ['/management/users', 'Użytkownicy'],
        ['/management/show', 'Podgląd głosów i wyniki / Show'],
        ['/management/moderation', 'Moderacja bazy'],
        ['/management/technical', 'Narzędzia techniczne'],
      ];
    }
    if (role === 'deputy_admin') return [['/management/deputy', 'Zgłoszenia i edycje']];
    if (role === 'technician') return [['/management/technical', 'Narzędzia techniczne']];
    if (role === 'moderator') return [['/management/moderation', 'Moderacja bazy']];
    return [];
  })();

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-xl px-3 py-2 text-sm font-semibold transition ${isActive
      ? 'border border-cyan-400/35 bg-cyan-500/15 text-white'
      : 'text-slate-300 hover:bg-white/8 hover:text-white'}`;

  const links = (
    <>
      <NavLink to="/editions" className={navClass} onClick={() => setMobileOpen(false)}>
        <span className="inline-flex items-center gap-2"><ListMusic className="h-4 w-4 text-cyan-400" />Edycje</span>
      </NavLink>
      <NavLink to="/database" className={navClass} onClick={() => setMobileOpen(false)}>
        <span className="inline-flex items-center gap-2"><Database className="h-4 w-4 text-violet-400" />Piosenki i artyści</span>
      </NavLink>
      <NavLink to="/stats" className={navClass} onClick={() => setMobileOpen(false)}>
        <span className="inline-flex items-center gap-2"><BarChart3 className="h-4 w-4 text-amber-400" />Statystyki</span>
      </NavLink>
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#060814]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="ADSC Hub - Home">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 font-black text-slate-950">A</span>
          <span className="font-extrabold text-white">ADSC <span className="text-cyan-400">Hub</span></span>
        </Link>

        <nav className="hidden items-center gap-1 lg:flex">
          {links}
          {hasPanelAccess && (
            <div ref={managementRef} className="relative">
              <button type="button" onClick={() => setManagementOpen((open) => !open)}
                className="inline-flex items-center gap-2 rounded-xl border border-fuchsia-400/20 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-white/8"
                aria-expanded={managementOpen}>
                <Settings className="h-4 w-4 text-fuchsia-400" />Zarządzanie
              </button>
              {managementOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-white/10 bg-[#0d1328] p-2 shadow-2xl">
                  {managementItems.map(([path, label]) => (
                    <Link key={path} to={path} onClick={() => setManagementOpen(false)}
                      className="block rounded-xl px-3 py-2.5 text-sm text-slate-200 hover:bg-white/8 hover:text-white">
                      {label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </nav>

        <Link to="/profile" className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm hover:bg-white/10 md:flex">
          {country?.flag_url
            ? <img src={country.flag_url} alt="" className="h-5 w-7 rounded object-cover" />
            : <UserIcon className="h-4 w-4 text-cyan-400" />}
          <span className="max-w-32 truncate font-bold text-white">{profile?.display_name || 'Mój profil'}</span>
        </Link>

        <button type="button" onClick={() => setMobileOpen((value) => !value)}
          className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-200 lg:hidden" aria-label="Otwórz menu">
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {mobileOpen && (
        <div className="grid gap-1 border-t border-white/10 bg-[#080c1d] px-4 py-3 lg:hidden">
          {links}
          {hasPanelAccess && (
            <div className="mt-1 rounded-xl border border-fuchsia-400/20 p-2">
              <button type="button" onClick={() => setManagementOpen((open) => !open)}
                className="flex w-full items-center gap-2 px-2 py-2 text-sm font-semibold text-slate-200">
                <Settings className="h-4 w-4 text-fuchsia-400" />Zarządzanie
              </button>
              {managementOpen && (
                <div className="mt-1 grid gap-1">
                  {managementItems.map(([path, label]) => (
                    <Link key={path} to={path}
                      onClick={() => { setManagementOpen(false); setMobileOpen(false); }}
                      className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/8">
                      {label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
          <Link to="/profile" onClick={() => setMobileOpen(false)} className="mt-1 flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-sm text-white">
            {country?.flag_url
              ? <img src={country.flag_url} alt="" className="h-5 w-7 rounded object-cover" />
              : <UserIcon className="h-4 w-4 text-cyan-400" />}
            Mój profil
          </Link>
        </div>
      )}
    </header>
  );
}
