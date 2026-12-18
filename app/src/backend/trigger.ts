// Background checks: the issue trigger and the status shown on the collapsed
// issue panel. Both run as the app, because no person is acting.

import { checkIssue } from './service';
import { readVerdict } from './jira';
import type { Verdict } from '../shared/types';

const WATCHED_FIELDS = new Set(['summary', 'description', 'labels']);

interface IssueEvent {
  eventType?: string;
  issue?: { key?: string };
  changelog?: { items?: Array<{ field?: string; fieldId?: string }> };
}

/** Runs the instant check when a work item is created or its text changes. */
export async function onIssueEvent(event: IssueEvent): Promise<void> {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;
  if (event.eventType === 'avi:jira:updated:issue') {
    const items = event.changelog?.items ?? [];
    const relevant = items.some((i) => WATCHED_FIELDS.has(String(i.fieldId ?? i.field ?? '').toLowerCase()));
    if (items.length > 0 && !relevant) return;
  }
  const result = await checkIssue(issueKey, 'app');
  if (!result.ok) console.warn('onIssueEvent: check failed', issueKey, result.error);
}

type Lozenge = { type: 'lozenge'; value: { label: string; type: 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success' } };

export function statusFor(verdict: Verdict | null): Lozenge {
  if (!verdict) return { type: 'lozenge', value: { label: 'Not checked', type: 'default' } };
  if (verdict.status === 'clear') return { type: 'lozenge', value: { label: 'Clear', type: 'success' } };
  if (verdict.acknowledged) return { type: 'lozenge', value: { label: 'Exception', type: 'inprogress' } };
  return verdict.status === 'conflict'
    ? { type: 'lozenge', value: { label: 'Conflict', type: 'removed' } }
    : { type: 'lozenge', value: { label: 'Likely conflict', type: 'moved' } };
}

/** dynamicProperties for the jira:issueContext module: the lozenge on the collapsed panel. */
export async function contextStatus(payload: { extension?: { issue?: { key?: string } } }) {
  const issueKey = payload?.extension?.issue?.key;
  if (!issueKey) return { status: statusFor(null) };
  try {
    const read = await readVerdict(issueKey, 'app');
    if (!read.ok) return { status: statusFor(null) };
    let verdict = read.value;
    if (!verdict) {
      const checked = await checkIssue(issueKey, 'app');
      verdict = checked.ok ? checked.check.verdict : null;
    }
    return { status: statusFor(verdict) };
  } catch (error) {
    console.warn('contextStatus failed', issueKey, String(error));
    return { status: statusFor(null) };
  }
}
