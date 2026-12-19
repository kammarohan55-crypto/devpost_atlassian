// The register is shared, but a Jira key, actor or explanation copied from an issue
// must only go to people who can still browse it. Filter before crossing the resolver
// or agent boundary. A failed lookup withholds details without changing the record.
import type { Decision } from '../shared/types';
import { resolveIssueKey } from '../shared/verdict';
import { readableIssueKeys } from './jira';

function sourceKey(link: string): string | null {
  // Covers the /browse links made by proposeRevision and issue links pasted from Jira.
  try {
    const url = new URL(link);
    const path = decodeURIComponent(url.pathname);
    const key = /\/(?:browse|issues?)\/([\w]+-\d+)(?:\/|$)/i.exec(path)?.[1] ?? url.searchParams.get('selectedIssue');
    return resolveIssueKey(key, null);
  } catch {
    return null;
  }
}

export async function visibleDecisions(decisions: Decision[], siteUrl?: string | null): Promise<Decision[]> {
  const keys = new Set<string>();
  for (const d of decisions) {
    for (const e of d.history) if (e.issueKey) keys.add(e.issueKey);
    for (const url of d.sourceUrls) {
      const key = sourceKey(url);
      if (key) keys.add(key);
    }
  }
  const readable = keys.size ? await readableIssueKeys([...keys]) : new Set<string>();
  return decisions.map((d) => {
    const sourceUrls = d.sourceUrls.filter((url) => {
      const key = sourceKey(url);
      if (!key) return true;
      // A matching key on another Jira site does not imply access to this link.
      return !!siteUrl && new URL(url).origin === siteUrl.replace(/\/$/, '') && readable.has(key);
    });
    return {
      ...d,
      history: d.history.filter((e) => !e.issueKey || readable.has(e.issueKey)),
      sourceUrls,
      sourcesRestricted: sourceUrls.length !== d.sourceUrls.length,
    };
  });
}
