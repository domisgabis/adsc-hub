import { useEffect, useState } from 'react';
import { ArrowRight, Check, Circle, Clock3, ExternalLink, Music2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import type { editions } from '../types/database';

type Todo = { label: string; done: boolean };

export function HomePage() {
  const { user } = useAuthAndProfile();
  const [edition, setEdition] = useState<editions | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [song, setSong] = useState<{ title: string; youtube_url: string; entry_id: string } | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      const { data } = await supabase
        .from('editions')
        .select('*')
        .order('edition_number', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!active || !data) return;
      const current = data as unknown as editions;
      setEdition(current);

      const [{ data: entries }, { data: ranking }, { data: odds }, { data: songs }] = await Promise.all([
        supabase.from('entries').select('id,status').eq('edition_id', current.id).eq('user_id', user.id),
        supabase.from('user_rankings').select('id').eq('edition_id', current.id).eq('user_id', user.id).limit(1),
        supabase.from('bookmaker_odds').select('id').eq('edition_id', current.id).eq('voter_user_id', user.id).limit(1),
        supabase.from('entry_songs').select('id,entry_id,title,youtube_url').limit(1),
      ]);
      if (!active) return;

      setTodos([
        { label: 'Wyślij zgłoszenie do edycji', done: (entries?.length ?? 0) > 0 },
        { label: 'Ułóż ranking', done: (ranking?.length ?? 0) > 0 },
        { label: 'Oddaj głos w trwającym głosowaniu', done: false },
        { label: 'Obstaw bukmacherkę', done: (odds?.length ?? 0) > 0 },
      ]);
      setSong((songs?.[0] as typeof song) ?? null);
    })();
    return () => { active = false; };
  }, [user]);

  const deadlines = edition ? [
    edition.submissions_closes_at,
    edition.heats_voting_closes_at,
    edition.final_voting_closes_at,
    edition.results_published_at,
  ].filter(Boolean).map((value) => new Date(value as string).getTime()).filter((value) => value > now) : [];
  const nextDeadline = deadlines.length ? new Date(Math.min(...deadlines)) : null;
  const remaining = nextDeadline ? Math.max(0, nextDeadline.getTime() - now) : 0;
  const days = Math.floor(remaining / 86400000);
  const hours = Math.floor((remaining / 3600000) % 24);
  const minutes = Math.floor((remaining / 60000) % 60);
  const seconds = Math.floor((remaining / 1000) % 60);

  return (
    <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
      <section className="adsc-card rounded-2xl p-5 sm:p-6">
        <h1 className="text-lg font-extrabold text-white">To-do</h1>
        <div className="mt-4 space-y-2">
          {todos.map((todo) => (
            <div key={todo.label} className={`flex items-center gap-3 rounded-xl border px-3 py-3 ${todo.done ? 'border-emerald-500/25 bg-emerald-500/10' : 'border-white/10 bg-white/[0.03]'}`}>
              {todo.done ? <Check className="h-5 w-5 text-emerald-400" /> : <Circle className="h-5 w-5 text-slate-600" />}
              <span className={`text-sm ${todo.done ? 'text-slate-400 line-through' : 'text-slate-100'}`}>{todo.label}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="space-y-4">
        <section className="adsc-card overflow-hidden rounded-2xl">
          <div className="border-b border-white/10 px-5 py-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-fuchsia-300">
              <Music2 className="h-4 w-4" /> Piosenka dnia
            </div>
          </div>
          <div className="p-5">
            {song ? (
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-xl font-extrabold text-white">{song.title}</h2>
                  {edition && <p className="mt-1 text-sm text-slate-400">ADSC {String(edition.edition_number).padStart(2, '0')} • {edition.title}</p>}
                </div>
                {song.youtube_url && (
                  <a href={song.youtube_url} target="_blank" rel="noreferrer"
                    className="shrink-0 rounded-xl border border-cyan-400/30 bg-cyan-500/15 p-3 text-cyan-100" aria-label="Otwórz na YouTube">
                    <ExternalLink className="h-5 w-5" />
                  </a>
                )}
              </div>
            ) : <p className="text-sm text-slate-400">Brak wyróżnionej piosenki.</p>}
          </div>
        </section>

        {edition && (
          <Link to={`/editions/${edition.id}`} className="flex items-center justify-between rounded-2xl bg-gradient-to-r from-fuchsia-500/20 to-cyan-500/20 px-5 py-4 text-sm font-bold text-white hover:opacity-90">
            Przejdź do aktualnej edycji <ArrowRight className="h-4 w-4" />
          </Link>
        )}

        <section className="adsc-card rounded-2xl p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-300"><Clock3 className="h-4 w-4 text-cyan-400" /> Do następnego etapu</div>
          {nextDeadline ? (
            <div className="mt-4 grid grid-cols-4 gap-2 text-center">
              {[
                ['dni', days],
                ['godz.', hours],
                ['min', minutes],
                ['sek.', seconds],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl border border-white/10 bg-white/5 px-2 py-3">
                  <div className="text-2xl font-black tabular-nums text-white">{value}</div>
                  <div className="mt-1 text-[10px] uppercase text-slate-500">{label}</div>
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm text-slate-400">Brak nadchodzącego terminu.</p>}
        </section>
      </div>
    </div>
  );
}
