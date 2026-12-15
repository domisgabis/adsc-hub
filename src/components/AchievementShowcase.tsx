import { Award, Trophy } from 'lucide-react';
import { editionName } from '../lib/format';
import { Card } from './ui';
import { EditionLink } from './links';

/** Pojedyncze osiągnięcie w gablocie (np. zwycięstwo edycji, nagroda specjalna). */
export interface Achievement {
  id: string;
  title: string;
  description?: string;
  editionId?: number;
  editionNumber?: number;
  /** `gold` — najważniejsze (zwycięstwo edycji), `special` — nagrody specjalne. */
  tier?: 'gold' | 'special';
}

const TIER_STYLES = {
  gold: { box: 'border-amber-300/35 bg-gradient-to-br from-amber-400/20 via-yellow-300/10 to-transparent', icon: 'text-amber-300', Icon: Trophy },
  special: { box: 'border-fuchsia-400/30 bg-gradient-to-br from-fuchsia-500/15 via-violet-500/10 to-transparent', icon: 'text-fuchsia-300', Icon: Award },
} as const;

/**
 * Gablota osiągnięć kraju. Na razie tylko prezentacja — skąd biorą się
 * osiągnięcia, zostanie ustalone później.
 */
export function AchievementShowcase({ achievements }: { achievements: Achievement[] }) {
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold text-white"><Trophy className="h-4 w-4 text-amber-300" /> Gablota osiągnięć</h2>
        {achievements.length > 0 && <span className="text-xs text-slate-400">{achievements.length}</span>}
      </div>
      {achievements.length ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {achievements.map((achievement) => {
            const style = TIER_STYLES[achievement.tier ?? 'special'];
            return (
              <div key={achievement.id} className={`flex items-start gap-3 rounded-xl border p-3 ${style.box}`}>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-black/25">
                  <style.Icon className={`h-6 w-6 ${style.icon}`} />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-white">{achievement.title}</div>
                  {achievement.description && <div className="text-xs text-slate-300">{achievement.description}</div>}
                  {achievement.editionId != null && (
                    <EditionLink editionId={achievement.editionId} className="mt-1 inline-block text-[11px] font-bold text-cyan-300 hover:underline">
                      {editionName(achievement.editionNumber ?? achievement.editionId)}
                    </EditionLink>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.03] px-4 py-8 text-center">
          <Trophy className="h-8 w-8 text-slate-600" />
          <p className="text-sm font-semibold text-slate-300">Gablota jest jeszcze pusta</p>
          <p className="max-w-md text-xs text-slate-500">Tu pojawią się osiągnięcia kraju, np. zwycięstwa edycji i nagrody specjalne.</p>
        </div>
      )}
    </Card>
  );
}
