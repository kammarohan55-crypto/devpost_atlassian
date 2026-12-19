import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Render the real UI Kit page. Stand in for the Jira host at the Forge bridge.
type ForgeNode = { props: { text?: string; title?: string }; children: ForgeNode[] };
const textOf = (node: ForgeNode): string =>
  [node.props.title, node.props.text, ...node.children.map(textOf)].filter(Boolean).join(' ');
let page: string;
let checkRovo: () => Promise<boolean>;

async function callBridge(command: string, data: { functionKey?: string; forgeDoc: ForgeNode }) {
  if (command === 'reconcile') {
    page = textOf(data.forgeDoc);
    return;
  }
  if (command === 'isRovoEnabled') return checkRovo();
  if (command === 'invoke' && data.functionKey === 'listDecisions') return { ok: true, decisions: [] };
  if (command === 'invoke' && data.functionKey === 'getSetup') {
    return { ok: true, isAdmin: true, projects: [], decisionCount: 0, sampleCount: 0, mcpUrl: '' };
  }
  throw new Error(`Unexpected Forge call: ${command}`);
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('__bridge', { callBridge });
  page = '';
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('Setup instructions for the driver cleanup', () => {
  it.each(['disabled', 'unavailable'])('offers a manual dismissal when Rovo is %s', async (state) => {
    checkRovo = async () => {
      if (state === 'unavailable') throw new Error('Availability check failed');
      return false;
    };
    await import('./register');
    await vi.waitFor(() => expect(page).toContain('Rovo is off'));
    expect(page).toMatch(/driver cleanup[^.]*Not a conflict/);
    expect(page).toContain('Marked not a conflict');
    expect(page).not.toContain('Deep check');
    expect(page).not.toContain('Confirm selected');
    expect(page).toContain('Create a project first');
  });

  it('suggests Deep check only after the site confirms Rovo is enabled', async () => {
    let enable!: (value: boolean) => void;
    const pending = new Promise<boolean>((resolve) => { enable = resolve; });
    checkRovo = () => pending;
    await import('./register');
    await vi.waitFor(() => expect(page).toContain('Create a project first'));
    expect(page).not.toContain('Deep check');
    expect(page).not.toMatch(/driver cleanup[^.]*Not a conflict/);
    enable(true);
    await vi.waitFor(() => expect(page).toContain('Rovo is on'));
    expect(page).toMatch(/driver cleanup[^.]*Deep check with Rovo/);
    expect(page).not.toMatch(/driver cleanup[^.]*Not a conflict/);
    expect(page).toContain('Confirm selected');
  });
});
