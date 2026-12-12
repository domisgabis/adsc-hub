import type { ReactNode } from 'react';
import { Link, Outlet } from 'react-router-dom';

interface LayoutProps {
  children?: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#060814]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 font-black text-slate-950 shadow-lg shadow-fuchsia-500/20">
              A
            </div>
            <div className="leading-tight">
              <div className="text-base font-extrabold tracking-tight text-white">
                ADSC <span className="text-cyan-400">Hub</span>
              </div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400">
                Etap 0 • Fundament SPA
              </div>
            </div>
          </Link>

          <nav className="flex items-center gap-2">
            <Link
              to="/"
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm font-medium text-slate-200 hover:bg-white/10 hover:text-white transition"
            >
              Home
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        {children ?? <Outlet />}
      </main>

      <footer className="border-t border-white/10 bg-[#060814]/80 py-4 text-center text-xs text-slate-500">
        ADSC Hub • React SPA (HashRouter) + Supabase
      </footer>
    </div>
  );
}
