import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Circle, Clock3, ExternalLink, Music2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { banScopeLabel, buildEntryViews, entryArtistRefs, isBannedFor, loadCurrentEdition, type EntryView } from '../lib/data';
import { editionName, ENTRY_STATUS_LABELS, isAtLeast, STATUS_LABELS, youtubeAtTimestamp, youtubeId } from '../lib/format';
import { Notice } from '../components/ui';
import { ArtistLinks, EditionLink, ParticipantBadge, SongLink } from '../components/links';
import type { editions } from '../types/database';

type Todo = { label: string; done: boolean; to: string };
type SongOfDay = { entry: EntryView; edition: editions | null };

/** Deterministyczny indeks dnia (lokalnie) — ta sama piosenka dla wszystkich przez całą dobę. */
function dayHash(): number {
  const today = new Date();
  const key = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

async function loadSongOfDay(): Promise<SongOfDay | null> {
  const { count } = await supabase
    .from('entry_songs')
    .select('id', { count: 'exact', head: true })
    .eq('is_approved_for_edition', true);
  if (!count) return null;
  const offset = dayHash() % count;
  const { data: songRows } = await supabase
    .from('entry_songs')
    .select('*')
    .eq('is_approved_for_edition', true)
    .order('id')
    .range(offset, offset);
  const song = songRows?.[0];
  if (!song) return null;
  const { data: entry } = await supabase.from('entries').select('*').eq('id', song.entry_id).maybeSingle();
  if (!entry) return null;
  const [view] = await buildEntryViews([entry]);
  const { data: edition } = await supabase.from('editions').select('*').eq('id', entry.edition_id).maybeSingle();
  return { entry: { ...view, song: view.songs.find((item) => item.id === song.id) ?? view.song }, edition: edition ?? null };
}

export function HomePage() {
  const { user, profile } = useAuthAndProfile();
  const now = useNow(1000);
  const [edition, setEdition] = useState<editions | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [song, setSong] = useState<SongOfDay | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void loadSongOfDay().then(setSong);
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      const current = await loadCurrentEdition();
      if (!active) return;
      setEdition(current);
      if (!current) {
        setLoaded(true);
        return;
      }
      const base = `/editions/${current.id}`;
      const [{ data: heatRows }, { data: myEntry }, { data: rankings }, { data: odds }] = await Promise.all([
        supabase.from('heats').select('*').eq('edition_id', current.id).order('heat_number'),
        supabase.from('entries').select('*').eq('edition_id', current.id).eq('user_id', user.id).maybeSingle(),
        supabase.from('user_rankings').select('id,scope,heat_id').eq('edition_id', current.id).eq('user_id', user.id),
        supabase.from('bookmaker_odds').select('id').eq('edition_id', current.id).eq('voter_user_id', user.id).limit(1),
      ]);
      const heats = heatRows ?? [];
      const openHeats = heats.filter((heat) => heat.voting_open);
      const { data: myVotes } = openHeats.length
        ? await supabase.from('votes').select('heat_id').eq('voter_user_id', user.id).in('heat_id', openHeats.map((heat) => heat.id))
        : { data: [] as Array<{ heat_id: string | null }> };
      if (!active) return;

      const list: Todo[] = [];
      const banned = isBannedFor(profile, current.edition_number);
      if (current.status === 'submissions_open' && !banned) {
        list.push({
          label: myEntry ? `Zgłoszenie: ${ENTRY_STATUS_LABELS[myEntry.status]}` : 'Wyślij zgłoszenie do edycji',
          done: Boolean(myEntry && (myEntry.status === 'submitted' || myEntry.status === 'accepted')),
          to: `${base}?tab=submission`,
        });
        list.push({ label: 'Przejrzyj preselekcje i zagłosuj', done: false, to: `${base}?tab=preselections` });
      }
      if (isAtLeast(current.status, 'heats_draw')) {
        list.push({
          label: 'Ułóż ranking całej edycji',
          done: (rankings ?? []).some((ranking) => ranking.scope === 'edition'),
          to: `${base}?tab=rankings&sub=edition`,
        });
      }
      for (const heat of openHeats) {
        list.push({
          label: `Oddaj głos — ${heat.name}`,
          done: (myVotes ?? []).some((vote) => vote.heat_id === heat.id),
          to: `${base}?tab=rankings&sub=${heat.is_final ? 'final' : `heat-${heat.id}`}`,
        });
      }
      if (current.bookmaker_open && !current.bookmaker_published) {
        list.push({ label: 'Obstaw bukmacherkę', done: (odds?.length ?? 0) > 0, to: `${base}?tab=bookmaker` });
      }
      if (current.status === 'results_published') {
        list.push({ label: 'Sprawdź wyniki edycji', done: false, to: `${base}?tab=results` });
      }
      setTodos(list);
      setLoaded(true);
    })();
    return () => { active = false; };
  }, [user, profile]);

  const stages = edition ? ([
    ['Otwarcie zgłoszeń', edition.submissions_opens_at],
    ['Zamknięcie zgłoszeń', edition.submissions_closes_at],
    ['Start głosowania w heatach', edition.heats_voting_opens_at],
    ['Koniec głosowania w heatach', edition.heats_voting_closes_at],
    ['Start głosowania w finale', edition.final_voting_opens_at],
    ['Koniec głosowania w finale', edition.final_voting_closes_at],
  ] as const) : [];
  const nextStage = stages
    .filter(([, value]) => value && new Date(value).getTime() > now)
    .sort(([, a], [, b]) => new Date(a as string).getTime() - new Date(b as string).getTime())[0];
  const remaining = nextStage ? new Date(nextStage[1] as string).getTime() - now : 0;
  const countdown = [
    ['dni', Math.floor(remaining / 86400000)],
    ['godz.', Math.floor((remaining / 3600000) % 24)],
    ['min', Math.floor((remaining / 60000) % 60)],
    ['sek.', Math.floor((remaining / 1000) % 60)],
  ] as const;

  const songId = youtubeId(song?.entry.song?.youtube_url);

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <section className="adsc-card rounded-2xl p-5 sm:p-6">
          <h1 className="text-lg font-extrabold text-white">Do zrobienia</h1>
          {edition && <p className="mt-1 text-xs text-slate-400">{editionName(edition.edition_number)} • {STATUS_LABELS[edition.status]}</p>}
          {profile && edition && isBannedFor(profile, edition.edition_number) && (
            <Notice tone="danger" className="mt-3">Ban obejmuje tę edycję ({banScopeLabel(profile, editionName)}).</Notice>
          )}
          <div className="mt-4 space-y-2">
            {todos.map((todo) => (
              <Link key={todo.label} to={todo.to}
                className={`flex items-center gap-3 rounded-xl border px-3 py-3 transition hover:bg-white/[0.06] ${todo.done ? 'border-emerald-500/25 bg-emerald-500/10' : 'border-white/10 bg-white/[0.03]'}`}>
                {todo.done ? <Check className="h-5 w-5 shrink-0 text-emerald-400" /> : <Circle className="h-5 w-5 shrink-0 text-slate-600" />}
                <span className={`flex-1 text-sm ${todo.done ? 'text-slate-400 line-through' : 'text-slate-100'}`}>{todo.label}</span>
                <ArrowRight className="h-4 w-4 text-slate-500" />
              </Link>
            ))}
            {loaded && !todos.length && <p className="text-sm text-slate-400">Na tym etapie nie masz zadań do wykonania.</p>}
            {!loaded && <p className="text-sm text-slate-500">Wczytywanie...</p>}
          </div>
        </section>

        <div className="space-y-4">
          <section className="adsc-card overflow-hidden rounded-2xl">
            <div className="flex items-center gap-2 border-b border-white/10 px-5 py-3 text-xs font-bold uppercase tracking-widest text-fuchsia-300">
              <Music2 className="h-4 w-4" /> Piosenka dnia
            </div>
            {song?.entry.song ? (
              <div className="flex gap-4 p-5">
                {songId && <img src={`https://img.youtube.com/vi/${songId}/mqdefault.jpg`} alt="" className="hidden h-20 w-36 shrink-0 rounded-lg object-cover sm:block" />}
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-xl font-extrabold text-white"><SongLink songId={song.entry.song.id}>{song.entry.song.title}</SongLink></h2>
                  <p className="truncate text-sm text-slate-300"><ArtistLinks artists={entryArtistRefs(song.entry)} fallback="Nieznany wykonawca" /></p>
                  <div className="mt-2 flex items-center gap-2 text-xs text-slate-400">
                    <ParticipantBadge userId={song.entry.user_id} country={song.entry.country} countryId={song.entry.country_id} showNick={false} />
                    {song.edition && <>• <EditionLink editionId={song.edition.id}>{editionName(song.edition.edition_number)}</EditionLink></>}
                  </div>
                </div>
                {song.entry.song.youtube_url && (
                  <a href={youtubeAtTimestamp(song.entry.song.youtube_url, song.entry.song.recap_timestamp_sec)} target="_blank" rel="noreferrer"
                    className="self-center rounded-xl border border-cyan-400/30 bg-cyan-500/15 p-3 text-cyan-100" aria-label="Otwórz na YouTube">
                    <ExternalLink className="h-5 w-5" />
                  </a>
                )}
              </div>
            ) : <p className="p-5 text-sm text-slate-400">Brak zatwierdzonych piosenek w archiwum.</p>}
          </section>

          {edition && (
            <Link to={`/editions/${edition.id}`}
              className="flex items-center justify-between rounded-2xl border border-cyan-400/25 bg-gradient-to-r from-fuchsia-500/20 to-cyan-500/20 px-5 py-4 text-sm font-bold text-white hover:opacity-90">
              Przejdź do aktualnej edycji <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>

      <section className="adsc-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-300"><Clock3 className="h-4 w-4 text-cyan-400" /> Do następnego etapu</div>
          {nextStage && <div className="text-sm font-semibold text-cyan-200">{nextStage[0]}</div>}
        </div>
        {nextStage ? (
          <div className="mt-4 grid grid-cols-4 gap-2 text-center">
            {countdown.map(([label, value]) => (
              <div key={label} className="rounded-xl border border-white/10 bg-white/5 px-2 py-3">
                <div className="text-2xl font-black tabular-nums text-white sm:text-3xl">{value}</div>
                <div className="mt-1 text-[10px] uppercase text-slate-500">{label}</div>
              </div>
            ))}
          </div>
        ) : <p className="mt-3 text-sm text-slate-400">Brak zaplanowanego kolejnego etapu.</p>}
      </section>
    </div>
  );
}
