// What happened to work items after the register changed. The backend counts,
// the register page says it in a sentence or two.

export interface RecheckCursor {
  citing: string[];
  mentioning: string[];
  token?: string;
}

export interface RecheckSummary {
  /** Open conflicts with a decision that left Active or changed, checked again. */
  rechecked: number;
  /** Of those, how many no longer conflict. */
  cleared: number;
  /** Other open work items that now conflict with a decision that became Active or changed. */
  flagged: number;
  /** The decisions those work items now conflict with. */
  flaggedIds: string[];
  failed: number;
  searchFailed?: boolean;
  activityIncomplete?: boolean;
  next?: RecheckCursor;
  /** The decisions that left Active or changed. The resolver adds them for the message. */
  decisionIds?: string[];
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Sentences about the work items rechecked after the register changed, or ''. */
export function recheckText(recheck: RecheckSummary | null | undefined, subject?: string): string {
  if (!recheck) return '';
  const rechecked = recheck.rechecked ?? 0;
  const cleared = recheck.cleared ?? 0;
  const flagged = recheck.flagged ?? 0;
  const failed = recheck.failed ?? 0;
  let text = '';
  if (rechecked > 0) {
    const against = subject ?? (recheck.decisionIds && recheck.decisionIds.length > 0 ? recheck.decisionIds.join(', ') : 'it');
    const outcome =
      cleared > 0
        ? `${cleared} no longer conflict${cleared === 1 ? 's' : ''}`
        : rechecked === 1
          ? 'it still conflicts'
          : 'they still conflict';
    text += ` Rechecked ${plural(rechecked, 'work item')} flagged against ${against}: ${outcome}.`;
  }
  if (flagged > 0) {
    const ids = recheck.flaggedIds && recheck.flaggedIds.length > 0 ? recheck.flaggedIds.join(', ') : 'it';
    const one = flagged === 1;
    text += ` ${plural(flagged, 'open work item')} already contradict${one ? 's' : ''} ${ids} and ${one ? 'is' : 'are'} now flagged.`;
  }
  if (failed > 0) text += ` ${plural(failed, 'work item')} could not be checked.`;
  if (recheck.activityIncomplete) text += ' Some activity could not be recorded.';
  if (recheck.searchFailed) text += ' Jira search failed. Retry the search to check remaining work.';
  else if (recheck.next) text += ' More work may remain. Continue to check the next batch.';
  return text;
}
