// Thin wrappers over the Jira REST API. `actor` picks whose permissions apply:
// 'user' for anything a person triggers, 'app' for triggers and background work.

import api, { route } from '@forge/api';
import { adfToText } from '../shared/adf';
import { coerceVerdict } from '../shared/verdict';
import { VERDICT_PROPERTY_KEY, type Verdict } from '../shared/types';

export type Actor = 'user' | 'app';

const client = (actor: Actor) => (actor === 'user' ? api.asUser() : api.asApp());
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

export interface IssueText {
  key: string;
  summary: string;
  description: string;
  labels: string[];
  /** Everything the matcher reads, in one string. */
  text: string;
}

export type JiraResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export async function readIssue(issueKey: string, actor: Actor): Promise<JiraResult<IssueText>> {
  const res = await client(actor).requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels`,
    { headers: { Accept: 'application/json' } },
  );
  if (!res.ok) {
    return { ok: false, status: res.status, error: `Could not read ${issueKey} (HTTP ${res.status}).` };
  }
  const issue = await res.json();
  const summary = String(issue?.fields?.summary ?? '');
  const description = adfToText(issue?.fields?.description).slice(0, 4000);
  const labels: string[] = Array.isArray(issue?.fields?.labels) ? issue.fields.labels : [];
  return {
    ok: true,
    value: { key: String(issue?.key ?? issueKey), summary, description, labels, text: `${summary}\n${description}\n${labels.join(' ')}` },
  };
}

/**
 * The stored verdict, or null when the work item has none (HTTP 404). Any other failure,
 * such as a rate limit, is an error: treating it as "no verdict" would overwrite an
 * accepted exception or a Deep check result.
 */
export async function readVerdict(issueKey: string, actor: Actor): Promise<JiraResult<Verdict | null>> {
  const res = await client(actor).requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/${VERDICT_PROPERTY_KEY}`,
    { headers: { Accept: 'application/json' } },
  );
  if (res.status === 404) return { ok: true, value: null };
  if (!res.ok) {
    return { ok: false, status: res.status, error: `Could not read the stored check on ${issueKey} (HTTP ${res.status}).` };
  }
  const body = await res.json();
  return { ok: true, value: coerceVerdict(body?.value) };
}

export async function writeVerdict(issueKey: string, verdict: Verdict, actor: Actor): Promise<JiraResult<null>> {
  const res = await client(actor).requestJira(
    route`/rest/api/3/issue/${issueKey}/properties/${VERDICT_PROPERTY_KEY}`,
    { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(verdict) },
  );
  if (!res.ok) {
    return { ok: false, status: res.status, error: `Jira refused to save the verdict on ${issueKey} (HTTP ${res.status}).` };
  }
  return { ok: true, value: null };
}

export interface ConflictRow {
  key: string;
  summary: string;
  statusName: string;
  verdict: Verdict | null;
}

/**
 * Work items with an unresolved conflict, through the JQL index on the verdict property.
 * With decision ids, only the items that cite one of them (decisionIdsText holds "DEC7 DEC3").
 */
export async function searchOpenConflicts(decisionIds: string[] = []): Promise<JiraResult<ConflictRow[]>> {
  const terms = decisionIds
    .filter((id) => /^DEC-\d+$/.test(id))
    .map((id) => `issue.property[${VERDICT_PROPERTY_KEY}].decisionIdsText ~ "${id.replace('-', '')}"`);
  const citing = terms.length > 0 ? ` AND (${terms.join(' OR ')})` : '';
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      jql: `issue.property[${VERDICT_PROPERTY_KEY}].open = "yes"${citing} ORDER BY updated DESC`,
      fields: ['summary', 'status'],
      properties: [VERDICT_PROPERTY_KEY],
      maxResults: 50,
    }),
  });
  if (!res.ok) return { ok: false, status: res.status, error: `Jira search failed (HTTP ${res.status}).` };
  const body = await res.json();
  const issues: any[] = Array.isArray(body?.issues) ? body.issues : [];
  return {
    ok: true,
    value: issues.map((issue) => ({
      key: String(issue.key),
      summary: String(issue.fields?.summary ?? ''),
      statusName: String(issue.fields?.status?.name ?? ''),
      verdict: coerceVerdict(issue.properties?.[VERDICT_PROPERTY_KEY]),
    })),
  };
}

/** Keys of the work items a JQL query finds, as the current user (so only what they can see). */
export async function searchIssueKeys(jql: string, maxResults: number): Promise<JiraResult<string[]>> {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ jql, fields: ['summary'], maxResults }),
  });
  if (!res.ok) return { ok: false, status: res.status, error: `Jira search failed (HTTP ${res.status}).` };
  const body = await res.json();
  const issues: any[] = Array.isArray(body?.issues) ? body.issues : [];
  return { ok: true, value: issues.map((issue) => String(issue.key)).filter((key) => key && key !== 'undefined') };
}

export async function isJiraAdmin(): Promise<boolean> {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return false;
  const body = await res.json();
  return body?.permissions?.ADMINISTER?.havePermission === true;
}

export async function listProjects(): Promise<Array<{ key: string; name: string }>> {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?action=create&maxResults=50&orderBy=name`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const body = await res.json();
  const values: any[] = Array.isArray(body?.values) ? body.values : [];
  return values.map((p) => ({ key: String(p.key), name: String(p.name) }));
}

const paragraph = (text: string) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** Creates a work item as the current user, using the project's Task (or first standard) type. */
export async function createIssue(projectKey: string, summary: string, description: string): Promise<JiraResult<string>> {
  const projectRes = await api.asUser().requestJira(route`/rest/api/3/project/${projectKey}`, {
    headers: { Accept: 'application/json' },
  });
  if (!projectRes.ok) return { ok: false, status: projectRes.status, error: `Could not open project ${projectKey}.` };
  const project = await projectRes.json();
  const types: any[] = Array.isArray(project?.issueTypes) ? project.issueTypes.filter((t: any) => !t.subtask) : [];
  const type = types.find((t) => t.name === 'Task') ?? types.find((t) => t.hierarchyLevel === 0) ?? types[0];
  if (!type) return { ok: false, status: 400, error: `Project ${projectKey} has no issue type for new work items.` };

  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      fields: { project: { key: projectKey }, issuetype: { id: String(type.id) }, summary, description: paragraph(description) },
    }),
  });
  if (!res.ok) {
    const detail = await res.text();
    console.warn('createIssue failed', res.status, detail.slice(0, 300));
    return { ok: false, status: res.status, error: `Jira could not create the work item (HTTP ${res.status}).` };
  }
  const created = await res.json();
  return { ok: true, value: String(created.key) };
}
