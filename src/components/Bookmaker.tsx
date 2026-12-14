import { useCallback, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { entryArtistRefs, entryLabel, fetchEditionEntries, type EntryView } from '../lib/data';
import { ParticipantLink, SongCredit } from './links';
import { errorMessage, MARKET_LABELS } from '../lib/format';
import { inputClass } from '../lib/styles';
import { Card, Flag, FeedbackNotice, Loading, Notice, type Feedback } from './ui';
import type { bookmaker_market_type_enum, bookmaker_odds, editions, published_odds } from '../types/database';

const MARKETS: bookmaker_market_type_enum[] = ['to_qualify_final', 'to_win_edition'];
const keyOf = (market: bookmaker_market_type_enum, entryId: number) => `${market}:${entryId}`;

export function Bookmaker({ edition }: { edition: editions }) {
  const { user } = useAuthAndProfile();
  const [entries, setEntries] = useState<EntryView[] | null>(null);
  const [odds, setOdds] = useState<Map<string, bookmaker_odds>>(new Map());
  const [values, setValues] = useState<Record<string, string>>({});
  const [published, setPublished] = useState<published_odds[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const open = edition.bookmaker_open && !edition.bookmaker_published;

  const load = useCallback(async () => {
    try {
      setEntries(await fetchEditionEntries(edition.id, ['accepted']));
      if (edition.bookmaker_published) {
        const { data, error } = await supabase.rpc('get_published_odds', { p_edition_id: edition.id });
        if (error) throw error;
        setPublished(data ?? []);
      }
      if (user) {
        const { data } = await supabase.from('bookmaker_odds').select('*').eq('edition_id', edition.id).eq('voter_user_id', user.id);
        const map = new Map((data ?? []).map((row) => [keyOf(row.market_type, row.entry_id), row]));
        setOdds(map);
        setValues(Object.fromEntries(Array.from(map.entries()).map(([key, row]) => [key, String(row.probability_pct)])));
      }
    } catch (loadError) {
      setFeedback({ tone: 'danger', text: errorMessage(loadError) });
      setEntries([]);
    }
  }, [edition.bookmaker_published, edition.id, user]);

  useLoad(load);

  async function save(market: bookmaker_market_type_enum, entryId: number) {
    if (!user || !open) return;
    const key = keyOf(market, entryId);
    const raw = values[key] ?? '';
    const previous = odds.get(key);
    if (raw === '' && !previous) return;
    const probability = Math.max(0, Math.min(100, Number(raw) || 0));
    if (previous && previous.probability_pct === probability) return;
    const { data, error } = await supabase.from('bookmaker_odds').upsert({
      edition_id: edition.id,
      market_type: market,
      voter_user_id: user.id,
      entry_id: entryId,
      probability_pct: probability,
      is_locked: false,
    }, { onConflict: 'edition_id,market_type,voter_user_id,entry_id' }).select('*').single();
    if (error || !data) {
      setFeedback({ tone: 'danger', text: error?.message ?? 'Nie zapisano typu.' });
      return;
    }
    setOdds((current) => new Map(current).set(key, data));
    setValues((current) => ({ ...current, [key]: String(probability) }));
    setFeedback({ tone: 'success', text: 'Typ zapisany.' });
  }

  if (!entries) return <Loading label="Wczytywanie bukmacherki..." />;

  if (edition.bookmaker_published) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        {MARKETS.map((market) => {
          const rows = published.filter((row) => row.market_type === market).sort((a, b) => b.avg_probability_pct - a.avg_probability_pct);
          return (
            <Card key={market}>
              <h2 className="font-bold text-white">{MARKET_LABELS[market]}</h2>
              <div className="mt-3 space-y-1.5">
                {rows.map((row, index) => {
                  const entry = entries.find((item) => item.id === row.entry_id);
                  return (
                  <div key={row.entry_id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                    <span className="w-6 text-right text-xs text-slate-400">{index + 1}.</span>
                    <Flag country={entry?.country} className="h-5 w-7" />
                    <span className="flex-1 truncate text-sm text-white">{entry ? <ParticipantLink userId={entry.user_id} countryId={entry.country_id}>{entryLabel(entry)}</ParticipantLink> : '—'}</span>
                    <div className="hidden h-2 w-24 overflow-hidden rounded-full bg-white/10 sm:block">
                      <div className="h-full bg-gradient-to-r from-fuchsia-500 to-cyan-400" style={{ width: `${Math.min(100, row.avg_probability_pct)}%` }} />
                    </div>
                    <span className="w-16 text-right text-sm font-bold text-cyan-200">{Number(row.avg_probability_pct).toFixed(1)}%</span>
                    <span className="hidden w-14 text-right text-[11px] text-slate-500 sm:inline">{row.votes_count} typ.</span>
                  </div>
                  );
                })}
                {!rows.length && <p className="text-sm text-slate-400">Brak notowań.</p>}
              </div>
            </Card>
          );
        })}
      </div>
    );
  }

  if (!open) return <Card><p className="text-sm text-slate-400">Bukmacherka jest zamknięta — notowania zostaną opublikowane po zakończeniu głosowania.</p></Card>;

  const winSum = entries.reduce((sum, entry) => sum + (Number(values[keyOf('to_win_edition', entry.id)]) || 0), 0);

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-bold text-white">Bukmacherka</h2>
        <p className="text-xs text-slate-400">Wpisz szanse w procentach (0–100). Typy zapisują się po opuszczeniu pola i można je zmieniać do zamknięcia bukmacherki.</p>
      </div>
      {winSum > 0 && Math.abs(winSum - 100) > 0.5 && (
        <Notice tone="warning">Suma szans na zwycięstwo wynosi {winSum.toFixed(1)}% — zwykle powinna wynosić około 100%.</Notice>
      )}
      <FeedbackNotice feedback={feedback} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="border-b border-white/10 text-xs text-slate-400">
            <tr>
              <th className="px-2 py-2">Kraj / utwór</th>
              {MARKETS.map((market) => <th key={market} className="px-2 py-2 text-right">{MARKET_LABELS[market]} %</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="px-2 py-2">
                  <div className="flex items-center gap-2">
                    <Flag country={entry.country} className="h-5 w-7" />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white"><ParticipantLink userId={entry.user_id} countryId={entry.country_id}>{entryLabel(entry)}</ParticipantLink></div>
                      <SongCredit songId={entry.song?.id} title={entry.song?.title} artists={entryArtistRefs(entry)} className="block truncate text-[11px] text-slate-400" />
                    </div>
                  </div>
                </td>
                {MARKETS.map((market) => {
                  const key = keyOf(market, entry.id);
                  const notApplicable = market === 'to_qualify_final' && entry.is_host_entry;
                  const locked = odds.get(key)?.is_locked;
                  return (
                    <td key={market} className="px-2 py-2 text-right">
                      {notApplicable ? <span className="text-[11px] text-slate-500">host — w finale</span> : (
                        <input type="number" min="0" max="100" step="0.5" inputMode="decimal" value={values[key] ?? ''} disabled={locked}
                          onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                          onBlur={() => void save(market, entry.id)}
                          aria-label={`${MARKET_LABELS[market]} — ${entryLabel(entry)}`}
                          className={`w-24 text-right ${inputClass}`} />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
