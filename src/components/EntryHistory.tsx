import { Link } from 'react-router-dom';
import { entryArtistRefs, entryOutcome, type EntryView } from '../lib/data';
import { editionName, SELECTION_LABELS } from '../lib/format';
import type { editions } from '../types/database';
import { EditionLink, ParticipantBadge, SongCredit } from './links';

/**
 * Lista zgłoszeń (historia uczestnika / kraju). Każdy element — edycja,
 * artyści, piosenka, kraj — prowadzi do swojej podstrony.
 */
export function EntryHistory({ entries, editionMap, winnerEntryIds, showParticipant = false, manageLinks = false, emptyText = 'Brak zgłoszeń.' }: {
  entries: EntryView[];
  editionMap: Map<number, editions>;
  /** Wpisy, które wygrały edycję (etykieta „Zwycięzca”). */
  winnerEntryIds?: Set<number>;
  showParticipant?: boolean;
  manageLinks?: boolean;
  emptyText?: string;
}) {
  const sorted = [...entries].sort((a, b) => (editionMap.get(b.edition_id)?.edition_number ?? 0) - (editionMap.get(a.edition_id)?.edition_number ?? 0));
  if (!sorted.length) return <p className="text-sm text-slate-400">{emptyText}</p>;
  return (
    <div className="space-y-2">
      {sorted.map((entry) => {
        const edition = editionMap.get(entry.edition_id);
        const outcome = entryOutcome(entry, winnerEntryIds?.has(entry.id) ?? false);
        return (
          <div key={entry.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
            <EditionLink editionId={entry.edition_id} className="w-20 shrink-0 text-sm font-bold text-white">{edition ? editionName(edition.edition_number) : '—'}</EditionLink>
            <div className="min-w-0 flex-1">
              <SongCredit songId={entry.song?.id} title={entry.song?.title} artists={entryArtistRefs(entry)} className="block truncate text-sm text-slate-100" />
              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                {showParticipant && <ParticipantBadge userId={entry.user_id} country={entry.country} countryId={entry.country_id} displayName={entry.displayName} flagClass="h-3 w-4" />}
                <span>{SELECTION_LABELS[entry.selection_type]}</span>
                {(entry.is_dsq || entry.is_dnf) && entry.dsq_reason && <span className="truncate">• {entry.dsq_reason}</span>}
              </div>
            </div>
            <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${outcome.className}`}>{outcome.label}</span>
            {manageLinks && <Link to={`/editions/${entry.edition_id}?tab=manage`} className="shrink-0 text-xs text-fuchsia-300 hover:text-fuchsia-100">Zarządzaj</Link>}
          </div>
        );
      })}
    </div>
  );
}
