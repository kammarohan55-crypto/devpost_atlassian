// Shared types and constants. Keep this file free of backend-only (@forge/api)
// and frontend-only (@forge/bridge) imports so both sides can use it.

export type DecisionStatus = 'Proposed' | 'Active' | 'Superseded' | 'Revoked';
export type DecisionOrigin = 'human' | 'ai' | 'sample';

export type DecisionEventType =
  | 'created'
  | 'proposed'
  | 'approved'
  | 'edited'
  | 'superseded'
  | 'revoked'
  | 'flagged'
  | 'acknowledged'
  | 'dismissed'
  | 'change-proposed'
  /** A person accepted a conflict through an AI agent (a coding agent over MCP, or Rovo chat). */
  | 'agent-exception';

export interface DecisionEvent {
  at: string; // ISO timestamp
  type: DecisionEventType;
  by: string | null; // accountId
  issueKey?: string;
  note?: string;
}

export interface DecisionStats {
  flagged: number; // work items flagged against this decision
  acknowledged: number; // exceptions granted
  dismissed: number; // marked "not a conflict"
}

export interface Decision {
  id: string; // DEC-n
  title: string;
  statement: string;
  rationale: string;
  rejectedAlternatives: string[];
  /** Extra words that signal a conflict, e.g. "mongo", "mongoose". */
  watchTerms: string[];
  tags: string[];
  status: DecisionStatus;
  ownerAccountId: string | null;
  decidedOn: string | null; // YYYY-MM-DD
  reviewBy: string | null; // YYYY-MM-DD
  sourceUrls: string[];
  /** View only. Prevent a partial list from replacing the original links during an edit. */
  sourcesRestricted?: boolean;
  supersedesId: string | null;
  supersededById: string | null;
  origin: DecisionOrigin;
  sample: boolean;
  createdByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  stats: DecisionStats;
  history: DecisionEvent[]; // newest first, capped
}

export type VerdictStatus = 'clear' | 'likely' | 'conflict';
export type VerdictSource = 'instant' | 'deep';

export interface Conflict {
  decisionId: string;
  title?: string;
  reason: string;
  matchedTerm?: string;
}

export interface RelatedDecision {
  decisionId: string;
  title: string;
}

/** Stored in the Jira issue property `precedent-verdict`. */
export interface Verdict {
  version: 2;
  status: VerdictStatus;
  source: VerdictSource;
  checkedAt: string;
  checkedBy: string | null;
  textHash: string;
  conflicts: Conflict[];
  related: RelatedDecision[];
  /** Decisions a person marked "not a conflict" for this work item. */
  dismissed: string[];
  acknowledged: boolean;
  acknowledgedIds: string[];
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  acknowledgedReason: string | null;
  /** "yes" while a conflict is unresolved. Indexed for JQL and read by the workflow validator. */
  open: 'yes' | 'no';
  /** Decision ids without the hyphen ("DEC7 DEC3"), indexed as text for JQL. */
  decisionIdsText: string;
  /** The Rovo agent's one-line explanation of a Deep check verdict. */
  summary: string | null;
  /**
   * Deep check only: a fingerprint of each decision Rovo judged (statement, rejected
   * alternatives, watch terms), so an edit that leaves those unchanged keeps the verdict.
   */
  judged?: Record<string, string>;
}

export const VERDICT_PROPERTY_KEY = 'precedent-verdict';
export const AGENT_KEY = 'precedent-agent';
export const AGENT_NAME = 'Precedent';
export const REGISTER_MODULE_KEY = 'precedent-register';
export const APP_UUID = '10c81e9c-6e01-4e2a-a3e2-507001711913';
export const MCP_URL = `https://mcp.atlassian.com/forge/${APP_UUID}`;
export const REPO_URL = 'https://github.com/kammarohan55-crypto/devpost_atlassian';
