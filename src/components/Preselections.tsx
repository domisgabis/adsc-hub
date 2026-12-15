import { useCallback, useState } from 'react';
import { Check, ExternalLink, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { fetchSubmissions, submissionLabel, type SubmissionSongView, type SubmissionView } from '../lib/submissions';
import { ArtistLinks, ParticipantLink, SongLink } from './links';
import { secondsToTimestamp, youtubeAtTimestamp } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, type Feedback } from './ui';
import type { editions, preselection_votes } from '../types/database';

/**
 * Preselekcje edycji (zaakceptowane zgłoszenia preselekcji). Przy głosowaniu
 * w hubie: 1 głos na preselekcję, zmienialny do jej zamknięcia przez
 * organizatora. Wyniki widzą organizator, admini i — po zamknięciu — wszyscy.
 */
export function Preselections({ edition }: { edition: editions }) {
  const { user, profile } = useAuthAndProfile();
  const [items, setItems] = useState<SubmissionView[] | null>(null);
  const [votes, setVotes] = useState<preselection_votes[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const canManage = can.manageEditions(profile?.role);

  const load = useCallback(async () => {
    const views = (await fetchSubmissions({ editionId: edition.id, statuses: ['accepted'] }))
      .filter((item) => item.kind === 'preselection')
      .sort((a, b) => submissionLabel(a).localeCompare(submissionLabel(b), 'pl'));
    setItems(views);
    if (views.length) {
      const { data: voteRows } = await supabase.from('preselection_votes').select('*').in('submission_id', views.map((item) => item.id));
      setVotes(voteRows ?? []);
    } else {
      setVotes([]);
    }
  }, [edition.id]);

  useLoad(load);

  async function vote(submission: SubmissionView, song: SubmissionSongView) {
    if (!user) return;
    setBusy(true);
    setFeedback(null);
    const previous = votes.filter((item) => item.submission_id === submission.id && item.voter_user_id === user.id);
    if (previous.length) {
      const { error } = await supabase.from('preselection_votes').delete().in('id', previous.map((item) => item.id));
      if (error) {
        setBusy(false);
        setFeedback({ tone: 'danger', text: error.message });
        return;
      }
    }
    const { error } = await supabase.from('preselection_votes')
      .insert({ submission_id: submission.id, submission_song_id: song.id, voter_user_id: user.id, points: 1 });
    setBusy(false);
    setFeedback(error ? { tone: 'danger', text: error.message } : { tone: 'success', text: `Głos w preselekcji ${submissionLabel(submission)} zapisany.` });
    await load();
  }

  if (!items) return <Loading label="Wczytywanie preselekcji..." />;

  return (
    <div className="space-y-4">
      <FeedbackNotice feedback={feedback} />
      {!items.length && <Card><p className="text-sm text-slate-400">W tej edycji nie ma jeszcze zaakceptowanych preselekcji.</p></Card>}
      {items.map((submission) => {
        const isOwner = submission.user_id === user?.id;
        const closed = Boolean(submission.preselection_closed_at);
        const hub = submission.preselection_mode === 'hub';
        const votingOpen = hub && !closed;
        const showTally = closed || isOwner || canManage;
        const myVote = votes.find((item) => item.submission_id === submission.id && item.voter_user_id === user?.id);
        const tally = (songId: number) => votes.filter((item) => item.submission_song_id === songId).length;
        const name = submission.preselection_name || `Preselekcja ${submission.country?.name ?? ''}`.trim();
        const status = closed ? 'zakończona' : !submission.preselection_mode ? 'w przygotowaniu'
          : hub ? 'głosowanie trwa' : 'preselekcja zewnętrzna — trwa';
        return (
          <Card key={submission.id}>
            <div className="flex items-center gap-3">
              <Flag country={submission.country} className="h-6 w-9" />
              <div>
                <h3 className="font-bold text-white">
                  <ParticipantLink userId={submission.user_id} countryId={submission.country_id}>{submissionLabel(submission)}</ParticipantLink>
                  <span className="ml-2 text-sm font-semibold text-violet-200">{name}</span>
                </h3>
                <p className="text-xs text-slate-400">
                  {submission.displayName ?? 'Uczestnik'} • {submission.candidates.length} kandydatek • {status}
                  {hub && showTally ? ` • głosów: ${votes.filter((item) => item.submission_id === submission.id).length}` : ''}
                </p>
              </div>
            </div>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {submission.candidates.map((song) => {
                const winner = closed && song.preselection_place === 1;
                const votedHere = myVote?.submission_song_id === song.id;
                const result = closed
                  ? song.preselection_points != null ? `${song.preselection_points} ${hub ? 'gł.' : 'pkt'}` : null
                  : hub && showTally ? `${tally(song.id)} gł.` : null;
                return (
                  <div key={song.id} className={`rounded-xl border p-3 ${winner ? 'border-emerald-400/35 bg-emerald-500/10' : 'border-white/10 bg-white/5'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">
                          {closed && song.preselection_place != null && <span className="mr-1 text-slate-400">{song.preselection_place}.</span>}
                          {song.song_id ? <SongLink songId={song.song_id}>{song.title}</SongLink> : song.title}
                        </div>
                        <div className="truncate text-xs text-slate-400"><ArtistLinks artists={song.artists} fallback="Nieznany wykonawca" /></div>
                      </div>
                      {result && <span className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs font-bold text-cyan-100">{result}</span>}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {song.youtube_url && (
                        <a href={youtubeAtTimestamp(song.youtube_url, song.recap_timestamp_sec)} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline">
                          <ExternalLink className="h-3 w-3" /> YouTube {song.recap_timestamp_sec ? `(${secondsToTimestamp(song.recap_timestamp_sec)})` : ''}
                        </a>
                      )}
                      {winner && <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-200"><Trophy className="h-3 w-3" /> Zwyciężczyni</span>}
                      {!isOwner && votingOpen && user && (
                        <button type="button" disabled={busy || votedHere} onClick={() => void vote(submission, song)}
                          className={`${buttonClass.secondary} ml-auto`}>
                          {votedHere ? <><Check className="h-3.5 w-3.5" /> Twój głos</> : myVote ? 'Zmień głos' : 'Głosuj'}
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
