import { useEffect, useState } from 'react';
import { Database } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import type { artist_aliases, artists } from '../types/database';

export function ModerationPage() {
  const { profile } = useAuthAndProfile();
  const [artists, setArtists] = useState<Array<artists & { aliases: artist_aliases[] }>>([]);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!['moderator', 'admin'].includes(profile?.role ?? '')) return;
    void supabase.from('artists').select('*').order('canonical_name').then(async ({ data, error }) => {
      if (error) setMessage(error.message);
      const rows = (data ?? []) as unknown as artists[];
      if (!rows.length) return;
      const { data: aliasRows } = await supabase.from('artist_aliases').select('*').in('artist_id', rows.map((artist) => artist.id));
      const aliases = (aliasRows ?? []) as unknown as artist_aliases[];
      setArtists(rows.map((artist) => ({ ...artist, aliases: aliases.filter((alias) => alias.artist_id === artist.id) })));
    });
  }, [profile?.role]);

  async function addArtist(event: React.FormEvent) {
    event.preventDefault();
    const name = query.trim();
    if (!name) return;
    const { error } = await supabase.from('artists').insert({ canonical_name: name });
    if (error) setMessage(error.message);
    else {
      setQuery('');
      setMessage('Artysta dodany.');
    }
  }

  if (!['moderator', 'admin'].includes(profile?.role ?? '')) return <div className="adsc-card rounded-2xl p-8 text-center text-sm">Brak dostępu.</div>;
  return (
    <div className="space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Database className="h-6 w-6 text-violet-400" /> Moderacja bazy</h1>
      <form onSubmit={addArtist} className="adsc-card flex gap-2 rounded-2xl p-4">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nazwa artysty"
          className="flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm" />
        <button type="submit" className="rounded-xl border border-violet-400/35 bg-violet-500/15 px-4 text-sm font-bold text-violet-100">Dodaj</button>
      </form>
      <section className="adsc-card rounded-2xl p-4">
        <div className="space-y-2">
          {artists.map((artist) => (
            <div key={artist.id} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
              <div className="font-bold text-white">{artist.canonical_name}</div>
              {artist.aliases.length > 0 && <div className="mt-1 text-xs text-slate-400">Pseudonimy: {artist.aliases.map((alias) => alias.alias_name).join(', ')}</div>}
            </div>
          ))}
        </div>
      </section>
      {message && <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs text-cyan-100">{message}</div>}
    </div>
  );
}
