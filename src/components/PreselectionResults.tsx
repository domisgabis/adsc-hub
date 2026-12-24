import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImageDown, Trophy } from 'lucide-react';
import { editionName, errorMessage } from '../lib/format';
import { formatPointsScale, preselectionTitle, type PreselectionRow, type PreselectionStandings, type PreselectionVoter } from '../lib/preselection';
import { songArtistsText, type SubmissionView } from '../lib/submissions';
import { downloadBlob, fileSlug, renderMatrixPng } from '../lib/pngExport';
import { buttonClass } from '../lib/styles';
import { Card, Flag, Loading, Notice, SectionHeading } from './ui';
import { ArtistLinks, SongLink } from './links';
import type { editions } from '../types/database';

/** Nieprzezroczyste, bo pod przyklejonymi komórkami macierzy przewijają się punkty. */
const WINNER_BG = 'bg-[#0f293a]';

type CellTip = { x: number; y: number; row: PreselectionRow; voter: PreselectionVoter; value: number };

/**
 * Macierz punktów preselekcji głosowanej w hubie: kolumny — głosujący,
 * wiersze — kandydaci. Widoczna po zamknięciu; organizator i admin widzą ją
 * na bieżąco.
 */
export function PreselectionResults({ edition, submission, standings }: {
  edition: editions;
  submission: SubmissionView;
  standings: PreselectionStandings | null;
}) {
  const [tip, setTip] = useState<CellTip | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const closed = Boolean(submission.preselection_closed_at);
  const hub = submission.preselection_mode === 'hub';
  const name = preselectionTitle(submission);

  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, [tip]);

  if (!standings) return <Loading label="Wczytywanie wyników..." />;
  const { voters, rows } = standings;
  const maxPoints = Math.max(0, ...(submission.preselection_points ?? []));
  const footnote = !hub
    ? 'Preselekcje przeprowadzone poza hubem — miejsca i punkty podał organizator.'
    : `Skala: ${formatPointsScale(submission.preselection_points)} pkt. Remisy rozstrzyga liczba głosów na 1. miejscu, potem na 2. itd.`
      + (closed ? '' : ' Wyniki na żywo — widzą je tylko organizator preselekcji i organizatorzy huba.');

  async function exportPng() {
    setExporting(true);
    setExportError(null);
    try {
      const blob = await renderMatrixPng({
        title: `${editionName(edition.edition_number)} — ${name}`,
        subtitle: `Preselekcje — ${submission.country?.name ?? ''}${hub ? ` · głosujących: ${voters.length}` : ' · poza hubem'}`,
        columns: voters.map((voter) => ({ label: voter.label, country: voter.country })),
        trailing: [{ label: 'SUMA', strong: true }],
        rows: rows.map((row) => ({
          rank: row.place || null,
          country: null,
          name: row.song.title,
          nick: null,
          song: songArtistsText(row.song),
          badges: [],
          tone: closed && row.place === 1 ? 'qualified' : null,
          cells: voters.map((voter) => ({ value: row.cells.get(voter.userId) || null, zeroed: false })),
          trailing: [String(row.total)],
        })),
        footnote,
      });
      downloadBlob(blob, `${fileSlug(editionName(edition.edition_number), name, 'macierz')}.png`);
    } catch (error) {
      setExportError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Card className="overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeading icon={Trophy} title={`Szczegółowe wyniki — ${name}`}
          subtitle={hub ? <>{closed ? 'Macierz punktów' : 'Wyniki na żywo'} • głosujących: {voters.length}</> : 'Wyniki spoza huba'} />
        <button type="button" onClick={() => void exportPng()} disabled={exporting || !rows.length || (hub && !voters.length)} className={buttonClass.ghost} title="Pobierz macierz jako obraz PNG">
          <ImageDown className="h-3.5 w-3.5" /> {exporting ? 'Generowanie...' : 'PNG'}
        </button>
      </div>
      {exportError && <Notice tone="danger" className="mt-3">Nie udało się wyeksportować PNG: {exportError}</Notice>}
      {!hub ? <ExternalResults rows={rows} closed={closed} /> : voters.length ? (
        <table className="mt-3 w-full min-w-[480px] border-separate border-spacing-0 text-left text-xs">
          <thead className="text-slate-400">
            <tr>
              <th className="sticky left-0 z-10 w-8 min-w-8 bg-[#0f1530] px-2 py-2">#</th>
              <th className="sticky left-8 z-10 w-[1%] bg-[#0f1530] px-2 py-2">Utwór</th>
              {voters.map((voter) => (
                <th key={voter.userId} className="min-w-7 px-0.5 py-2 text-center" title={[voter.displayName, voter.country?.name].filter(Boolean).join(' — ')}>
                  <div className="flex flex-col items-center gap-1">
                    {voter.country && <Flag country={voter.country} className="h-3.5 w-5" />}
                    <span>{voter.label}</span>
                  </div>
                </th>
              ))}
              <th className="w-[1%] px-1.5 py-2 text-right">SUMA</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const winner = closed && row.place === 1;
              const cellBg = winner ? WINNER_BG : '';
              const stickyBg = winner ? WINNER_BG : 'bg-[#0f1530]';
              return (
                <tr key={row.song.id}>
                  <td className={`sticky left-0 w-8 min-w-8 border-t border-white/5 px-2 py-2 font-bold text-slate-300 ${stickyBg}`}>{row.place || '—'}</td>
                  <td className={`sticky left-8 border-t border-white/5 px-2 py-2 ${stickyBg}`}>
                    <SongCell row={row} winner={winner} className="w-[220px]" />
                  </td>
                  {voters.map((voter) => {
                    const value = row.cells.get(voter.userId);
                    const shown = value ? value : null;
                    const active = tip?.row.song.id === row.song.id && tip.voter.userId === voter.userId;
                    return (
                      <td key={voter.userId}
                        onMouseEnter={shown == null ? undefined : (event) => {
                          const rect = event.currentTarget.getBoundingClientRect();
                          setTip({ x: rect.left + rect.width / 2, y: rect.top, row, voter, value: shown });
                        }}
                        onMouseLeave={shown == null ? undefined : () => setTip(null)}
                        className={`border-t border-white/5 px-0.5 py-2 text-center tabular-nums ${active ? 'bg-cyan-500/20' : cellBg} ${shown === maxPoints ? 'font-black text-amber-200' : 'text-slate-200'}`}>
                        {shown ?? ''}
                      </td>
                    );
                  })}
                  <td className={`border-t border-white/5 px-1.5 py-2 text-right text-sm font-black tabular-nums text-white ${cellBg}`}>{row.total}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="mt-3 text-sm text-slate-400">Nikt jeszcze nie zagłosował.</p>
      )}
      <p className="mt-3 text-[11px] text-slate-500">{footnote}</p>
      {tip && <CellTooltip tip={tip} />}
    </Card>
  );
}

function SongCell({ row, winner, className = '' }: { row: PreselectionRow; winner: boolean; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="flex items-center gap-1.5">
        {row.song.song_id
          ? <SongLink songId={row.song.song_id} className="min-w-0 truncate font-semibold text-white">{row.song.title}</SongLink>
          : <span className="min-w-0 truncate font-semibold text-white">{row.song.title}</span>}
        {winner && <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-label="Zwycięzca" />}
      </div>
      <ArtistLinks artists={row.song.artists} fallback="Nieznany wykonawca" flags={false} className="block truncate text-[11px] text-slate-400" />
    </div>
  );
}

/** Preselekcje spoza huba nie mają głosów, więc zamiast macierzy jest zwykła lista: miejsce, utwór, punkty. */
function ExternalResults({ rows, closed }: { rows: PreselectionRow[]; closed: boolean }) {
  return (
    <ol className="mt-4 space-y-1.5">
      {rows.map((row) => {
        const winner = closed && row.place === 1;
        return (
          <li key={row.song.id} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm ${winner ? `border-emerald-400/35 ${WINNER_BG}` : 'border-white/5 bg-white/[0.03]'}`}>
            <span className={`w-7 shrink-0 text-center font-extrabold tabular-nums ${winner ? 'text-emerald-200' : 'text-slate-400'}`}>{row.place || '—'}</span>
            <SongCell row={row} winner={winner} className="flex-1" />
            {row.song.preselection_points != null && (
              <span className="shrink-0 text-right font-black tabular-nums text-white">{row.song.preselection_points} <span className="text-xs font-normal text-slate-400">pkt</span></span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CellTooltip({ tip }: { tip: CellTip }) {
  const { row, voter, value } = tip;
  // Portal do <body>: .adsc-card ma backdrop-filter, który psuje position: fixed wewnątrz karty.
  return createPortal(
    <div role="tooltip" className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full pb-2" style={{ left: tip.x, top: tip.y }}>
      <div className="flex items-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-[#0b1026] px-3 py-2 text-xs text-slate-200 shadow-xl shadow-black/40">
        {voter.country && <Flag country={voter.country} className="h-4 w-6" />}
        <span className="font-semibold">{voter.displayName ?? voter.label}</span>
        <span className="text-slate-500">→</span>
        <span className="font-semibold">{row.song.title}</span>
        <span className="ml-1 font-black text-white">{value} pkt</span>
      </div>
    </div>,
    document.body,
  );
}
