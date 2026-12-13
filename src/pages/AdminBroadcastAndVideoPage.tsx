import { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';

export function AdminBroadcastAndVideoPage() {
  const { profile } = useAuthAndProfile();
  const [message, setMessage] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Array<{ id: string; event_type: string; status: string }>>([]);

  useEffect(() => {
    if (profile?.role !== 'admin') return;
    void supabase.from('discord_notifications').select('id,event_type,status').order('created_at', { ascending: false }).limit(30).then(({ data, error }) => {
      if (error) setMessage(error.message);
      else setNotifications((data ?? []) as Array<{ id: string; event_type: string; status: string }>);
    });
  }, [profile?.role]);

  async function publishNotification() {
    const { error } = await supabase.from('discord_notifications').insert({
      event_type: 'admin_broadcast',
      channel_key: 'contest',
      payload: { created_at: new Date().toISOString() },
      status: 'pending',
    });
    setMessage(error?.message ?? 'Powiadomienie dodane do kolejki Discord.');
  }

  if (profile?.role !== 'admin') return <div className="adsc-card rounded-2xl p-8 text-center text-sm">Brak dostępu.</div>;
  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Radio className="h-6 w-6 text-fuchsia-400" /> Wyniki, Show i wideo</h1>
      <section className="adsc-card rounded-2xl p-5">
        <button type="button" onClick={() => void publishNotification()}
          className="rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 px-4 py-2.5 text-sm font-bold text-fuchsia-100">Dodaj powiadomienie do kolejki Discord</button>
        <p className="mt-3 text-sm text-slate-400">Generator filmu MP4 można uruchomić z widoku niepublicznych wyników finału po aktywacji trybu pełnej władzy edycji.</p>
      </section>
      <section className="adsc-card rounded-2xl p-5">
        <h2 className="font-bold text-white">Kolejka Discord</h2>
        <div className="mt-3 space-y-2">
          {notifications.map((item) => (
            <div key={item.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm">
              <span className="text-slate-200">{item.event_type}</span><span className="text-xs text-cyan-300">{item.status}</span>
            </div>
          ))}
        </div>
      </section>
      {message && <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs text-cyan-100">{message}</div>}
    </div>
  );
}
