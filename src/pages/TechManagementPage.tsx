import { useEffect, useState } from 'react';
import { Wrench } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import type { support_tickets } from '../types/database';

export function TechManagementPage() {
  const { profile } = useAuthAndProfile();
  const [tickets, setTickets] = useState<support_tickets[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!['technician', 'admin'].includes(profile?.role ?? '')) return;
    void supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).then(({ data, error }) => {
      if (error) setMessage(error.message);
      else setTickets((data ?? []) as unknown as support_tickets[]);
    });
  }, [profile?.role]);

  async function updateStatus(id: string, status: support_tickets['status']) {
    const { error } = await supabase.from('support_tickets').update({ status }).eq('id', id);
    if (error) setMessage(error.message);
    else setTickets((items) => items.map((item) => item.id === id ? { ...item, status } : item));
  }

  if (!['technician', 'admin'].includes(profile?.role ?? '')) return <div className="adsc-card rounded-2xl p-8 text-center text-sm">Brak dostępu.</div>;
  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Wrench className="h-6 w-6 text-cyan-400" /> Narzędzia techniczne</h1>
      <section className="adsc-card rounded-2xl p-5">
        <h2 className="font-bold text-white">Zgłoszenia techniczne</h2>
        <div className="mt-3 space-y-2">
          {tickets.map((ticket) => (
            <div key={ticket.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
              <div><div className="text-xs text-slate-400">{ticket.kind}</div><div className="text-sm font-semibold text-white">{ticket.title}</div></div>
              <select value={ticket.status} onChange={(event) => void updateStatus(ticket.id, event.target.value as support_tickets['status'])}
                className="rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-xs">
                <option value="open">open</option><option value="in_progress">in_progress</option><option value="resolved">resolved</option><option value="closed">closed</option>
              </select>
            </div>
          ))}
          {!tickets.length && <p className="text-sm text-slate-400">Brak zgłoszeń.</p>}
        </div>
      </section>
      {message && <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs text-cyan-100">{message}</div>}
    </div>
  );
}
