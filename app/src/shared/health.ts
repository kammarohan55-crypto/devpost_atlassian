// Decision health: conflicts are feedback on the decision itself. Many exceptions mean
// the decision may be out of date; many false alarms mean its watch terms are too broad.

import type { Decision } from './types';

export type HealthKind = 'exceptions' | 'false-alarms' | 'friction' | 'review-due';

export interface HealthSignal {
  kind: HealthKind;
  text: string;
}

export const EXCEPTIONS_TO_REVISIT = 2;
export const FALSE_ALARMS_TO_TUNE = 2;
export const FLAGS_FOR_FRICTION = 4;

/** Reasons an Active decision needs attention, most important first. `today` is YYYY-MM-DD. */
export function healthSignals(decision: Decision, today: string): HealthSignal[] {
  if (decision.status !== 'Active') return [];
  const { flagged, acknowledged, dismissed } = decision.stats;
  const signals: HealthSignal[] = [];
  if (acknowledged >= EXCEPTIONS_TO_REVISIT) {
    signals.push({ kind: 'exceptions', text: `Teams accepted ${acknowledged} exceptions. Is it still the right call?` });
  }
  if (decision.reviewBy && decision.reviewBy <= today) {
    signals.push({ kind: 'review-due', text: `Its review date (${decision.reviewBy}) has passed.` });
  }
  if (dismissed >= FALSE_ALARMS_TO_TUNE) {
    signals.push({ kind: 'false-alarms', text: `${dismissed} false alarms. Tighten its watch terms?` });
  }
  if (flagged >= FLAGS_FOR_FRICTION && acknowledged < EXCEPTIONS_TO_REVISIT) {
    signals.push({ kind: 'friction', text: `Flagged on ${flagged} work items. Teams keep running into it.` });
  }
  return signals;
}

/** Active decisions with at least one signal, the ones with the most signals first. */
export function needingAttention(decisions: Decision[], today: string): { decision: Decision; signals: HealthSignal[] }[] {
  return decisions
    .map((decision) => ({ decision, signals: healthSignals(decision, today) }))
    .filter((entry) => entry.signals.length > 0)
    .sort((a, b) => b.signals.length - a.signals.length);
}
