import { useCallback, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from './useLoad';
import { loadCountries, loadProfileNames } from '../lib/data';
import { computePreselectionStandings, type PreselectionStandings } from '../lib/preselection';
import type { SubmissionView } from '../lib/submissions';
import type { countries, preselection_votes } from '../types/database';

/** Ładuje głosy preselekcji i dane głosujących, liczy wyniki. */
export function usePreselectionStandings(submission: SubmissionView) {
  const [standings, setStandings] = useState<PreselectionStandings | null>(null);
  const [votes, setVotes] = useState<preselection_votes[]>([]);

  const load = useCallback(async () => {
    const { data } = await supabase.from('preselection_votes').select('*').eq('submission_id', submission.id);
    const rows = data ?? [];
    const voterIds = [...new Set(rows.map((vote) => vote.voter_user_id))];
    const profiles = voterIds.length ? await loadProfileNames(voterIds) : new Map<string, { display_name: string; country_id: number | null }>();
    const countryIdOf = (userId: string) => rows.find((vote) => vote.voter_user_id === userId && vote.voter_country_id != null)?.voter_country_id
      ?? profiles.get(userId)?.country_id ?? null;
    const countryIds = voterIds.map(countryIdOf).filter((id): id is number => id != null);
    const countryMap = countryIds.length ? await loadCountries(countryIds) : new Map<number, countries>();
    const info = new Map(voterIds.map((userId) => [userId, {
      displayName: profiles.get(userId)?.display_name ?? null,
      country: countryMap.get(countryIdOf(userId) ?? -1) ?? null,
    }]));
    setVotes(rows);
    setStandings(computePreselectionStandings(submission, rows, info));
  }, [submission]);

  useLoad(load);
  return { standings, votes, reload: load };
}
