import { useCallback, useState } from 'react';
import { Check, Clock3, ExternalLink, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useNow } from '../hooks/useNow';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { isBannedFor } from '../lib/data';
import { preselectionVotingOpen, relativeTime } from '../lib/editionStage';
import { fetchSubmissions, submissionLabel, type SubmissionSongView, type SubmissionView } from '../lib/submissions';
import { ArtistLinks, ParticipantLink, SongLink } from './links';
import { formatDateTime, secondsToTimestamp, youtubeAtTimestamp } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, Tabs, type Feedback, type TabItem } from './ui';
import { RankingWorkspace } from './RankingWorkspace';
import type { editions, preselection_votes } from '../types/database';

const ALL = 'all';

type Phase = 'voting' | 'awaiting' | 'external' | 'preparing' | 'closed';

function phaseOf(submission: SubmissionView, now: number): Phase {
  if (submission.preselection_closed_at) return 'closed';
  if (!submission.preselection_mode) return 'preparing';
  if (submission.preselection_mode === 'external') return 'external';
  return preselectionVotingOpen(submission, now) ? 'voting' : 'awaiting';
}

/** Kolejność na liście: najpierw trwające głosowania (najbliższy termin pierwszy). */
const PHASE_ORDER: Record<Phase, number> = { voting: 0, awaiting: 1, external: 2, preparing: 3, closed: 4 };

function preselectionName(submission: SubmissionView): string {
  return submission.preselection_name || `Preselekcja ${submission.country?.name ?? ''}`.trim();
}

/**
 * Preselekcje edycji (zaakceptowane zgłoszenia preselekcji). Przy głosowaniu
 * w hubie: 1 głos na preselekcję, zmienialny do terminu i zamknięcia przez
 * organizatora. Po zamknięciu: wyniki i własny ranking kandydatek.
 */
export function Preselections({ edition, activeId, onSelect }: {
  edition: editions;
  activeId: number | null;
  onSelect: (submissionId: number | null) => void;
}) {
  const { user, profile } = useAuthAndProfile();
  const now = useNow(30000);
  const [items, setItems] = useState<SubmissionView[] | null>(null);
  const [votes, setVotes] = useState<preselection_votes[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const canManage = can.manageEditions(profile?.role);
  const banned = isBannedFor(profile, edition.edition_number);

  const load = useCallback(async () => {
    const views = (await fetchSubmissions({ editionId: edition.id, statuses: ['accepted'] }))
      .filter((item) => item.kind === 'preselection');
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
  if (!items.length) return <Card><p className="text-sm text-slate-400">W tej edycji nie ma zaakceptowanych preselekcji.</p></Card>;

  const sorted = [...items].sort((a, b) => PHASE_ORDER[phaseOf(a, now)] - PHASE_ORDER[phaseOf(b, now)]
    || (a.preselection_voting_closes_at ?? '9').localeCompare(b.preselection_voting_closes_at ?? '9')
    || submissionLabel(a).localeCompare(submissionLabel(b), 'pl'));
  const active = activeId != null ? items.find((item) => item.id === activeId) ?? null : null;
  const myVoteIn = (submissionId: number) => votes.find((item) => item.submission_id === submissionId && item.voter_user_id === user?.id);

  const tabs: TabItem<string>[] = [
    { id: ALL, label: `Wszystkie (${items.length})` },
    ...sorted.map((item) => ({
      id: String(item.id),
      label: `${submissionLabel(item)}${phaseOf(item, now) === 'voting' && item.user_id !== user?.id ? (myVoteIn(item.id) ? ' ✓' : ' •') : ''}`,
    })),
  ];

  const card = (submission: SubmissionView, detailed: boolean) => (
    <PreselectionCard key={submission.id} submission={submission} votes={votes} now={now} busy={busy}
      canVote={Boolean(user) && !banned && submission.user_id !== user?.id}
      showTally={Boolean(submission.preselection_closed_at) || submission.user_id === user?.id || canManage}
      myVote={myVoteIn(submission.id)}
      onVote={(song) => void vote(submission, song)}
      onOpen={detailed ? undefined : () => onSelect(submission.id)} />
  );

  return (
    <div className="space-y-4">
      <Tabs tabs={tabs} active={active ? String(active.id) : ALL} onChange={(id) => onSelect(id === ALL ? null : Number(id))} />
      <FeedbackNotice feedback={feedback} />
      {active ? (
        <>
          {card(active, true)}
          {active.preselection_closed_at ? (
            <RankingWorkspace key={active.id} edition={edition} scope="preselection" preselection={active} />
          ) : (
            <Card><p className="text-sm text-slate-400">Własny ranking kandydatek ułożysz po zamknięciu preselekcji.</p></Card>
          )}
        </>
      ) : sorted.map((submission) => card(submission, false))}
    </div>
  );
}

function PhaseBadge({ submission, now }: { submission: SubmissionView; now: number }) {
  const phase = phaseOf(submission, now);
  const deadline = submission.preselection_voting_closes_at;
  const when = deadline ? `${formatDateTime(deadline)} (${relativeTime(deadline, now)})` : null;
  const [text, tone] = {
    voting: [when ? `Głosowanie do ${when}` : 'Głosowanie trwa', 'border-emerald-400/35 bg-emerald-500/10 text-emerald-100'],
    awaiting: ['Głosowanie zakończone — czeka na ogłoszenie wyników', 'border-amber-400/35 bg-amber-500/10 text-amber-100'],
    external: [when ? `Preselekcja zewnętrzna — wyniki do ${when}` : 'Preselekcja zewnętrzna — trwa', 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100'],
    preparing: ['W przygotowaniu', 'border-white/10 bg-white/5 text-slate-300'],
    closed: ['Zakończona', 'border-white/10 bg-white/5 text-slate-300'],
  }[phase];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-bold ${tone}`}>
      {(phase === 'voting' || phase === 'external') && <Clock3 className="h-3.5 w-3.5" />}{text}
    </span>
  );
}

function PreselectionCard({ submission, votes, now, busy, canVote, showTally, myVote, onVote, onOpen }: {
  submission: SubmissionView;
  votes: preselection_votes[];
  now: number;
  busy: boolean;
  canVote: boolean;
  showTally: boolean;
  myVote: preselection_votes | undefined;
  onVote: (song: SubmissionSongView) => void;
  onOpen?: () => void;
}) {
  const closed = Boolean(submission.preselection_closed_at);
  const hub = submission.preselection_mode === 'hub';
  const votingOpen = phaseOf(submission, now) === 'voting';
  const tally = (songId: number) => votes.filter((item) => item.submission_song_id === songId).length;
  const total = votes.filter((item) => item.submission_id === submission.id).length;
  const candidates = closed
    ? [...submission.candidates].sort((a, b) => (a.preselection_place ?? 999) - (b.preselection_place ?? 999))
    : submission.candidates;

  return (
    <Card>
      <div className="flex flex-wrap items-start gap-3">
        <Flag country={submission.country} className="h-6 w-9" />
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-white">
            <ParticipantLink userId={submission.user_id} countryId={submission.country_id}>{submissionLabel(submission)}</ParticipantLink>
            <span className="ml-2 text-sm font-semibold text-violet-200">{preselectionName(submission)}</span>
          </h3>
          <p className="text-xs text-slate-400">
            {submission.displayName ?? 'Uczestnik'} • {submission.candidates.length} kandydatek
            {hub && showTally ? ` • głosów: ${total}` : ''}
            {votingOpen && canVote && (myVote ? ' • Twój głos oddany' : ' • bez Twojego głosu')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PhaseBadge submission={submission} now={now} />
          {onOpen && (
            <button type="button" onClick={onOpen} className={buttonClass.ghost}>
              {closed ? 'Wyniki i mój ranking →' : 'Szczegóły →'}
            </button>
          )}
        </div>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {candidates.map((song) => {
          const winner = closed && song.preselection_place === 1;
          const votedHere = myVote?.submission_song_id === song.id;
          const result = closed
            ? song.preselection_points != null ? `${song.preselection_points} ${hub ? 'gł.' : 'pkt'}` : null
            : hub && showTally ? `${tally(song.id)} gł.` : null;
          return (
            <div key={song.id} className={`rounded-xl border p-3 ${winner ? 'border-emerald-400/35 bg-emerald-500/10' : votedHere ? 'border-cyan-400/35 bg-cyan-500/10' : 'border-white/10 bg-white/5'}`}>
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
                {votingOpen && canVote && (
                  <button type="button" disabled={busy || votedHere} onClick={() => onVote(song)}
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
}
