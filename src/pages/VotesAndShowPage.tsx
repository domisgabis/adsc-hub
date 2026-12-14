import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Film, Radio, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { entryLabel, fetchEditionEntries, loadCountries, loadProfileNames, type EntryView } from '../lib/data';
import { BUCKET_LABELS, editionName, errorMessage, formatDateTime, STATUS_LABELS } from '../lib/format';
import { loadHeatVotes, type VoteWithItems } from '../lib/results';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Notice, type Feedback } from '../components/ui';
import { ParticipantLink, SongLink } from '../components/links';
import type { countries, discord_notifications, editions, heats } from '../types/database';

/**
 * Podgląd głosów (admin: zawsze; zastępca: dopiero po publikacji wyników),
 * skróty do show/MP4 i kolejka powiadomień Discord (admin).
 */
export function VotesAndShowPage() {
  const { profile } = useAuthAndProfile();
  const isAdmin = can.seeLiveVotes(profile?.role);
  const [editionList, setEditionList] = useState<editions[]>([]);
  const [editionId, setEditionId] = useState<number | null>(null);
  const [heatList, setHeatList] = useState<heats[]>([]);
  const [entries, setEntries] = useState<EntryView[]>([]);
  const [votes, setVotes] = useState<VoteWithItems[]>([]);
  const [voters, setVoters] = useState<Map<string, { display_name: string }>>(new Map());
  const [countryMap, setCountryMap] = useState<Map<number, countries>>(new Map());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void supabase.from('editions').select('*').order('edition_number', { ascending: false }).then(({ data }) => {
      const rows = data ?? [];
      setEditionList(rows);
      setEditionId((current) => current ?? (rows.find((edition) => edition.status !== 'draft') ?? rows[0])?.id ?? null);
    });
  }, []);

  const edition = editionList.find((item) => item.id === editionId) ?? null;
  const canSeeHeat = useCallback((heat: heats) =>
    isAdmin || heat.results_published || edition?.status === 'results_published', [edition?.status, isAdmin]);

  const load = useCallback(async () => {
    if (!editionId) return;
    setError(null);
    try {
      const { data: heatRows } = await supabase.from('heats').select('*').eq('edition_id', editionId).order('heat_number');
      const heats = heatRows ?? [];
      setHeatList(heats);
      const allowed = heats.filter(canSeeHeat);
      const [entryViews, voteRows] = await Promise.all([fetchEditionEntries(editionId), loadHeatVotes(allowed.map((heat) => heat.id))]);
      setEntries(entryViews);
      setVotes(voteRows);
      setVoters(await loadProfileNames(voteRows.map((vote) => vote.voter_user_id)));
      setCountryMap(await loadCountries(voteRows.map((vote) => vote.voter_country_id)));
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [canSeeHeat, editionId]);

  useLoad(load);

  const songEntry = (songId: number) => entries.find((item) => item.songs.some((song) => song.id === songId));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Radio className="h-6 w-6 text-fuchsia-400" /> {isAdmin ? 'Podgląd głosów, show i MP4' : 'Opublikowane głosy'}</h1>
        <div className="flex gap-2">
          <select value={editionId ?? ''} onChange={(event) => setEditionId(event.target.value ? Number(event.target.value) : null)} className={selectClass} aria-label="Edycja">
            {editionList.map((item) => <option key={item.id} value={item.id}>{editionName(item.edition_number)} — {STATUS_LABELS[item.status]}</option>)}
          </select>
          <button type="button" onClick={() => void load()} className={buttonClass.ghost} aria-label="Odśwież"><RefreshCw className="h-4 w-4" /></button>
        </div>
      </div>
      {!isAdmin && <Notice tone="info">Jako zastępca administratora widzisz szczegóły głosów dopiero po publikacji wyników danego heatu.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}

      {edition && isAdmin && (
        <Card className="flex flex-wrap items-center gap-3">
          <Film className="h-5 w-5 text-fuchsia-400" />
          <span className="flex-1 text-sm text-slate-300">Macierz wyników (także niepubliczna) i generator filmu MP4 z ogłoszeniem wyników finału znajdują się w zakładce „Wyniki” edycji.</span>
          <Link to={`/editions/${edition.id}?tab=results`} className={buttonClass.accent}>Przejdź do wyników {editionName(edition.edition_number)}</Link>
        </Card>
      )}

      {heatList.map((heat) => {
        const visible = canSeeHeat(heat);
        const heatVotes = votes.filter((vote) => vote.heat_id === heat.id);
        return (
          <Card key={heat.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-white">{heat.name}</h2>
              <span className="text-xs text-slate-400">
                {heat.voting_open ? 'głosowanie trwa' : 'głosowanie zamknięte'} • {heat.results_published ? 'wyniki publiczne' : 'wyniki niepubliczne'}
                {visible && ` • ${heatVotes.length} głosów`}
              </span>
            </div>
            {!visible ? <p className="mt-2 text-sm text-slate-500">Głosy będą widoczne po publikacji wyników.</p> : (
              <div className="mt-3 space-y-1.5">
                {heatVotes.map((vote) => (
                  <div key={vote.id} className="rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300">
                    <div className="flex flex-wrap items-center gap-2">
                      <Flag country={countryMap.get(vote.voter_country_id)} className="h-3.5 w-5" />
                      <ParticipantLink userId={vote.voter_user_id} countryId={vote.voter_country_id} className="font-bold text-white">{countryMap.get(vote.voter_country_id)?.name ?? '?'}</ParticipantLink>
                      <span className="text-slate-400">{vote.voter_user_id ? voters.get(vote.voter_user_id)?.display_name : 'bez konta'}</span>
                      <span className="text-cyan-300">{BUCKET_LABELS[vote.vote_bucket]}</span>
                      <span className="ml-auto text-slate-500">{formatDateTime(vote.submitted_at, '')}</span>
                    </div>
                    <div className="mt-1 text-[11px] leading-relaxed">
                      {vote.items.filter((item) => item.points_awarded > 0).sort((a, b) => b.points_awarded - a.points_awarded)
                        .map((item, index) => {
                          const entry = songEntry(item.song_id);
                          return (
                            <span key={item.id}>
                              {index > 0 && ' • '}
                              {item.points_awarded}: <SongLink songId={item.song_id}>{entry ? entryLabel(entry) : '?'}</SongLink>{item.zeroed_by_dsq && ' (DSQ→0)'}
                            </span>
                          );
                        })}
                    </div>
                  </div>
                ))}
                {!heatVotes.length && <p className="text-sm text-slate-500">Brak głosów.</p>}
              </div>
            )}
          </Card>
        );
      })}

      {can.broadcast(profile?.role) && <DiscordBroadcast edition={edition} />}
    </div>
  );
}

function DiscordBroadcast({ edition }: { edition: editions | null }) {
  const { user } = useAuthAndProfile();
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState('contest');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [queue, setQueue] = useState<discord_notifications[]>([]);

  const load = useCallback(async () => {
    const { data } = await supabase.from('discord_notifications').select('*').order('created_at', { ascending: false }).limit(15);
    setQueue(data ?? []);
  }, []);

  useLoad(load);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!message.trim()) return setFeedback({ tone: 'warning', text: 'Wpisz treść komunikatu.' });
    const { error } = await supabase.from('discord_notifications').insert({
      event_type: 'admin_broadcast',
      channel_key: channel.trim() || null,
      payload: { message: message.trim(), edition_id: edition?.id ?? null, edition_number: edition?.edition_number ?? null },
      status: 'pending',
      created_by: user?.id ?? null,
    });
    setFeedback(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: 'Komunikat dodany do kolejki Discord.' });
    if (!error) {
      setMessage('');
      await load();
    }
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-bold text-white">Komunikat na Discord</h2>
      <form onSubmit={send} className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
          <input value={channel} onChange={(event) => setChannel(event.target.value)} placeholder="kanał" className={inputClass} aria-label="Kanał" />
          <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Treść komunikatu" className={inputClass} aria-label="Treść" />
        </div>
        <button type="submit" className={buttonClass.accent}>Dodaj do kolejki</button>
      </form>
      <FeedbackNotice feedback={feedback} />
      <div className="space-y-1">
        {queue.map((item) => (
          <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-1.5 text-xs">
            <span className="font-mono text-slate-300">{item.event_type}</span>
            <span className="text-slate-500">{formatDateTime(item.created_at, '')}</span>
            <span className={item.status === 'sent' ? 'text-emerald-300' : item.status === 'failed' ? 'text-rose-300' : 'text-amber-200'}>{item.status}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
