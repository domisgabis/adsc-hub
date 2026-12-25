import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './components/AuthProvider';
import { useAuthAndProfile } from './hooks/useAuthAndProfile';
import { Layout } from './components/Layout';
import { RequireRole } from './components/RequireRole';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { can } from './lib/permissions';

const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const EditionsPage = lazy(() => import('./pages/EditionsPage').then((m) => ({ default: m.EditionsPage })));
const EditionDetailPage = lazy(() => import('./pages/EditionDetailPage').then((m) => ({ default: m.EditionDetailPage })));
const DatabasePage = lazy(() => import('./pages/DatabasePage').then((m) => ({ default: m.DatabasePage })));
const StatsPage = lazy(() => import('./pages/StatsPage').then((m) => ({ default: m.StatsPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const SongPage = lazy(() => import('./pages/SongPage').then((m) => ({ default: m.SongPage })));
const ArtistPage = lazy(() => import('./pages/ArtistPage').then((m) => ({ default: m.ArtistPage })));
const ParticipantPage = lazy(() => import('./pages/ParticipantPage').then((m) => ({ default: m.ParticipantPage })));
const UserRedirectPage = lazy(() => import('./pages/ParticipantPage').then((m) => ({ default: m.UserRedirectPage })));
const UsersManagementPage = lazy(() => import('./pages/UsersManagementPage').then((m) => ({ default: m.UsersManagementPage })));
const UserDetailPage = lazy(() => import('./pages/UsersManagementPage').then((m) => ({ default: m.UserDetailPage })));
const EditionsManagementPage = lazy(() => import('./pages/EditionsManagementPage').then((m) => ({ default: m.EditionsManagementPage })));
const TodosManagementPage = lazy(() => import('./pages/TodosManagementPage').then((m) => ({ default: m.TodosManagementPage })));
const DatabaseEditorPage = lazy(() => import('./pages/DatabaseEditorPage').then((m) => ({ default: m.DatabaseEditorPage })));
const TechManagementPage = lazy(() => import('./pages/TechManagementPage').then((m) => ({ default: m.TechManagementPage })));

function FullScreenMessage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060814] text-sm text-slate-300">
      {children}
    </div>
  );
}

function AppGate() {
  const { session, loading, registering } = useAuthAndProfile();
  const location = useLocation();
  const onRegister = location.pathname === '/register';

  if (loading) return <FullScreenMessage>Ładowanie sesji ADSC Hub...</FullScreenMessage>;

  // Bez sesji: wyłącznie logowanie albo rejestracja z linku zaproszenia.
  if (!session || (onRegister && registering)) {
    return onRegister ? <RegisterPage /> : <LoginPage />;
  }
  if (onRegister) return <Navigate to="/" replace />;

  return (
    <Suspense fallback={<FullScreenMessage>Wczytywanie widoku...</FullScreenMessage>}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/editions" element={<EditionsPage />} />
          <Route path="/editions/:id" element={<EditionDetailPage />} />
          <Route path="/database" element={<DatabasePage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/songs/:id" element={<SongPage />} />
          <Route path="/artists/:id" element={<ArtistPage />} />
          <Route path="/users/:id" element={<UserRedirectPage />} />
          <Route path="/countries/:id" element={<ParticipantPage />} />
          <Route path="/management/users" element={<RequireRole allow={can.manageUsers}><UsersManagementPage /></RequireRole>} />
          <Route path="/management/users/:userId" element={<RequireRole allow={can.manageUsers}><UserDetailPage /></RequireRole>} />
          <Route path="/management/submissions" element={<RequireRole allow={can.manageEditions}><EditionsManagementPage /></RequireRole>} />
          <Route path="/management/todos" element={<RequireRole allow={can.manageTodos}><TodosManagementPage /></RequireRole>} />
          <Route path="/management/editions" element={<Navigate to="/management/submissions" replace />} />
          <Route path="/management/votes" element={<Navigate to="/management/submissions" replace />} />
          <Route path="/management/database" element={<RequireRole allow={can.moderateDatabase}><DatabaseEditorPage /></RequireRole>} />
          <Route path="/management/moderation" element={<Navigate to="/management/database" replace />} />
          <Route path="/management/technical" element={<RequireRole allow={can.technical}><TechManagementPage /></RequireRole>} />
          <Route path="/management/show" element={<Navigate to="/management/submissions" replace />} />
          <Route path="/management/deputy" element={<Navigate to="/management/submissions" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <AppGate />
      </AuthProvider>
    </HashRouter>
  );
}

export default App;
