// Jira global page (UI Kit): the decision register, the review inbox for
// AI-proposed decisions, open conflicts across projects, and setup.

import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  CodeBlock,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  xcss,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';
import { REPO_URL, type Decision } from '../shared/types';
import {
  AttentionPanel,
  cardStyle,
  ConflictsPanel,
  DecisionForm,
  DecisionTable,
  InboxList,
  plural,
  recheckText,
  type FormMode,
  type RecheckSummary,
} from './registerParts';
import { DecisionDetail } from './decisionDetail';

interface Setup {
  ok: true;
  isAdmin: boolean;
  projects: Array<{ key: string; name: string }>;
  projectError: string | null;
  decisionCount: number;
  sampleCount: number;
  mcpUrl: string;
}

type Flash = { appearance: 'success' | 'error' | 'warning'; text: string; recheck?: RecheckSummary };
const report = (text: string, recheck?: RecheckSummary): Flash => ({
  text, recheck, appearance: recheck?.failed || recheck?.next || recheck?.activityIncomplete ? 'warning' : 'success',
});
type Result = { ok: true; [key: string]: unknown } | { ok: false; error: string };
type Filter = 'active' | 'history' | 'all';

const panelStyle = xcss({ paddingTop: 'space.200', width: '100%' });
const selectStyle = xcss({ width: '320px' });

const Step = (props: { title: string; children: React.ReactNode; right?: React.ReactNode }) => (
  <Box xcss={cardStyle}>
    <Stack space="space.100">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="small">{props.title}</Heading>
        {props.right ?? null}
      </Inline>
      {props.children}
    </Stack>
  </Box>
);

const SetupPanel = (props: {
  setup: Setup | null;
  busy: boolean;
  onLoadSample: () => void;
  onRemoveSample: () => void;
  onStartOver: () => void;
  onFlash: (flash: Flash) => void;
}) => {
  const { setup } = props;
  const [project, setProject] = useState<{ label: string; value: string } | null>(null);
  const [created, setCreated] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [rovoOn, setRovoOn] = useState<boolean | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    rovo
      .isEnabled()
      .then(setRovoOn)
      .catch(() => setRovoOn(false));
  }, []);

  if (!setup) return <Spinner label="Loading setup" />;

  const createSamples = async () => {
    if (!project) return;
    setCreating(true);
    try {
      const result = (await invoke('createSampleIssues', { projectKey: project.value })) as Result & { created?: string[]; unchecked?: string[] };
      const keys = result.created ?? [];
      if (keys.length) setCreated((before) => [...new Set([...before, ...keys])]);
      if (result.ok) {
        props.onFlash({
          appearance: 'success',
          text: `Created ${keys.join(' and ')}. Open them to see the Precedent panel on the work item.`,
        });
      } else {
        const kept = keys.length ? ` Already created ${keys.join(' and ')}. Check the project before creating more.` : '';
        const retry = result.unchecked?.length ? ` Open ${result.unchecked.join(' and ')} and select Re-check in Precedent.` : '';
        props.onFlash({ appearance: 'error', text: result.error + kept + retry });
      }
    } catch {
      props.onFlash({ appearance: 'error', text: 'Jira did not confirm creation. Check the project before retrying.' });
    } finally {
      setCreating(false);
    }
  };

  const command = `claude mcp add --transport http precedent ${setup.mcpUrl}\nclaude mcp login precedent`;

  return (
    <Stack space="space.200">
      <Step
        title="1. Load the sample register"
        right={<Lozenge appearance={setup.decisionCount > 0 ? 'success' : 'default'}>{`${setup.decisionCount} decisions`}</Lozenge>}
      >
        <Text>
          Ten decisions from "Acme Payments", a fictional payments company. DEC-7 says to stay on PostgreSQL and rejects
          MongoDB. Sample decisions apply to sample work items and free-text plan checks.
        </Text>
        {setup.isAdmin ? (
          <ButtonGroup>
            <Button appearance="primary" isDisabled={props.busy || setup.decisionCount > 0} onClick={props.onLoadSample}>
              Load sample data
            </Button>
            <Button appearance="subtle" isDisabled={props.busy || setup.sampleCount === 0} onClick={props.onRemoveSample}>
              Remove sample data
            </Button>
            <Button appearance="subtle" isDisabled={props.busy || setup.decisionCount === 0} onClick={() => setConfirmReset(true)}>
              Start over
            </Button>
          </ButtonGroup>
        ) : (
          <Text size="small">Ask a Jira admin to load or remove sample data.</Text>
        )}
        {setup.decisionCount > 0 && setup.sampleCount === 0 ? (
          <Text size="small" color="color.text.subtle">
            {setup.isAdmin
              ? 'Sample data only loads into an empty register. Start over clears it.'
              : 'Your register already has decisions, so sample data stays off.'}
          </Text>
        ) : null}
      </Step>

      <Step title="2. See it on a work item">
        <Text>
          Create two test tickets and expand Precedent in the right column of each. If you configured the workflow
          block, try it on the migration before accepting an exception.
        </Text>
        {rovoOn !== null ? (
          <Text>
            {rovoOn
              ? 'On the driver cleanup ticket, select “Deep check with Rovo”.'
              : 'On the driver cleanup ticket, select “Not a conflict” for DEC-7.'}
          </Text>
        ) : null}
        <Text size="small">To test your own ticket, add the label precedent-sample.</Text>
        {setup.projectError ? (
          <SectionMessage appearance="warning" title="Project lookup failed">
            <Text>{setup.projectError}</Text>
          </SectionMessage>
        ) : setup.projects.length === 0 ? (
          // A brand-new site can have no project yet; say what to do instead of showing an empty picker.
          <SectionMessage appearance="warning" title="Create a project first">
            <Text>
              There is no project you can create work items in yet. <Link href="/jira/projects">Open Projects</Link>,
              create one, then reload this page.
            </Text>
          </SectionMessage>
        ) : (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Box xcss={selectStyle}>
              <Select
                inputId="precedent-project"
                placeholder="Pick a project"
                options={setup.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))}
                value={project}
                onChange={(option: { label: string; value: string } | null) => setProject(option)}
              />
            </Box>
            <Button appearance="primary" isDisabled={!project || creating || setup.sampleCount === 0} onClick={() => void createSamples()}>
              Create sample work items
            </Button>
          </Inline>
        )}
        {created.length > 0 ? (
          <Inline space="space.100">
            {created.map((key) => (
              <Link key={key} href={`/browse/${key}`}>
                {key}
              </Link>
            ))}
          </Inline>
        ) : null}
      </Step>

      <Step
        title="3. Review the driver cleanup"
        right={
          rovoOn === null ? null : (
            <Lozenge appearance={rovoOn ? 'success' : 'moved'}>{rovoOn ? 'Rovo is on' : 'Rovo is off'}</Lozenge>
          )
        }
      >
        <Text>
          Both tickets mention MongoDB. Removing an unused driver follows DEC-7, so the cleanup is a false alarm.
        </Text>
        {rovoOn !== null ? (
          <Text>
            {rovoOn
              ? 'Review the verdict in Rovo. If it is correct, choose “Confirm selected” and check that the ticket shows “Clear”.'
              : 'After you dismiss the flag, check that the ticket shows “Clear” and “Marked not a conflict”.'}
          </Text>
        ) : null}
      </Step>

      <Step title="4. Block risky transitions (optional)">
        <Text>
          A Jira admin adds the "Precedent decision guardrail" validator to a transition, for example "In Progress". The
          transition is then blocked while the work item has an unresolved conflict. Accept an exception or mark "not a
          conflict" to unblock it.
        </Text>
        <Text size="small">
          Project settings → Workflows → Edit workflow → select the transition (for example "Any status → In Progress")
          → Rules: Validate details (+) → Precedent decision guardrail → Select → Add → Update workflow.
        </Text>
      </Step>

      <Step title="5. Connect AI coding agents (MCP)">
        <Text>
          Ask a connected coding agent to run check-change on a plan. External clients receive the tool results.
          Start with a fictional plan to move sessions to MongoDB. Ask the agent to stop before writing anything.
        </Text>
        <Text size="small">
          a. A site admin turns on Precedent's tools: admin.atlassian.com → Apps → Sites → your site → Connected apps →
          Precedent → View app details → Tools → Enable tools.
        </Text>
        <Text size="small">b. Add the server to your client and sign in. In Claude Code:</Text>
        <CodeBlock language="bash" text={command} />
        <Text size="small">
          c. Give your agent the skill file so it checks before architectural changes:{' '}
          <Link href={`${REPO_URL}/blob/main/skills/precedent/SKILL.md`} openNewTab>
            skills/precedent/SKILL.md
          </Link>
        </Text>
      </Step>

      <ModalTransition>
        {confirmReset ? (
          <Modal onClose={() => setConfirmReset(false)}>
            <ModalHeader>
              <ModalTitle appearance="danger">Start over?</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Text>
                {`This deletes ${setup.decisionCount === 1 ? 'the one decision' : `all ${setup.decisionCount} decisions`} ` +
                  'in the register, with their history and health. This cannot be undone. ' +
                  'Jira tickets remain. Only visible conflicts are rechecked, up to 20 at a time. Others may stay blocked.'}
              </Text>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setConfirmReset(false)}>
                Cancel
              </Button>
              <Button
                appearance="danger"
                isDisabled={props.busy}
                onClick={() => {
                  setConfirmReset(false);
                  props.onStartOver();
                }}
              >
                Delete all decisions
              </Button>
            </ModalFooter>
          </Modal>
        ) : null}
      </ModalTransition>
    </Stack>
  );
};

const App = () => {
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [tab, setTab] = useState(0);
  const [filter, setFilter] = useState<Filter>('active');
  const [form, setForm] = useState<FormMode | null>(null);
  const [detail, setDetail] = useState<Decision | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [busy, setBusy] = useState(false);

  const [loadFailed, setLoadFailed] = useState(false);

  const loadDecisions = useCallback(async () => {
    const result = (await invoke('listDecisions')) as { ok: true; decisions: Decision[] };
    setDecisions(result.decisions ?? []);
  }, []);

  const loadSetup = useCallback(async () => {
    setSetup((await invoke('getSetup')) as Setup);
  }, []);

  // First load. A failure (for example a timeout) shows a retry instead of a spinner forever.
  const loadAll = useCallback(async () => {
    setLoadFailed(false);
    try {
      await Promise.all([loadDecisions(), loadSetup()]);
    } catch {
      setLoadFailed(true);
    }
  }, [loadDecisions, loadSetup]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // `success` is the flash text, or builds it from the result (for counts).
  const act = async (call: () => Promise<unknown>, success: string | ((result: Record<string, unknown>) => string)) => {
    setBusy(true);
    setFlash(null);
    try {
      const result = (await call()) as Result;
      const recheck = result.ok ? (result.recheck as RecheckSummary | undefined) : undefined;
      const text = result.ok ? (typeof success === 'string' ? success + recheckText(recheck) : success(result)) : '';
      setFlash(result.ok ? report(text, recheck) : { appearance: 'error', text: result.error });
      await Promise.all([loadDecisions(), loadSetup()]);
    } catch {
      setFlash({ appearance: 'error', text: 'Something went wrong. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  const resume = async (cursor: NonNullable<RecheckSummary['next']>) => {
    setBusy(true);
    try {
      const result = await invoke('continueRecheck', { ...cursor }) as { recheck: RecheckSummary };
      setFlash(report('Checked the next batch of visible work.' + recheckText(result.recheck, 'the changed decisions'), result.recheck));
      void loadDecisions().catch(() => setLoadFailed(true));
    } catch {
      setFlash({ appearance: 'error', text: 'Could not continue. Try again or check individual tickets in Open conflicts.', recheck: flash?.recheck });
    } finally {
      setBusy(false);
    }
  };

  const approve = (d: Decision) =>
    void act(() => invoke('changeStatus', { id: d.id, action: 'approve' }), `${d.id} is now Active and guards new work.`);
  const reject = (d: Decision) =>
    void act(() => invoke('changeStatus', { id: d.id, action: 'revoke' }), `${d.id} was rejected.`);
  const revoke = (d: Decision) =>
    void act(() => invoke('changeStatus', { id: d.id, action: 'revoke' }), `${d.id} is revoked and no longer guards work.`);
  const loadSample = () =>
    void act(() => invoke('loadSampleData'), 'Loaded the Acme Payments sample register. Next: create the sample work items.');
  const removedText = (lead: (count: number) => string) => (result: Record<string, unknown>) =>
    lead(Number(result.count ?? 0)) + recheckText(result.recheck as RecheckSummary | undefined, 'them');
  const removeSample = () =>
    void act(() => invoke('removeSampleData'), removedText((n) => `Removed ${plural(n, 'sample decision')}.`));
  const startOver = () =>
    void act(
      () => invoke('resetRegister'),
      removedText((n) => `Started over: deleted ${plural(n, 'decision')}. The register is empty.`),
    );

  const onSaved = (decision: Pick<Decision, 'id' | 'supersedesId'>, kind: FormMode['kind'], recheck?: RecheckSummary) => {
    setForm(null);
    const text =
      kind === 'supersede'
        ? `${decision.id} now replaces ${decision.supersedesId}.${recheckText(recheck)}`
        : kind === 'edit'
          ? `Saved ${decision.id}.${recheckText(recheck)}`
          : `Recorded ${decision.id}. New work items are checked against it.${recheckText(recheck)}`;
    setFlash(report(text, recheck));
    setTab(0);
    void loadDecisions();
    void loadSetup();
  };

  const all = decisions ?? [];
  const active = all.filter((d) => d.status === 'Active');
  const proposed = all.filter((d) => d.status === 'Proposed');
  const history = all.filter((d) => d.status === 'Superseded' || d.status === 'Revoked');
  const shown = filter === 'active' ? active : filter === 'history' ? history : all;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Text color="color.text.subtle">
          Check Jira work and coding plans against decisions your team has already made.
        </Text>
        <Button appearance="primary" onClick={() => setForm({ kind: 'new' })}>
          Record a decision
        </Button>
      </Inline>

      {flash ? (
        <SectionMessage appearance={flash.appearance}>
          <Text>{flash.text}</Text>
          {flash.recheck?.next ? (
            <Button isDisabled={busy} onClick={() => flash.recheck?.next && void resume(flash.recheck.next)}>
              {flash.recheck.searchFailed ? 'Retry search' : 'Continue recheck'}
            </Button>
          ) : null}
        </SectionMessage>
      ) : null}

      {loadFailed ? (
        <SectionMessage appearance="error" title="Precedent could not load">
          <Stack space="space.100">
            <Text>The first request can be slow right after an install or an update.</Text>
            <Button onClick={() => void loadAll()}>Try again</Button>
          </Stack>
        </SectionMessage>
      ) : null}

      <Tabs id="precedent-tabs" selected={tab} onChange={(index: number) => setTab(index)}>
        <TabList>
          <Tab>{`Decisions (${active.length})`}</Tab>
          <Tab>{`Review inbox (${proposed.length})`}</Tab>
          <Tab>Open conflicts</Tab>
          <Tab>Setup</Tab>
        </TabList>

        <TabPanel>
          <Box xcss={panelStyle}>
            {decisions === null ? (
              <Spinner label="Loading decisions" />
            ) : all.length === 0 ? (
              <EmptyState
                header="No decisions yet"
                description="Record the decisions your team has made, or load the Acme Payments sample register from Setup."
                primaryAction={
                  <Button appearance="primary" onClick={() => setTab(3)}>
                    Go to Setup
                  </Button>
                }
              />
            ) : (
              <Stack space="space.150">
                <AttentionPanel decisions={active} busy={busy} onRevise={(d) => setForm({ kind: 'supersede', decision: d })} />
                <ButtonGroup>
                  <Button isSelected={filter === 'active'} onClick={() => setFilter('active')}>
                    {`Active (${active.length})`}
                  </Button>
                  <Button isSelected={filter === 'history'} onClick={() => setFilter('history')}>
                    {`History (${history.length})`}
                  </Button>
                  <Button isSelected={filter === 'all'} onClick={() => setFilter('all')}>
                    {`All (${all.length})`}
                  </Button>
                </ButtonGroup>
                <DecisionTable
                  decisions={shown}
                  busy={busy}
                  onOpen={setDetail}
                />
              </Stack>
            )}
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={panelStyle}>
            <InboxList
              decisions={proposed}
              all={all}
              busy={busy}
              onApprove={approve}
              onReject={reject}
              onEdit={(d) => setForm({ kind: 'edit', decision: d })}
            />
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={panelStyle}>{tab === 2 ? <ConflictsPanel /> : null}</Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={panelStyle}>
            <SetupPanel
              setup={setup}
              busy={busy}
              onLoadSample={loadSample}
              onRemoveSample={removeSample}
              onStartOver={startOver}
              onFlash={setFlash}
            />
          </Box>
        </TabPanel>
      </Tabs>

      <ModalTransition>
        {form ? <DecisionForm mode={form} onClose={() => setForm(null)} onSaved={onSaved} /> : null}
        {!form && detail ? (
          <DecisionDetail
            decision={detail}
            busy={busy}
            onClose={() => setDetail(null)}
            onEdit={(d) => {
              setDetail(null);
              setForm({ kind: 'edit', decision: d });
            }}
            onSupersede={(d) => {
              setDetail(null);
              setForm({ kind: 'supersede', decision: d });
            }}
            onRevoke={(d) => {
              setDetail(null);
              revoke(d);
            }}
          />
        ) : null}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
