import { useMemo } from 'react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { EditionResults } from './EditionResults';
import { RankingWorkspace } from './RankingWorkspace';
import type { editions, heats } from '../types/database';

/**
 * Jedna jednostka konkursu (heat albo finał) w trzech sekcjach:
 * szczegółowe wyniki (po publikacji; admin widzi je na żywo), moje głosy
 * (status i termin głosowania) i mój ranking.
 */
export function HeatStage({ edition, heat }: { edition: editions; heat: heats }) {
  const { profile } = useAuthAndProfile();
  const published = heat.results_published || edition.status === 'results_published';
  const showResults = published || can.seeLiveVotes(profile?.role);
  // Stała referencja — EditionResults wczytuje dane przy zmianie listy heatów.
  const resultHeats = useMemo(() => [heat], [heat]);

  return (
    <div className="space-y-4">
      {showResults && <EditionResults edition={edition} heats={resultHeats} />}
      <RankingWorkspace key={heat.id} edition={edition} scope={heat.is_final ? 'final' : 'heat'} heat={heat} />
    </div>
  );
}
