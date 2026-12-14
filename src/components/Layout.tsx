import { Outlet } from 'react-router-dom';
import { Navbar } from './Navbar';
import { Notice } from './ui';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';

export function Layout() {
  const { profile, profileError, signOut } = useAuthAndProfile();
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 px-4 py-6 sm:py-8">
        {profileError && (
          <Notice tone="danger">
            {profileError}{' '}
            <button type="button" onClick={() => void signOut()} className="font-bold underline">Wyloguj</button>
          </Notice>
        )}
        {profile && !profile.country_id && (
          <Notice tone="warning">Twój profil nie ma przypisanego stałego kraju — poproś administratora o uzupełnienie.</Notice>
        )}
        <Outlet />
      </main>
      <footer className="border-t border-white/10 bg-[#060814]/80 py-4 text-center text-xs text-slate-500">
        ADSC Hub
      </footer>
    </div>
  );
}
