import { useAuthAndProfile } from '../hooks/useAuthAndProfile';

export function DeputyManagementPage() {
  const { profile } = useAuthAndProfile();
  if (!['deputy_admin', 'admin'].includes(profile?.role ?? '')) return <div className="adsc-card rounded-2xl p-8 text-center text-sm">Brak dostępu.</div>;
  return (
    <div className="adsc-card rounded-2xl p-5">
      <h1 className="text-2xl font-extrabold text-white">Zgłoszenia i edycje</h1>
      <p className="mt-3 text-sm text-slate-400">Akceptacja zgłoszeń i preselekcji, losowanie heatów, punktacja, awanse i DSQ. Podgląd nieopublikowanych głosów pozostaje zastrzeżony dla administratora.</p>
    </div>
  );
}
