import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './components/AuthProvider';
import { useAuthAndProfile } from './hooks/useAuthAndProfile';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { EditionDetailPage, EditionsPage } from './pages/EditionsPage';
import { DatabasePage } from './pages/DatabasePage';
import { StatsPage } from './pages/StatsPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';
import { UsersManagementPage, UserDetailPage } from './pages/UsersManagementPage';
import { ModerationPage } from './pages/ModerationPage';
import { TechManagementPage } from './pages/TechManagementPage';
import { AdminBroadcastAndVideoPage } from './pages/AdminBroadcastAndVideoPage';
import { DeputyManagementPage } from './pages/DeputyManagementPage';

function AppGate() {
  const { session, loading } = useAuthAndProfile();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#060814] text-slate-300 text-sm">
        Ładowanie sesji ADSC Hub...
      </div>
    );
  }

  if (!session) {
    if (location.pathname === '/register') {
      return <RegisterPage />;
    }
    return <LoginPage />;
  }
  if (location.pathname === '/register') return <Navigate to="/" replace />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/editions" element={<EditionsPage />} />
        <Route path="/editions/:id" element={<EditionDetailPage />} />
        <Route path="/database" element={<DatabasePage />} />
        <Route path="/stats" element={<StatsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/management/users" element={<UsersManagementPage />} />
        <Route path="/management/users/:userId" element={<UserDetailPage />} />
        <Route path="/management/moderation" element={<ModerationPage />} />
        <Route path="/management/technical" element={<TechManagementPage />} />
        <Route path="/management/show" element={<AdminBroadcastAndVideoPage />} />
        <Route path="/management/deputy" element={<DeputyManagementPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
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
