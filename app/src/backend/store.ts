// Decision register in the Forge Key-Value Store. One key per decision, so
// concurrent edits to different decisions never overwrite each other.

import { kvs, WhereConditions } from '@forge/kvs';
import type { Decision } from '../shared/types';
import { decisionNumber } from '../shared/text';
import { upgradeDecision, withEvent } from '../shared/decisionFactory';

const DECISION_PREFIX = 'decision:';
const COUNTER_KEY = 'meta:next-decision-number';

const keyFor = (id: string) => `${DECISION_PREFIX}${id}`;

// An invocation-local mutex cannot coordinate Forge workers. Acquire a conditional
// KVS key before reading a decision for update. Each window outlives the 25s
// invocation. Check its predecessor for a writer spanning the minute boundary.
// Rotating keys bounds recovery after a crash even if TTL cleanup is delayed.
export async function withDecisionWrite<T>(id: string, write: () => Promise<T>): Promise<T> {
  const slot = () => Math.floor(Date.now() / 60_000);
  const lock = (minute: number) => `write:${id}:${minute}`;
  for (let attempt = 0; attempt < 7; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, Math.min(30 * 2 ** attempt, 300) + Math.random() * 40));
    const minute = slot();
    const key = lock(minute);
    try {
      await kvs.set(key, true, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 3, unit: 'MINUTES' } });
    } catch (error) {
      if (attempt === 6) throw error;
      continue;
    }
    try {
      if (slot() !== minute || await kvs.get(lock(minute - 1))) continue;
      return await write();
    } finally {
      await kvs.delete(key);
    }
  }
  throw new Error('This decision is being updated. Try again in a moment.');
}

export async function listDecisions(): Promise<Decision[]> {
  const out: Decision[] = [];
  let cursor: string | undefined;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(DECISION_PREFIX)).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany<unknown>();
    for (const result of page.results) {
      const decision = upgradeDecision(result.value);
      if (decision) out.push(decision);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return out.sort((a, b) => decisionNumber(a.id) - decisionNumber(b.id));
}

export async function getDecision(id: string): Promise<Decision | null> {
  return upgradeDecision(await kvs.get<unknown>(keyFor(id)));
}

export async function saveDecision(decision: Decision): Promise<void> {
  await kvs.set(keyFor(decision.id), decision);
}

export async function deleteDecision(id: string): Promise<void> {
  await kvs.delete(keyFor(id));
}

/**
 * Stores a new decision under the next free DEC-n id. The write fails if the key
 * exists, so two people creating decisions at once never share an id.
 */
export async function insertDecision(build: (id: string) => Decision, existing?: Decision[]): Promise<Decision> {
  const known = existing ?? (await listDecisions());
  const highest = known.reduce((max, d) => Math.max(max, decisionNumber(d.id) === Number.MAX_SAFE_INTEGER ? 0 : decisionNumber(d.id)), 0);
  let next = Math.max((await kvs.get<number>(COUNTER_KEY)) ?? 1, highest + 1);
  for (let attempt = 0; attempt < 5; attempt += 1, next += 1) {
    const decision = build(`DEC-${next}`);
    try {
      await kvs.set(keyFor(decision.id), decision, { keyPolicy: 'FAIL_IF_EXISTS' });
      await kvs.set(COUNTER_KEY, next + 1);
      return decision;
    } catch (error) {
      console.warn(`insertDecision: ${decision.id} is taken, trying the next id`, String(error));
    }
  }
  throw new Error('Could not allocate a decision id. Try again.');
}

/** Writes the sample register with its fixed ids (DEC-1 to DEC-10). */
export async function insertSampleDecisions(decisions: Decision[]): Promise<void> {
  for (const decision of decisions) await saveDecision(decision);
  const highest = Math.max(...decisions.map((d) => decisionNumber(d.id)));
  const current = (await kvs.get<number>(COUNTER_KEY)) ?? 1;
  await kvs.set(COUNTER_KEY, Math.max(current, highest + 1));
}

// One marker per decision and work item, so a work item counts once in a decision's
// "flagged" health even when the trigger, the panel and the lozenge check it at the same time.
const FLAG_PREFIX = 'flagged:';

const flagKey = (id: string, issueKey: string) => `${FLAG_PREFIX}${id}:${issueKey}`;

export async function hasFlag(id: string, issueKey: string): Promise<boolean> {
  return (await kvs.get(flagKey(id, issueKey))) === true;
}

// One transaction per decision. The largest batch uses 20 markers plus one record.
// Verify markers inside the lock so concurrent trigger and panel checks count once.
export async function addFlags(id: string, issueKeys: string[], by: string | null, note: string): Promise<void> {
  await withDecisionWrite(id, async () => {
    const decision = await getDecision(id);
    if (!decision) return;
    const keys = [...new Set(issueKeys)];
    const seen = await Promise.all(keys.map((key) => hasFlag(id, key)));
    const fresh = keys.filter((_, i) => !seen[i]);
    if (!fresh.length) return;
    const tx = kvs.transact();
    const at = new Date().toISOString();
    let next = { ...decision, stats: { ...decision.stats, flagged: decision.stats.flagged + fresh.length } };
    for (const issueKey of fresh) {
      next = withEvent(next, { at, type: 'flagged', issueKey, by, note });
      tx.set(flagKey(id, issueKey), true);
    }
    await tx.set(keyFor(id), next).execute();
  });
}

/** Deletes a decision's flag markers, so a later decision with the same id starts at zero. */
export async function deleteFlagMarkers(decisionId: string): Promise<void> {
  const prefix = `${FLAG_PREFIX}${decisionId}:`;
  let cursor: string | undefined;
  do {
    let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany<unknown>();
    await Promise.all(page.results.map((r) => kvs.delete(r.key)));
    cursor = page.nextCursor;
  } while (cursor);
}

// A short-lived marker that someone started a Deep check on a work item. The panel
// reads it after Jira reloads the panel, and the Deep check clears it on save.
const DEEP_REQUEST_PREFIX = 'deep-request:';

export async function markDeepRequest(issueKey: string, at: string): Promise<void> {
  await kvs.set(`${DEEP_REQUEST_PREFIX}${issueKey}`, at);
}

export async function getDeepRequest(issueKey: string): Promise<string | null> {
  const value = await kvs.get<string>(`${DEEP_REQUEST_PREFIX}${issueKey}`);
  return typeof value === 'string' ? value : null;
}

export async function clearDeepRequest(issueKey: string): Promise<void> {
  await kvs.delete(`${DEEP_REQUEST_PREFIX}${issueKey}`);
}
