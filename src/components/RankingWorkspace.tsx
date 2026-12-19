import { useCallback, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUp, ExternalLink, GripVertical, ImageDown, ListOrdered, Shuffle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { entryArtistRefs, entryArtists, entryLabel, fetchEditionEntries, isBannedFor, type EntryView } from '../lib/data';
import { BUCKET_LABELS, editionName, errorMessage, formatDateTime, secondsToTimestamp, youtubeAtTimestamp } from '../lib/format';
import { downloadBlob, fileSlug, renderRankingPng } from '../lib/pngExport';
import { buttonClass } from '../lib/styles';
import { MAX_SORTER_ITEMS, PairSorter, type SorterItem } from './PairSorter';
import { Card, Flag, FeedbackNotice, Loading, Notice, type Feedback } from './ui';
import type { editions, heat_point_rules, heats, ranking_scope_enum, vote_bucket_enum, vote_items, votes } from '../types/database';

type RankItem = { songId: number; entry: EntryView };

const OVERWRITE_WARNING = 'To nadpisze Twój aktualny ranking. Kontynuować?';

async function loadSavedOrder(userId: string, editionId: number, scope: ranking_scope_enum, heatId: number | null): Promise<number[]> {
  const { data: rankingRows } = await rankingQuery(userId, editionId, scope, heatId);
  if (!rankingRows?.[0]) return [];
  const { data: savedItems } = await supabase.from('user_ranking_items').select('*').eq('ranking_id', rankingRows[0].id).order('position');
  return (savedItems ?? []).map((item) => item.song_id);
}

function rankingQuery(userId: string, editionId: number, scope: ranking_scope_enum, heatId: number | null) {
  let query = supabase
    .from('user_rankings')
    .select('id')
    .eq('user_id', userId)
    .eq('edition_id', editionId)
    .eq('scope', scope);
  query = heatId ? query.eq('heat_id', heatId) : query.is('heat_id', null);
  return query.order('updated_at', { ascending: false }).limit(1);
}

/**
 * Ranking roboczy (edycja / heat / finał): drag-and-drop, przesuwanie
 * strzałkami, sorter parowy. Ranking można zmieniać zawsze — także po oddaniu
 * głosu, który pozostaje zamrożony. Dla heatu/finału zawiera panel głosowania.
 */
export function RankingWorkspace({ edition, scope, heat }: {
  edition: editions;
  scope: ranking_scope_enum;
  heat?: heats;
}) {
  const { user, profile } = useAuthAndProfile();
  const heatId = scope === 'edition' ? null : heat?.id ?? null;
  const [items, setItems] = useState<RankItem[] | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [dirty, setDirty] = useState(false);
  const [rules, setRules] = useState<heat_point_rules[]>([]);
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
      const entries = await fetchEditionEntries(edition.id, ['accepted']);
      const scoped = entries.filter((entry) => {
        if (scope === 'heat') return entry.heat_id === heat?.id && !entry.is_host_entry;
        if (scope === 'final') return entry.qualified_to_final || entry.is_host_entry;
        return true;
      }).sort((a, b) => (a.running_order ?? 999) - (b.running_order ?? 999) || entryLabel(a).localeCompare(entryLabel(b), 'pl'));
      const rankItems = scoped.filter((entry) => entry.song).map((entry) => ({ songId: entry.song!.id, entry }));
      setItems(rankItems);

      const [savedOrder, savedEditionOrder] = await Promise.all([
        loadSavedOrder(user.id, edition.id, scope, heatId),
        scope === 'edition' ? Promise.resolve([]) : loadSavedOrder(user.id, edition.id, 'edition', null),
      ]);
      setEditionOrder(savedEditionOrder);
      const known = new Set(rankItems.map((item) => item.songId));
      const kept = savedOrder.filter((id) => known.has(id));
      setOrder([...kept, ...rankItems.map((item) => item.songId).filter((id) => !kept.includes(id))]);
      setDirty(false);

      if (heatId) {
        const { data: ruleRows } = await supabase.from('heat_point_rules').select('*').eq('heat_id', heatId).order('rank_position');
        setRules(ruleRows ?? []);
      }
    } catch (loadError) {
      setFeedback({ tone: 'danger', text: errorMessage(loadError) });
      setItems([]);
    }
  }, [edition.id, heat?.id, heatId, scope, user]);

  useLoad(load);

  const byId = useMemo(() => new Map((items ?? []).map((item) => [item.songId, item])), [items]);
  const isOwn = useCallback((item: RankItem | undefined) => Boolean(item && item.entry.user_id === user?.id), [user?.id]);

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

  const persist = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    const { data: existing, error: findError } = await rankingQuery(user.id, edition.id, scope, heatId);
    if (findError) throw findError;
    let rankingId = existing?.[0]?.id;
    if (rankingId) {
      const { error } = await supabase.from('user_rankings').update({ updated_at: new Date().toISOString() }).eq('id', rankingId);
      if (error) throw error;
    } else {
      const { data, error } = await supabase.from('user_rankings')
        .insert({ user_id: user.id, edition_id: edition.id, scope, heat_id: heatId })
        .select('id').single();
      if (error || !data) throw error ?? new Error('Nie utworzono rankingu.');
      rankingId = data.id;
    }
    const { error: deleteError } = await supabase.from('user_ranking_items').delete().eq('ranking_id', rankingId);
    if (deleteError) throw deleteError;
    if (order.length) {
      const { error } = await supabase.from('user_ranking_items').insert(order.map((songId, index) => ({ ranking_id: rankingId!, song_id: songId, position: index + 1 })));
      if (error) throw error;
    }
    setDirty(false);
    return true;
  }, [edition.id, heatId, order, scope, user]);

  async function save() {
    setSaving(true);
    setFeedback(null);
    try {
      await persist();
      setFeedback({ tone: 'success', text: 'Ranking zapisany. Zmiany rankingu nie wpływają na już oddany głos.' });
    } catch (saveError) {
      setFeedback({ tone: 'danger', text: `Nie zapisano rankingu: ${errorMessage(saveError)}` });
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

  function toggleSorter() {
    if (!sorterOpen && !window.confirm(OVERWRITE_WARNING)) return;
    setSorterOpen((open) => !open);
  }

  async function exportPng(rankingTitle: string) {
    setExporting(true);
    try {
      const ranked = order.map((songId) => byId.get(songId)).filter((item): item is RankItem => Boolean(item));
      const blob = await renderRankingPng({
        title: rankingTitle,
        subtitle: `${editionName(edition.edition_number)}${heat && scope !== 'edition' ? ` · ${heat.name}` : ''} · ${ranked.length} piosenek`,
        author: profile?.display_name ?? null,
        items: ranked.map((item) => ({
          country: item.entry.country ?? null,
          countryName: item.entry.country?.name ?? '?',
          title: item.entry.song?.title ?? '?',
          artists: entryArtists(item.entry),
        })),
      });
      downloadBlob(blob, `${fileSlug('ranking', editionName(edition.edition_number), scope === 'edition' ? 'edycja' : heat?.name ?? scope)}.png`);
    } catch (exportError) {
      setFeedback({ tone: 'danger', text: `Nie udało się wyeksportować PNG: ${errorMessage(exportError)}` });
    } finally {
      setExporting(false);
    }
  }

  const title = scope === 'edition' ? 'Ranking całej edycji' : scope === 'final' ? `Ranking — ${heat?.name ?? 'Finał'}` : `Ranking — ${heat?.name}`;
  const sorterItems: SorterItem[] = order.map((songId) => {
    const item = byId.get(songId)!;
    return {
      id: String(songId),
      title: item.entry.song?.title ?? '?',
      subtitle: entryArtists(item.entry),
      country: item.entry.country,
      youtubeUrl: item.entry.song?.youtube_url ?? null,
      recapSec: item.entry.song?.recap_timestamp_sec ?? null,
      imageUrl: entryArtistRefs(item.entry).find((artist) => artist.imageUrl)?.imageUrl ?? null,
    };
  });

  return (
    <div className="space-y-4">
      {heat && scope !== 'edition' && (
        <VotePanel edition={edition} heat={heat} items={items} dirty={dirty} persist={persist} />
      )}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-white">{title}</h2>
            <p className="text-xs text-slate-400">Przeciągnij wiersze lub użyj strzałek. {rules.length > 0 && 'Obok widać punkty, które przydzieli Twój głos (własna piosenka jest pomijana).'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {scope !== 'edition' && (
              <button type="button" onClick={copyFromEditionRanking} disabled={!fromEditionCount} className={buttonClass.ghost}
                title={fromEditionCount ? 'Ułóż ten ranking w kolejności z Twojego rankingu całej edycji' : 'Najpierw ułóż i zapisz ranking całej edycji'}>
                <ListOrdered className="h-3.5 w-3.5" /> Przepisz z rankingu edycji
              </button>
            )}
            <button type="button" onClick={toggleSorter} disabled={order.length < 2 || order.length > MAX_SORTER_ITEMS}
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
              storageKey={`adsc-sorter:${user.id}:${edition.id}:${scope}:${heatId ?? 'edition'}`}
              onClose={() => setSorterOpen(false)}
              onApply={(ids) => {
                setOrder(ids.map(Number));
                setDirty(true);
                setSorterOpen(false);
                setFeedback({ tone: 'info', text: 'Wynik sortera przeniesiony do rankingu — zapisz ranking.' });
              }}
            />
          </div>
        )}

        <FeedbackNotice feedback={feedback} className="mt-3" />

        <ol className="mt-4 space-y-1.5">
          {order.map((songId, index) => {
            const item = byId.get(songId);
            if (!item) return null;
            const own = isOwn(item);
            const song = item.entry.song;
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
                <Flag country={item.entry.country} className="h-5 w-7" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-white">{song?.title}</div>
                  <div className="truncate text-[11px] text-slate-400">
                    {entryArtists(item.entry)} • {entryLabel(item.entry)}{own && <span className="ml-1 font-bold text-amber-300">(Twój kraj)</span>}
                  </div>
                </div>
                {pointsPreview.has(songId) && <span className="shrink-0 rounded-lg bg-fuchsia-500/15 px-2 py-1 text-xs font-black text-fuchsia-200">{pointsPreview.get(songId)} pkt</span>}
                {song?.youtube_url && (
                  <a href={youtubeAtTimestamp(song.youtube_url, song.recap_timestamp_sec)} target="_blank" rel="noreferrer"
                    className="hidden shrink-0 items-center gap-1 text-[11px] text-cyan-300 hover:underline sm:inline-flex" title="YouTube (recap)">
                    <ExternalLink className="h-3 w-3" />{secondsToTimestamp(song.recap_timestamp_sec)}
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
    const competing = items.some((item) => item.entry.user_id === user?.id);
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
  const songName = (songId: number) => {
    const item = items.find((candidate) => candidate.entry.songs.some((song) => song.id === songId));
    return item ? `${entryLabel(item.entry)} — ${item.entry.songs.find((song) => song.id === songId)?.title ?? ''}` : 'Utwór spoza listy';
  };

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-white">Głosowanie — {heat.name}</h2>
        <span className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-300">Twoja rola: {BUCKET_LABELS[bucket]}</span>
      </div>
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
