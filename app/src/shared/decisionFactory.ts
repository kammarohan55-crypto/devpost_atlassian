// Builds and upgrades decision records. Pure functions, so they are easy to test.

import type { Decision, DecisionEvent, DecisionOrigin, DecisionStatus } from './types';
import type { DecisionDraft } from './decisionInput';
import type { SampleDecision } from './sampleData';

const MAX_HISTORY = 25;

export function newDecision(input: {
  id: string;
  draft: DecisionDraft;
  status: DecisionStatus;
  origin: DecisionOrigin;
  accountId: string | null;
  now: Date;
  sample?: boolean;
  supersededById?: string | null;
}): Decision {
  const at = input.now.toISOString();
  return {
    id: input.id,
    ...input.draft,
    status: input.status,
    ownerAccountId: input.accountId,
    supersededById: input.supersededById ?? null,
    origin: input.origin,
    sample: input.sample ?? false,
    createdByAccountId: input.accountId,
    createdAt: at,
    updatedAt: at,
    stats: { flagged: 0, acknowledged: 0, dismissed: 0 },
    history: [{ at, type: input.status === 'Proposed' ? 'proposed' : 'created', by: input.accountId }],
  };
}

export function sampleToDecision(sample: SampleDecision, accountId: string | null, now: Date): Decision {
  const { id, status, origin, supersededById, ...draft } = sample;
  return newDecision({ id, draft, status, origin, accountId, now, sample: true, supersededById });
}

/** Returns a copy with the event added to the front of the capped history. */
export function withEvent(decision: Decision, event: DecisionEvent): Decision {
  return { ...decision, history: [event, ...decision.history].slice(0, MAX_HISTORY) };
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Fills defaults for records written by older versions of the app. */
export function upgradeDecision(raw: unknown): Decision | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.id !== 'string' || typeof d.title !== 'string') return null;
  const status = ['Proposed', 'Active', 'Superseded', 'Revoked'].includes(String(d.status))
    ? (d.status as DecisionStatus)
    : 'Proposed';
  const stats = (d.stats ?? {}) as Record<string, unknown>;
  return {
    id: d.id,
    title: d.title,
    statement: typeof d.statement === 'string' ? d.statement : '',
    rationale: typeof d.rationale === 'string' ? d.rationale : '',
    rejectedAlternatives: strings(d.rejectedAlternatives),
    watchTerms: strings(d.watchTerms),
    tags: strings(d.tags),
    status,
    ownerAccountId: str(d.ownerAccountId),
    decidedOn: str(d.decidedOn),
    reviewBy: str(d.reviewBy),
    sourceUrls: strings(d.sourceUrls),
    supersedesId: str(d.supersedesId),
    supersededById: str(d.supersededById),
    origin: d.origin === 'ai' || d.origin === 'sample' ? d.origin : 'human',
    sample: d.sample === true,
    createdByAccountId: str(d.createdByAccountId),
    createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date(0).toISOString(),
    updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date(0).toISOString(),
    stats: { flagged: num(stats.flagged), acknowledged: num(stats.acknowledged), dismissed: num(stats.dismissed) },
    history: Array.isArray(d.history) ? (d.history as DecisionEvent[]).slice(0, MAX_HISTORY) : [],
  };
}

/** A compact view for agents and MCP clients. */
export function toSummary(d: Decision) {
  return {
    id: d.id,
    title: d.title,
    statement: d.statement,
    rationale: d.rationale,
    rejectedAlternatives: d.rejectedAlternatives,
    status: d.status,
    decidedOn: d.decidedOn,
    supersedesId: d.supersedesId,
    supersededById: d.supersededById,
  };
}
