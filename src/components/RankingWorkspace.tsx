import { useCallback, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUp, Clock3, ExternalLink, GripVertical, ImageDown, ListOrdered, Lock, Shuffle, Vote } from 'lucide-react';
import { useNow } from '../hooks/useNow';
import { heatVotingWindow, preselectionVotingOpen, relativeTime } from '../lib/editionStage';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { entryArtistRefs, entryArtists, entryLabel, fetchEditionEntries, isBannedFor, type ArtistRef, type EntryView } from '../lib/data';
import { ArtistLinks, SongLink } from './links';
import { BUCKET_LABELS, editionName, errorMessage, formatDateTime, secondsToTimestamp, youtubeAtTimestamp } from '../lib/format';
import { downloadBlob, fileSlug, renderRankingPng } from '../lib/pngExport';
import { buttonClass } from '../lib/styles';
import { MAX_SORTER_ITEMS, PairSorter, type SorterItem } from './PairSorter';
import { Card, Flag, FeedbackNotice, Loading, Notice, SectionHeading, type Feedback } from './ui';
import { songArtistsText, submissionLabel, type SubmissionView } from '../lib/submissions';
import { preselectionTitle } from '../lib/preselection';
import type { countries, editions, heats, preselection_votes, ranking_scope_enum, vote_bucket_enum, vote_items, votes } from '../types/database';

/** Pozycja rankingu: piosenka wpisu (edycja / heat / finał) albo kandydat preselekcji. */
type RankItem = {
  songId: number;
  title: string;
  artists: string;
  artistRefs: ArtistRef[];
  label: string;
  country: countries | null;
  userId: string | null;
  youtubeUrl: string | null;
  recapSec: number | null;
  imageUrl: string | null;
  /** Wpis, z którego pochodzi piosenka (brak dla kandydatów preselekcji). */
  entry: EntryView | null;
};

function itemFromEntry(entry: EntryView): RankItem {
  const song = entry.song!;
  return {
    songId: song.id,
    title: song.title,
    artists: entryArtists(entry),
    artistRefs: entryArtistRefs(entry),
    label: entryLabel(entry),
    country: entry.country,
    userId: entry.user_id,
    youtubeUrl: song.youtube_url,
    recapSec: song.recap_timestamp_sec,
    imageUrl: entryArtistRefs(entry).find((artist) => artist.imageUrl)?.imageUrl ?? null,
    entry,
  };
}

function itemsFromPreselection(preselection: SubmissionView): RankItem[] {
  return preselection.candidates
    .filter((song) => song.song_id != null)
    .map((song) => ({
      songId: song.song_id!,
      title: song.title,
      artists: songArtistsText(song),
      artistRefs: song.artists,
      label: submissionLabel(preselection),
      country: preselection.country,
      userId: null,
      youtubeUrl: song.youtube_url,
      recapSec: song.recap_timestamp_sec,
      imageUrl: song.artists.find((artist) => artist.imageUrl)?.imageUrl ?? null,
      entry: null,
    }));
}

const OVERWRITE_WARNING = 'To nadpisze Twój aktualny ranking. Kontynuować?';
const SORTER_WARNING = 'Wynik sortera nadpisze Twój aktualny ranking i od razu się zapisze. Kontynuować?';

type RankingKey = { userId: string; editionId: number; scope: ranking_scope_enum; heatId: number | null; submissionId: number | null };

async function loadSavedOrder(key: RankingKey): Promise<number[]> {
  const { data: rankingRows } = await rankingQuery(key);
  if (!rankingRows?.[0]) return [];
  const { data: savedItems } = await supabase.from('user_ranking_items').select('*').eq('ranking_id', rankingRows[0].id).order('position');
  return (savedItems ?? []).map((item) => item.song_id);
}

function rankingQuery({ userId, editionId, scope, heatId, submissionId }: RankingKey) {
  let query = supabase
    .from('user_rankings')
    .select('id')
    .eq('user_id', userId)
    .eq('edition_id', editionId)
    .eq('scope', scope);
  query = heatId ? query.eq('heat_id', heatId) : query.is('heat_id', null);
  query = submissionId ? query.eq('submission_id', submissionId) : query.is('submission_id', null);
  return query.order('updated_at', { ascending: false }).limit(1);
}

/**
 * Ranking roboczy (edycja / heat / finał / preselekcje): drag-and-drop,
 * przesuwanie strzałkami, sorter parowy. Ranking można zmieniać zawsze — także
 * po oddaniu głosu, który pozostaje zamrożony. Dla heatu/finału zawiera panel
 * głosowania (chyba że hideVote).
 */
export function RankingWorkspace({ edition, scope, heat, preselection, hideVote = false, onVoted }: {
  edition: editions;
  scope: ranking_scope_enum;
  heat?: heats;
  /** Preselekcje — dla scope = 'preselection'. */
  preselection?: SubmissionView;
  hideVote?: boolean;
  /** Po oddaniu głosu (np. odświeżenie wyników i listy). */
  onVoted?: () => Promise<void>;
}) {
  const { user, profile } = useAuthAndProfile();
  const heatId = scope === 'heat' || scope === 'final' ? heat?.id ?? null : null;
  const submissionId = scope === 'preselection' ? preselection?.id ?? null : null;
  const usesEditionRanking = scope === 'heat' || scope === 'final';
  const [items, setItems] = useState<RankItem[] | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [dirty, setDirty] = useState(false);
  /** Punkty za kolejne miejsca: reguły heatu albo skala preselekcji. */
  const [rules, setRules] = useState<Array<{ rank_position: number; points: number }>>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [sorterOpen, setSorterOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  /** Zapisany ranking całej edycji (id piosenek) — źródło dla „Przepisz z rankingu edycji”. */
  const [editionOrder, setEditionOrder] = useState<number[]>([]);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      let rankItems: RankItem[];
      if (scope === 'preselection') {
        rankItems = preselection ? itemsFromPreselection(preselection) : [];
      } else {
        const entries = await fetchEditionEntries(edition.id, ['accepted']);
        const scoped = entries.filter((entry) => {
          if (scope === 'heat') return entry.heat_id === heat?.id && !entry.is_host_entry;
          if (scope === 'final') return entry.qualified_to_final || entry.is_host_entry;
          return true;
        }).sort((a, b) => (a.running_order ?? 999) - (b.running_order ?? 999) || entryLabel(a).localeCompare(entryLabel(b), 'pl'));
        rankItems = scoped.filter((entry) => entry.song).map(itemFromEntry);
      }
      setItems(rankItems);

      const key = { userId: user.id, editionId: edition.id };
      const [savedOrder, savedEditionOrder] = await Promise.all([
        loadSavedOrder({ ...key, scope, heatId, submissionId }),
        usesEditionRanking ? loadSavedOrder({ ...key, scope: 'edition', heatId: null, submissionId: null }) : Promise.resolve([]),
      ]);
      setEditionOrder(savedEditionOrder);
      const known = new Set(rankItems.map((item) => item.songId));
      const kept = savedOrder.filter((id) => known.has(id));
      setOrder([...kept, ...rankItems.map((item) => item.songId).filter((id) => !kept.includes(id))]);
      setDirty(false);

      if (heatId) {
        const { data: ruleRows } = await supabase.from('heat_point_rules').select('*').eq('heat_id', heatId).order('rank_position');
        setRules(ruleRows ?? []);
      } else if (scope === 'preselection' && preselection?.preselection_mode === 'hub') {
        setRules((preselection.preselection_points ?? []).map((points, index) => ({ rank_position: index + 1, points })));
      }
    } catch (loadError) {
      setFeedback({ tone: 'danger', text: errorMessage(loadError) });
      setItems([]);
    }
  }, [edition.id, heat?.id, heatId, preselection, scope, submissionId, usesEditionRanking, user]);

  useLoad(load);

  const byId = useMemo(() => new Map((items ?? []).map((item) => [item.songId, item])), [items]);
  const isOwn = useCallback((item: RankItem | undefined) => Boolean(item?.userId && item.userId === user?.id), [user?.id]);

  /** Podgląd punktów: własna piosenka jest pomijana przy przydziale. */
  const pointsPreview = useMemo(() => {
    const map = new Map<number, number>();
    if (!rules.length) return map;
    let rank = 0;
    for (const songId of order) {
      if (isOwn(byId.get(songId))) continue;
      const points = rules[rank]?.points ?? 0;
      rank += 1;
      if (points > 0) map.set(songId, points);
    }
    return map;
  }, [byId, isOwn, order, rules]);

  function reorder(from: number, to: number) {
    if (from === to || to < 0 || to >= order.length) return;
    setOrder((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDirty(true);
  }

  const persist = useCallback(async (nextOrder: number[] = order): Promise<boolean> => {
    if (!user) return false;
    const { data: existing, error: findError } = await rankingQuery({ userId: user.id, editionId: edition.id, scope, heatId, submissionId });
    if (findError) throw findError;
    let rankingId = existing?.[0]?.id;
    if (rankingId) {
      const { error } = await supabase.from('user_rankings').update({ updated_at: new Date().toISOString() }).eq('id', rankingId);
      if (error) throw error;
    } else {
      const { data, error } = await supabase.from('user_rankings')
        .insert({ user_id: user.id, edition_id: edition.id, scope, heat_id: heatId, submission_id: submissionId })
        .select('id').single();
      if (error || !data) throw error ?? new Error('Nie utworzono rankingu.');
      rankingId = data.id;
    }
    const { error: deleteError } = await supabase.from('user_ranking_items').delete().eq('ranking_id', rankingId);
    if (deleteError) throw deleteError;
    if (nextOrder.length) {
      const { error } = await supabase.from('user_ranking_items').insert(nextOrder.map((songId, index) => ({ ranking_id: rankingId!, song_id: songId, position: index + 1 })));
      if (error) throw error;
    }
    setDirty(false);
    return true;
  }, [edition.id, heatId, order, scope, submissionId, user]);

  async function save(nextOrder: number[] = order): Promise<boolean> {
    setSaving(true);
    setFeedback(null);
    try {
      await persist(nextOrder);
      setFeedback({ tone: 'success', text: 'Ranking zapisany. Zmiany rankingu nie wpływają na już oddany głos.' });
      return true;
    } catch (saveError) {
      setFeedback({ tone: 'danger', text: `Nie zapisano rankingu: ${errorMessage(saveError)}` });
      return false;
    } finally {
      setSaving(false);
    }
  }

  if (!items) return <Loading label="Wczytywanie rankingu..." />;

  /** Piosenki tego zakresu, które są w zapisanym rankingu edycji. */
  const fromEditionCount = order.filter((songId) => editionOrder.includes(songId)).length;

  function copyFromEditionRanking() {
    if (!window.confirm(OVERWRITE_WARNING)) return;
    const position = new Map(editionOrder.map((songId, index) => [songId, index]));
    // Kolejność jak w rankingu edycji; piosenki spoza niego zostają na końcu w obecnej kolejności.
    setOrder((current) => [
      ...current.filter((songId) => position.has(songId)).sort((a, b) => position.get(a)! - position.get(b)!),
      ...current.filter((songId) => !position.has(songId)),
    ]);
    setDirty(true);
    setSorterOpen(false);
    setFeedback({ tone: 'info', text: `Ranking ułożony według rankingu całej edycji${fromEditionCount < order.length ? ` (${order.length - fromEditionCount} piosenek spoza niego dodano na końcu)` : ''} — zapisz ranking.` });
  }

  async function applySorter(ids: string[]): Promise<boolean> {
    if (!window.confirm(SORTER_WARNING)) return false;
    const nextOrder = ids.map(Number);
    setOrder(nextOrder);
    setDirty(true);
    const saved = await save(nextOrder);
    if (saved) setSorterOpen(false);
    return saved;
  }

  async function exportPng(rankingTitle: string) {
    setExporting(true);
    try {
      const ranked = order.map((songId) => byId.get(songId)).filter((item): item is RankItem => Boolean(item));
      const blob = await renderRankingPng({
        title: rankingTitle,
        subtitle: `${editionName(edition.edition_number)}${scopeName ? ` · ${scopeName}` : ''} · ${ranked.length} piosenek`,
        author: profile?.display_name ?? null,
        items: ranked.map((item) => ({
          country: item.country,
          countryName: item.country?.name ?? '?',
          title: item.title,
          artists: item.artists,
        })),
      });
      downloadBlob(blob, `${fileSlug('ranking', editionName(edition.edition_number), scopeName ?? 'edycja')}.png`);
    } catch (exportError) {
      setFeedback({ tone: 'danger', text: `Nie udało się wyeksportować PNG: ${errorMessage(exportError)}` });
    } finally {
      setExporting(false);
    }
  }

  const preselectionName = preselection
    ? preselectionTitle(preselection)
    : null;
  /** Nazwa zakresu do podpisu PNG i nazwy pliku (null = cała edycja). */
  const scopeName = scope === 'preselection' ? preselectionName : scope === 'edition' ? null : heat?.name ?? (scope === 'final' ? 'Finał' : null);
  const title = scope === 'edition' ? 'Mój ranking całej edycji' : `Mój ranking — ${scopeName ?? ''}`;
  const sorterItems: SorterItem[] = order.map((songId) => {
    const item = byId.get(songId)!;
    return {
      id: String(songId),
      title: item.title,
      subtitle: item.artists,
      country: item.country,
      youtubeUrl: item.youtubeUrl,
      recapSec: item.recapSec,
      imageUrl: item.imageUrl,
    };
  });

  return (
    <div className="space-y-4">
      {heat && usesEditionRanking && !hideVote && (
        <VotePanel edition={edition} heat={heat} items={items} dirty={dirty} persist={persist} />
      )}
      {preselection && scope === 'preselection' && preselection.preselection_mode === 'hub' && !hideVote && (
        <PreselectionVotePanel edition={edition} preselection={preselection} name={preselectionName ?? ''} dirty={dirty} persist={persist} onVoted={onVoted} />
      )}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeading icon={ListOrdered} title={title}
            subtitle={<>Przeciągnij wiersze lub użyj strzałek. {rules.length > 0 && `Obok widać punkty, które przydzieli Twój głos${usesEditionRanking ? ' (własna piosenka jest pomijana)' : ''}.`}</>} />
          <div className="flex flex-wrap gap-2">
            {usesEditionRanking && (
              <button type="button" onClick={copyFromEditionRanking} disabled={!fromEditionCount} className={buttonClass.ghost}
                title={fromEditionCount ? 'Ułóż ten ranking w kolejności z Twojego rankingu całej edycji' : 'Najpierw ułóż i zapisz ranking całej edycji'}>
                <ListOrdered className="h-3.5 w-3.5" /> Przepisz z rankingu edycji
              </button>
            )}
            <button type="button" onClick={() => setSorterOpen((open) => !open)} disabled={order.length < 2 || order.length > MAX_SORTER_ITEMS}
              className="inline-flex items-center gap-2 rounded-xl border border-violet-400/30 bg-violet-500/10 px-3 py-2 text-xs font-bold text-violet-100 disabled:opacity-45"
              title={order.length > MAX_SORTER_ITEMS ? `Sorter obsługuje do ${MAX_SORTER_ITEMS} pozycji` : undefined}>
              <Shuffle className="h-3.5 w-3.5" /> Sorter parowy
            </button>
            <button type="button" onClick={() => void exportPng(title)} disabled={exporting || !order.length} className={buttonClass.ghost} title="Pobierz ranking w obecnej kolejności jako obraz PNG">
              <ImageDown className="h-3.5 w-3.5" /> {exporting ? 'Generowanie...' : 'PNG'}
            </button>
            <button type="button" onClick={() => void save()} disabled={saving || !dirty} className={buttonClass.secondary}>
              {saving ? 'Zapisywanie...' : dirty ? 'Zapisz ranking' : 'Zapisano'}
            </button>
          </div>
        </div>

        {sorterOpen && user && (
          <div className="mt-4">
            <PairSorter
              items={sorterItems}
              storageKey={`adsc-sorter:${user.id}:${edition.id}:${scope}:${heatId ?? submissionId ?? 'edition'}`}
              onClose={() => setSorterOpen(false)}
              onApply={applySorter}
            />
          </div>
        )}

        <FeedbackNotice feedback={feedback} className="mt-3" />

        <ol className="mt-4 space-y-1.5">
          {order.map((songId, index) => {
            const item = byId.get(songId);
            if (!item) return null;
            const own = isOwn(item);
            return (
              <li key={songId}
                draggable
                onDragStart={(event) => { setDragIndex(index); event.dataTransfer.effectAllowed = 'move'; }}
                onDragOver={(event) => { event.preventDefault(); setOverIndex(index); }}
                onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
                onDrop={(event) => { event.preventDefault(); if (dragIndex != null) reorder(dragIndex, index); setDragIndex(null); setOverIndex(null); }}
                onDragEnd={() => { setDragIndex(null); setOverIndex(null); }}
                className={`flex items-center gap-2 rounded-xl border p-2 transition ${overIndex === index && dragIndex !== index ? 'border-cyan-400/60 bg-cyan-500/10' : own ? 'border-amber-400/25 bg-amber-500/5' : 'border-white/10 bg-white/5'} ${dragIndex === index ? 'opacity-50' : ''}`}>
                <GripVertical className="hidden h-4 w-4 shrink-0 cursor-grab text-slate-500 sm:block" aria-hidden="true" />
                <span className="w-7 shrink-0 text-right text-xs font-bold text-slate-400">{index + 1}.</span>
                <Flag country={item.country} className="h-5 w-7" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-white"><SongLink songId={item.songId} inRow>{item.title}</SongLink></div>
                  <div className="truncate text-[11px] text-slate-400">
                    <ArtistLinks artists={item.artistRefs} fallback={item.artists} flags={false} inRow />{scope !== 'preselection' && <> • {item.label}</>}{own && <span className="ml-1 font-bold text-amber-300">(Twój kraj)</span>}
                  </div>
                </div>
                {pointsPreview.has(songId) && <span className="shrink-0 rounded-lg bg-fuchsia-500/15 px-2 py-1 text-xs font-black text-fuchsia-200">{pointsPreview.get(songId)} pkt</span>}
                {item.youtubeUrl && (
                  <a href={youtubeAtTimestamp(item.youtubeUrl, item.recapSec)} target="_blank" rel="noreferrer"
                    className="hidden shrink-0 items-center gap-1 text-[11px] text-cyan-300 hover:underline sm:inline-flex" title="YouTube (recap)">
                    <ExternalLink className="h-3 w-3" />{secondsToTimestamp(item.recapSec)}
                  </a>
                )}
                <div className="flex shrink-0 gap-1">
                  <button type="button" aria-label="Na samą górę" onClick={() => reorder(index, 0)} disabled={index === 0} className="rounded-lg border border-white/10 p-1.5 disabled:opacity-30"><ChevronsUp className="h-4 w-4" /></button>
                  <button type="button" aria-label="W górę" onClick={() => reorder(index, index - 1)} disabled={index === 0} className="rounded-lg border border-white/10 p-1.5 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" aria-label="W dół" onClick={() => reorder(index, index + 1)} disabled={index === order.length - 1} className="rounded-lg border border-white/10 p-1.5 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                </div>
              </li>
            );
          })}
        </ol>
        {!order.length && <p className="mt-4 text-sm text-slate-400">Brak zaakceptowanych i przypisanych piosenek w tym zakresie.</p>}
      </Card>
    </div>
  );
}

function VotePanel({ edition, heat, items, dirty, persist }: {
  edition: editions;
  heat: heats;
  items: RankItem[];
  dirty: boolean;
  persist: () => Promise<boolean>;
}) {
  const { user, profile } = useAuthAndProfile();
  const [vote, setVote] = useState<(votes & { items: vote_items[] }) | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const now = useNow(30000);

  const loadVote = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from('votes').select('*').eq('heat_id', heat.id).eq('voter_user_id', user.id).maybeSingle();
    if (data) {
      const { data: itemRows } = await supabase.from('vote_items').select('*').eq('vote_id', data.id).order('rank_position');
      setVote({ ...data, items: itemRows ?? [] });
    } else {
      setVote(null);
    }
    setLoaded(true);
  }, [heat.id, user]);

  useLoad(loadVote);

  /** Kategoria głosu — informacyjnie; serwer wylicza ją sam w submit_vote_from_ranking. */
  const bucket: vote_bucket_enum = (() => {
    const competing = items.some((item) => item.userId === user?.id);
    if (heat.is_final) return competing ? 'final_jury' : 'final_tele';
    if (edition.host_user_id === user?.id) return 'host_jury';
    return competing ? 'heat_jury' : 'non_heat_voter';
  })();

  async function submit() {
    setSubmitting(true);
    setFeedback(null);
    try {
      await persist();
      const { error } = await supabase.rpc('submit_vote_from_ranking', { p_heat_id: heat.id });
      if (error) throw error;
      setFeedback({ tone: 'success', text: 'Głos oddany i zamrożony.' });
      await loadVote();
    } catch (submitError) {
      setFeedback({ tone: 'danger', text: `Nie udało się oddać głosu: ${errorMessage(submitError)}` });
    } finally {
      setSubmitting(false);
      setConfirmed(false);
    }
  }

  if (!loaded) return null;
  const { opensAt, closesAt } = heatVotingWindow(edition, heat);
  const status = heat.voting_open
    ? {
      icon: Clock3,
      text: closesAt ? `Głosowanie otwarte do ${formatDateTime(closesAt)} (${relativeTime(closesAt, now)})` : 'Głosowanie otwarte',
      tone: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-100',
    }
    : !heat.results_published && opensAt && new Date(opensAt).getTime() > now
      ? { icon: Clock3, text: `Głosowanie od ${formatDateTime(opensAt)} (${relativeTime(opensAt, now)})`, tone: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100' }
      : { icon: Lock, text: 'Głosowanie zamknięte', tone: 'border-white/10 bg-white/5 text-slate-300' };
  const StatusIcon = status.icon;
  const songName = (songId: number) => {
    const entry = items.find((candidate) => candidate.entry?.songs.some((song) => song.id === songId))?.entry;
    return entry ? `${entryLabel(entry)} — ${entry.songs.find((song) => song.id === songId)?.title ?? ''}` : 'Utwór spoza listy';
  };

  return (
    <Card className="space-y-3">
      <SectionHeading icon={Vote} title={`Moje głosy — ${heat.name}`} subtitle={`Twoja rola: ${BUCKET_LABELS[bucket]}`}>
        <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${status.tone}`}>
          <StatusIcon className="h-3.5 w-3.5" /> {status.text}
        </span>
      </SectionHeading>
      {vote ? (
        <>
          <Notice tone="success">Głos oddany {formatDateTime(vote.submitted_at)} — jest zamrożony i nie można go zmienić.</Notice>
          {vote.items.length > 0 && (
            <ol className="grid gap-1 text-xs text-slate-300 sm:grid-cols-2">
              {vote.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-2 rounded-lg bg-white/5 px-2 py-1">
                  <span className="truncate">{item.rank_position}. {songName(item.song_id)}</span>
                  <strong className="text-fuchsia-200">{item.points_awarded}</strong>
                </li>
              ))}
            </ol>
          )}
        </>
      ) : isBannedFor(profile, edition.edition_number) ? (
        <Notice tone="danger">Ban DSQ — nie możesz głosować w tej edycji.</Notice>
      ) : !heat.voting_open ? (
        <Notice tone="info">Głosowanie w tym {heat.is_final ? 'finale' : 'heacie'} nie jest obecnie otwarte. Możesz przygotować ranking poniżej.</Notice>
      ) : (
        <>
          <Notice tone="warning">
            Głos zostanie oddany na podstawie Twojego rankingu poniżej{dirty ? ' (niezapisane zmiany zostaną najpierw zapisane)' : ''}.
            <strong> Po oddaniu głosu nie można go edytować.</strong> Własna piosenka jest pomijana.
          </Notice>
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            Rozumiem, że głos jest ostateczny.
          </label>
          <button type="button" disabled={!confirmed || submitting} onClick={() => void submit()}
            className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2.5 text-sm font-bold text-rose-100 disabled:opacity-45">
            {submitting ? 'Oddawanie głosu...' : 'Oddaj głos z rankingu'}
          </button>
        </>
      )}
      <FeedbackNotice feedback={feedback} />
    </Card>
  );
}

/** Głos w preselekcji głosowanej w hubie — z rankingu kandydatów, według skali organizatora. */
function PreselectionVotePanel({ edition, preselection, name, dirty, persist, onVoted }: {
  edition: editions;
  preselection: SubmissionView;
  name: string;
  dirty: boolean;
  persist: () => Promise<boolean>;
  onVoted?: () => Promise<void>;
}) {
  const { user, profile } = useAuthAndProfile();
  const [myVotes, setMyVotes] = useState<preselection_votes[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const now = useNow(30000);

  const loadVote = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from('preselection_votes').select('*')
      .eq('submission_id', preselection.id).eq('voter_user_id', user.id).order('rank_position');
    setMyVotes(data ?? []);
  }, [preselection.id, user]);

  useLoad(loadVote);

  async function submit() {
    setSubmitting(true);
    setFeedback(null);
    try {
      await persist();
      const { error } = await supabase.rpc('submit_preselection_vote_from_ranking', { p_submission_id: preselection.id });
      if (error) throw error;
      setFeedback({ tone: 'success', text: 'Głos oddany i zamrożony.' });
      await Promise.all([loadVote(), onVoted?.()]);
    } catch (submitError) {
      setFeedback({ tone: 'danger', text: `Nie udało się oddać głosu: ${errorMessage(submitError)}` });
    } finally {
      setSubmitting(false);
      setConfirmed(false);
    }
  }

  if (!myVotes) return null;
  const closed = Boolean(preselection.preselection_closed_at);
  const open = preselectionVotingOpen(preselection, now);
  const closesAt = preselection.preselection_voting_closes_at;
  const status = open
    ? { icon: Clock3, text: closesAt ? `Głosowanie otwarte do ${formatDateTime(closesAt)} (${relativeTime(closesAt, now)})` : 'Głosowanie otwarte', tone: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-100' }
    : { icon: Lock, text: closed ? 'Preselekcje zamknięte' : 'Głosowanie zamknięte', tone: 'border-white/10 bg-white/5 text-slate-300' };
  const StatusIcon = status.icon;
  const songTitle = (submissionSongId: number) => preselection.candidates.find((song) => song.id === submissionSongId)?.title ?? 'Kandydat';

  return (
    <Card className="space-y-3">
      <SectionHeading icon={Vote} title={`Moje głosy — ${name}`} subtitle={`Skala punktów: ${(preselection.preselection_points ?? []).join(', ') || '—'}`}>
        <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${status.tone}`}>
          <StatusIcon className="h-3.5 w-3.5" /> {status.text}
        </span>
      </SectionHeading>
      {myVotes.length ? (
        <>
          <Notice tone="success">Głos oddany {formatDateTime(myVotes[0].created_at)} — jest zamrożony i nie można go zmienić.</Notice>
          <ol className="grid gap-1 text-xs text-slate-300 sm:grid-cols-2">
            {myVotes.map((vote) => (
              <li key={vote.id} className="flex justify-between gap-2 rounded-lg bg-white/5 px-2 py-1">
                <span className="truncate">{vote.rank_position}. {songTitle(vote.submission_song_id)}</span>
                <strong className="text-fuchsia-200">{vote.points}</strong>
              </li>
            ))}
          </ol>
        </>
      ) : !open ? (
        <Notice tone="info">{closed ? 'Brak Twojego głosu w tych preselekcjach.' : 'Głosowanie w tych preselekcjach nie jest obecnie otwarte.'}</Notice>
      ) : isBannedFor(profile, edition.edition_number) ? (
        <Notice tone="danger">Ban DSQ — nie możesz głosować w tej edycji.</Notice>
      ) : (
        <>
          <Notice tone="warning">
            Głos zostanie oddany na podstawie Twojego rankingu poniżej{dirty ? ' (niezapisane zmiany zostaną najpierw zapisane)' : ''}.
            <strong> Po oddaniu głosu nie można go edytować.</strong>
          </Notice>
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            Rozumiem, że głos jest ostateczny.
          </label>
          <button type="button" disabled={!confirmed || submitting} onClick={() => void submit()}
            className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2.5 text-sm font-bold text-rose-100 disabled:opacity-45">
            {submitting ? 'Oddawanie głosu...' : 'Oddaj głos z rankingu'}
          </button>
        </>
      )}
      <FeedbackNotice feedback={feedback} />
    </Card>
  );
}
