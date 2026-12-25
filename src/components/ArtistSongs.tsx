import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { isMainStart } from '../lib/artists';
import { compareMoments, contestMoment, preselectionMoment, type Moment, type PreselectionView, type SongAppearance, type SongGroup } from '../lib/artistSongs';
import { entryOutcome } from '../lib/data';
import { editionPath } from '../lib/editionStage';
import { editionName, SONG_ROLE_LABELS } from '../lib/format';
import { EditionLink, ParticipantBadge, SongCredit } from './links';

type Row = { key: string; moment: Moment; where: ReactNode; who: ReactNode; result: { label: string; className: string }; hint?: string };

const whereClass = 'font-bold text-white';
const badgeClass = 'text-slate-300';

function contestRow(item: SongAppearance, winnerIds: Set<number> | null): Row[] {
  const { view, edition, song } = item;
  if (!view) return [];
  const main = isMainStart(item);
  // Kandydat, który nie wystartował w edycji: jego wynik pokazują same preselekcje.
  if (!main && song.song_role === 'preselection_candidate' && item.preselections.length) return [];
  return [{
    key: `entry-${song.id}`,
    moment: contestMoment(item),
    where: <EditionLink editionId={view.edition_id} className={whereClass}>{edition ? editionName(edition.edition_number) : 'Edycja'}</EditionLink>,
    who: <ParticipantBadge userId={view.user_id} country={view.country} countryId={view.country_id} displayName={view.displayName} flagClass="h-3 w-4" className={badgeClass} />,
    result: main
      ? entryOutcome(view, winnerIds?.has(view.id) ?? false)
      : { label: SONG_ROLE_LABELS[song.song_role], className: 'bg-white/10 text-slate-400' },
    hint: main ? undefined : 'Nie liczy się do limitu startów',
  }];
}

function preselectionRow(pres: PreselectionView): Row {
  return {
    key: `pres-${pres.submissionId}`,
    moment: preselectionMoment(pres),
    where: (
      <Link to={editionPath(pres.editionId, 'preselections', pres.submissionId)} className="text-violet-200 decoration-violet-400/50 underline-offset-2 hover:underline">
        <span className={whereClass}>{pres.edition ? editionName(pres.edition.edition_number) : 'Edycja'}</span> – {pres.name ?? 'preselekcje'}
      </Link>
    ),
    who: <ParticipantBadge userId={pres.userId} country={pres.country} countryId={pres.countryId} displayName={pres.owner} flagClass="h-3 w-4" className={badgeClass} />,
    result: pres.place === 1
      ? { label: 'Zwycięzca', className: 'bg-violet-500/25 text-violet-100 ring-1 ring-violet-300/40' }
      : { label: pres.place ? `${pres.place}. miejsce` : 'Kandydat', className: 'bg-white/10 text-slate-300' },
    hint: 'Wynik preselekcji. Nie liczy się do limitu startów',
  };
}

/**
 * Kafelek piosenki: wykonawcy i tytuł, a obok lista wszystkich wystąpień (gdzie, kto, wynik).
 * Piosenki, które wystartowały w edycji (nie tylko w preselekcjach), mają wyróżnione tło.
 */
export function ArtistSongCard({ group, winnerIds }: { group: SongGroup; winnerIds: Set<number> | null }) {
  const presById = new Map(group.items.flatMap((item) => item.preselections).map((pres) => [pres.submissionId, pres]));
  const rows = [
    ...group.items.flatMap((item) => contestRow(item, winnerIds)),
    ...Array.from(presById.values(), preselectionRow),
  ].sort((a, b) => compareMoments(a.moment, b.moment));
  const started = group.items.some(isMainStart);

  return (
    <div className={`grid gap-x-5 gap-y-2.5 rounded-xl border px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-center ${started ? 'border-cyan-400/30 bg-cyan-500/[0.09]' : 'border-white/10 bg-white/[0.03]'}`}>
      <SongCredit songId={group.song.id} title={group.song.title} artists={group.artists} className="min-w-0 break-words text-sm text-slate-100" flags={false} />
      <ul className="min-w-0 divide-y divide-white/5 border-t border-white/10 pt-1.5 md:border-l md:border-t-0 md:pl-4 md:pt-0" aria-label="Wystąpienia">
        {rows.map((row) => (
          <li key={row.key} className="flex items-center gap-3 py-1.5 text-xs">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="min-w-0 break-words">{row.where}</span>
              {row.who}
            </div>
            <span title={row.hint} className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${row.result.className}`}>{row.result.label}</span>
          </li>
        ))}
        {!rows.length && <li className="py-1.5 text-xs text-slate-500">Brak wystąpień.</li>}
      </ul>
    </div>
  );
}
