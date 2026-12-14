import { useCallback, useState } from 'react';
import { Check, ExternalLink, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { buildEntryViews, entryArtistRefs, entryLabel, type EntryView } from '../lib/data';
import { ArtistLinks, ParticipantLink, SongLink } from './links';
import { secondsToTimestamp, youtubeAtTimestamp } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, type Feedback } from './ui';
import type { editions, entry_songs, preselection_votes } from '../types/database';

/**
 * Lista preselekcji edycji: głosowanie (1 głos na preselekcję, zmienialny do
 * zamknięcia zgłoszeń), wyniki dla właściciela i organizatorów oraz wybór
 * zwycięskiej piosenki przez właściciela (zatwierdza ją potem organizator).
 */
export function Preselections({ edition }: { edition: editions }) {
  const { user, profile } = useAuthAndProfile();
  const [items, setItems] = useState<EntryView[] | null>(null);
  const [votes, setVotes] = useState<preselection_votes[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const canManage = can.manageEditions(profile?.role);
  const votingOpen = edition.status === 'submissions_open';

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('entries')
      .select('*')
      .eq('edition_id', edition.id)
      .eq('selection_type', 'preselection')
      .in('status', ['submitted', 'accepted']);
    const views = await buildEntryViews(data ?? []);
    setItems(views.sort((a, b) => entryLabel(a).localeCompare(entryLabel(b), 'pl')));
    if (views.length) {
      const { data: voteRows } = await supabase.from('preselection_votes').select('*').in('entry_id', views.map((entry) => entry.id));
      setVotes(voteRows ?? []);
    } else {
      setVotes([]);
    }
  }, [edition.id]);

  useLoad(load);

  async function vote(entry: EntryView, song: entry_songs) {
    if (!user) return;
    setBusy(true);
    setFeedback(null);
    const previous = votes.filter((item) => item.entry_id === entry.id && item.voter_user_id === user.id);
    if (previous.length) {
      const { error } = await supabase.from('preselection_votes').delete().in('id', previous.map((item) => item.id));
      if (error) {
        setBusy(false);
        setFeedback({ tone: 'danger', text: error.message });
        return;
      }
    }
    const { error } = await supabase.from('preselection_votes').insert({ entry_id: entry.id, song_id: song.id, voter_user_id: user.id, points: 1 });
    setBusy(false);
    setFeedback(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: `Głos w preselekcji ${entryLabel(entry)} zapisany.` });
    await load();
  }

  async function chooseWinner(entry: EntryView, song: entry_songs) {
    if (!window.confirm(`Wybrać „${song.title}” jako reprezentanta? Organizator zatwierdzi piosenkę do edycji.`)) return;
    setBusy(true);
    setFeedback(null);
    const others = entry.songs.filter((item) => item.song_role === 'primary' && item.id !== song.id).map((item) => item.id);
    const results = await Promise.all([
      others.length ? supabase.from('entry_songs').update({ song_role: 'preselection_candidate' }).in('id', others) : Promise.resolve({ error: null }),
      supabase.from('entry_songs').update({ song_role: 'primary' }).eq('id', song.id),
    ]);
    setBusy(false);
    const failed = results.find((result) => result.error);
    setFeedback(failed?.error ? { tone: 'danger', text: failed.error.message } : { tone: 'success', text: 'Zwycięska piosenka preselekcji wybrana.' });
    await load();
  }

  if (!items) return <Loading label="Wczytywanie preselekcji..." />;

  return (
    <div className="space-y-4">
      <FeedbackNotice feedback={feedback} />
      {!items.length && <Card><p className="text-sm text-slate-400">W tej edycji nie ma jeszcze preselekcji.</p></Card>}
      {items.map((entry) => {
        const isOwner = entry.user_id === user?.id;
        const showTally = isOwner || canManage || !votingOpen;
        const myVote = votes.find((item) => item.entry_id === entry.id && item.voter_user_id === user?.id);
        const tally = (songId: number) => votes.filter((item) => item.song_id === songId).reduce((sum, item) => sum + item.points, 0);
        const candidates = entry.songs.filter((song) => song.song_role !== 'backup');
        // Zwyciężczynię można zmieniać do zatwierdzenia piosenki przez organizatora.
        const canChoose = isOwner
          && (edition.status === 'submissions_open' || edition.status === 'submissions_review')
          && !entry.songs.some((song) => song.is_approved_for_edition);
        return (
          <Card key={entry.id}>
            <div className="flex items-center gap-3">
              <Flag country={entry.country} className="h-6 w-9" />
              <div>
                <h3 className="font-bold text-white"><ParticipantLink userId={entry.user_id} countryId={entry.country_id}>{entryLabel(entry)}</ParticipantLink></h3>
                <p className="text-xs text-slate-400">{entry.displayName ?? 'Uczestnik'} • {candidates.length} kandydatek{showTally ? ` • głosów: ${votes.filter((item) => item.entry_id === entry.id).length}` : ''}</p>
              </div>
            </div>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {candidates.map((song) => {
                const chosen = song.song_role === 'primary';
                const votedHere = myVote?.song_id === song.id;
                return (
                  <div key={song.id} className={`rounded-xl border p-3 ${chosen ? 'border-emerald-400/35 bg-emerald-500/10' : 'border-white/10 bg-white/5'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white"><SongLink songId={song.id}>{song.title}</SongLink></div>
                        <div className="truncate text-xs text-slate-400"><ArtistLinks artists={entryArtistRefs(entry, song)} fallback="Nieznany wykonawca" /></div>
                      </div>
                      {showTally && <span className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs font-bold text-cyan-100">{tally(song.id)} gł.</span>}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {song.youtube_url && (
                        <a href={youtubeAtTimestamp(song.youtube_url, song.recap_timestamp_sec)} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline">
                          <ExternalLink className="h-3 w-3" /> YouTube {song.recap_timestamp_sec ? `(${secondsToTimestamp(song.recap_timestamp_sec)})` : ''}
                        </a>
                      )}
                      {chosen && <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-200"><Trophy className="h-3 w-3" /> Wybrana</span>}
                      {!isOwner && votingOpen && (
                        <button type="button" disabled={busy || votedHere} onClick={() => void vote(entry, song)}
                          className={`${buttonClass.secondary} ml-auto`}>
                          {votedHere ? <><Check className="h-3.5 w-3.5" /> Twój głos</> : myVote ? 'Zmień głos' : 'Głosuj'}
                        </button>
                      )}
                      {canChoose && !chosen && (
                        <button type="button" disabled={busy} onClick={() => void chooseWinner(entry, song)} className={`${buttonClass.accent} ml-auto`}>
                          Wybierz jako zwyciężczynię
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
