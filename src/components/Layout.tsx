import type { ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { Navbar } from './Navbar';

interface LayoutProps {
  children?: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:py-8">
        {children ?? <Outlet />}
      </main>
      <footer className="border-t border-white/10 bg-[#060814]/80 py-4 text-center text-xs text-slate-500">
        ADSC Hub • React SPA (HashRouter) + Supabase
      </footer>
    </div>
  );
}
