// Issue context panel (UI Kit). Shows, with zero clicks, whether this work item
// contradicts a team decision, and lets people resolve it: Deep check with Rovo,
// accept as an exception, mark "not a conflict", or propose a change to the decision.
// Without Rovo on the site, everything except the Deep check still works.

import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Inline,
  Label,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  User,
  xcss,
} from '@forge/react';
import { invoke, rovo, router } from '@forge/bridge';
import { AGENT_KEY, AGENT_NAME, REGISTER_MODULE_KEY, type Verdict } from '../shared/types';
import { shouldWaitForDeep } from '../shared/verdict';
import { when } from './format';

interface PanelDecision {
  id: string;
  title: string;
  statement: string;
  rationale: string;
  rejectedAlternatives: string[];
  watchTerms: string[];
  status: string;
  ownerAccountId: string | null;
  decidedOn: string | null;
}

type StatusResponse =
  | {
      ok: true;
      issueKey: string;
      verdict: Verdict;
      decisions: PanelDecision[];
      activeCount: number;
      registerSize: number;
      samplesExcluded: boolean;
      warning?: string;
      deepRequestedAt: string | null;
    }
  | { ok: false; error: string };

type Result = { ok: true; warning?: string } | { ok: false; error: string };
type ProposeResult = { ok: true; id: string; supersedesId: string } | { ok: false; error: string };

interface ProposalDraft {
  statement: string;
  rejected: string;
  watch: string;
  why: string;
}

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.150',
});

const Header = ({ verdict }: { verdict: Verdict }) => {
  const label = verdict.status === 'clear'
    ? { text: 'Clear', appearance: 'success' as const }
    : verdict.acknowledged
      ? { text: 'Exception accepted', appearance: 'inprogress' as const }
      : verdict.status === 'conflict'
        ? { text: 'Conflict', appearance: 'removed' as const }
        : { text: 'Likely conflict', appearance: 'moved' as const };
  const source = verdict.source === 'deep' ? 'Deep check by Rovo' : 'Instant check';
  return (
    <Stack space="space.050">
      <Inline>
        <Lozenge appearance={label.appearance}>{label.text}</Lozenge>
      </Inline>
      <Text size="small" color="color.text.subtle">
        {`${source} · ${when(verdict.checkedAt)}`}
      </Text>
    </Stack>
  );
};

const ConflictCard = (props: {
  conflict: Verdict['conflicts'][number];
  decision: PanelDecision | undefined;
  canDismiss: boolean;
  busy: boolean;
  onDismiss: (id: string) => void;
  onPropose: (decision: PanelDecision) => void;
}) => {
  const { conflict, decision } = props;
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.075">
        <Text weight="bold">{`${conflict.decisionId} · ${decision?.title ?? conflict.title ?? ''}`}</Text>
        <Text>{conflict.reason}</Text>
        {decision?.statement ? <Text size="small">{`Decision: ${decision.statement}`}</Text> : null}
        {decision?.rationale ? (
          <Text size="small" color="color.text.subtle">
            {`Why: ${decision.rationale}`}
          </Text>
        ) : null}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {decision?.ownerAccountId ? (
            <Inline space="space.050" alignBlock="center">
              <Text size="small" color="color.text.subtle">
                Owner
              </Text>
              <User accountId={decision.ownerAccountId} />
            </Inline>
          ) : null}
          {props.canDismiss ? (
            <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onDismiss(conflict.decisionId)}>
              Not a conflict
            </Button>
          ) : null}
          {decision && decision.status === 'Active' ? (
            <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onPropose(decision)}>
              Propose a change
            </Button>
          ) : null}
        </Inline>
      </Stack>
    </Box>
  );
};

const App = () => {
  const [state, setState] = useState<StatusResponse | null>(null);
  const [rovoEnabled, setRovoEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [ackOpen, setAckOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  // checkedAt of the verdict when a Deep check started; the panel refreshes when it changes.
  const [waitingSince, setWaitingSince] = useState<string | null>(null);
  const [proposal, setProposal] = useState<PanelDecision | null>(null);
  const [draft, setDraft] = useState<ProposalDraft>({ statement: '', rejected: '', watch: '', why: '' });
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState(null);
    try {
      const next = (await invoke('getIssueStatus')) as StatusResponse;
      setState(next);
      if (next.ok && shouldWaitForDeep(next.verdict, next.deepRequestedAt, new Date())) {
        setWaitingSince(next.verdict.checkedAt);
      }
    } catch {
      setState({ ok: false, error: 'Could not load the decision check.' });
    }
  }, []);

  useEffect(() => {
    void load();
    rovo
      .isEnabled()
      .then(setRovoEnabled)
      .catch(() => setRovoEnabled(false));
  }, [load]);

  useEffect(() => {
    if (waitingSince === null) return undefined;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > 45) {
        setWaitingSince(null);
        return;
      }
      void (invoke('getVerdictStamp') as Promise<{ ok: boolean; source?: string | null; checkedAt?: string | null }>)
        .then((stamp) => {
          if (stamp.ok && stamp.source === 'deep' && stamp.checkedAt && stamp.checkedAt !== waitingSince) {
            setWaitingSince(null);
            void load();
          }
        })
        .catch(() => undefined);
    }, 4000);
    return () => clearInterval(timer);
  }, [waitingSince, load]);

  const run = async (call: () => Promise<Result>) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await call();
      if (!result.ok) setMessage(result.error);
      else {
        if (result.warning) setMessage(result.warning);
        await load();
      }
      return result.ok;
    } catch {
      setMessage('Something went wrong. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const dismiss = (decisionId: string) =>
    void run(() => invoke('dismiss', { decisionId }) as Promise<Result>);

  const acknowledge = async () => {
    const ok = await run(() => invoke('acknowledge', { reason }) as Promise<Result>);
    if (ok) {
      setAckOpen(false);
      setReason('');
    }
  };

  const openRegister = () => void router.navigate({ target: 'module', moduleKey: REGISTER_MODULE_KEY });

  const openProposal = (decision: PanelDecision) => {
    setProposal(decision);
    setProposalError(null);
    setDraft({
      statement: decision.statement,
      rejected: decision.rejectedAlternatives.join(', '),
      watch: decision.watchTerms.join(', '),
      why: '',
    });
  };

  const submitProposal = async () => {
    if (!proposal) return;
    setBusy(true);
    setProposalError(null);
    try {
      const result = (await invoke('proposeChange', {
        decisionId: proposal.id,
        statement: draft.statement,
        rejectedAlternatives: draft.rejected,
        watchTerms: draft.watch,
        rationale: draft.why,
      })) as ProposeResult;
      if (!result.ok) {
        setProposalError(result.error);
        return;
      }
      setProposal(null);
      setNotice(
        `${result.id} proposes a change to ${result.supersedesId}. It waits in Precedent's review inbox. ` +
          `Once a reviewer approves it, it replaces ${result.supersedesId} and the work items flagged against it are rechecked.`,
      );
    } catch {
      setProposalError('Could not send the proposal. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <Spinner label="Checking decisions" />;
  if (!state.ok) {
    return (
      <SectionMessage appearance="error">
        <Stack space="space.100">
          <Text>{state.error}</Text>
          <Button onClick={() => void load()}>Try again</Button>
        </Stack>
      </SectionMessage>
    );
  }

  const { verdict, decisions, issueKey } = state;
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const open = verdict.open === 'yes';
  const deepIsNext = verdict.source !== 'deep' && !verdict.acknowledged;
  const related = verdict.related.filter((r) => !verdict.dismissed.includes(r.decisionId));
  const deepCheck = () => {
    setMessage(null);
    setWaitingSince(verdict.checkedAt);
    void invoke('requestDeepCheck').catch(() => undefined);
    rovo
      .open({
        type: 'forge',
        agentKey: AGENT_KEY,
        agentName: AGENT_NAME,
        prompt: `Deep check ${issueKey} against our team's decisions, then save the verdict.`,
      })
      .catch(() => {
        setWaitingSince(null);
        setMessage(`Rovo chat could not open here. Open Ask Rovo in the top bar, pick Precedent and ask: "Deep check ${issueKey}".`);
      });
  };

  if (state.registerSize === 0) {
    return (
      <SectionMessage appearance="information" title={state.samplesExcluded ? 'Sample decisions skipped' : 'No decisions recorded yet'}>
        <Stack space="space.100">
          <Text>{state.samplesExcluded
            ? 'This work item is outside the sample. Create sample work items in Setup or add the precedent-sample label to a test ticket.'
            : "Record your team's decisions or try the Acme Payments sample from Setup."}</Text>
          <Button appearance="primary" onClick={openRegister}>
            Open Precedent
          </Button>
        </Stack>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      <Header verdict={verdict} />
      {state.warning ? <SectionMessage appearance="warning"><Text>{state.warning}</Text></SectionMessage> : null}

      {verdict.source === 'deep' && verdict.summary ? (
        <Text>{`Rovo: ${verdict.summary}`}</Text>
      ) : null}

      {verdict.status === 'clear' ? (
        <Text>{`No conflict with the team's ${state.activeCount} active decisions.`}</Text>
      ) : (
        <Stack space="space.100">
          {verdict.conflicts.map((c) => (
            <ConflictCard
              key={c.decisionId}
              conflict={c}
              decision={byId.get(c.decisionId)}
              canDismiss={open}
              busy={busy}
              onDismiss={dismiss}
              onPropose={openProposal}
            />
          ))}
        </Stack>
      )}

      {verdict.acknowledged && verdict.status !== 'clear' ? (
        <SectionMessage appearance="information" title="Exception accepted">
          <Stack space="space.050">
            <Text>{verdict.acknowledgedReason ?? ''}</Text>
            <Inline space="space.050" alignBlock="center">
              {verdict.acknowledgedBy ? <User accountId={verdict.acknowledgedBy} /> : null}
              <Text size="small" color="color.text.subtle">
                {when(verdict.acknowledgedAt)}
              </Text>
            </Inline>
          </Stack>
        </SectionMessage>
      ) : null}

      {notice ? (
        <SectionMessage appearance="success" title="Change proposed">
          <Stack space="space.100">
            <Text>{notice}</Text>
            <Inline>
              <Button onClick={openRegister}>Open the review inbox</Button>
            </Inline>
          </Stack>
        </SectionMessage>
      ) : null}

      {message ? (
        <SectionMessage appearance="warning">
          <Text>{message}</Text>
        </SectionMessage>
      ) : null}

      {waitingSince !== null ? (
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Spinner size="small" label="Waiting for Rovo" />
            <Text size="small" color="color.text.subtle">
              Waiting for Rovo. Confirm the verdict when Rovo asks, and this panel updates by itself.
            </Text>
          </Inline>
          {/* rovo.open doesn't reject when a narrow window keeps the chat closed, so always say how to get there. */}
          <Text size="small" color="color.text.subtle">
            {`Rovo chat didn't open? Widen the window, or open Ask Rovo in the top bar, pick Precedent and ask: "Deep check ${issueKey}".`}
          </Text>
        </Stack>
      ) : null}

      <Inline space="space.100" shouldWrap>
        {rovoEnabled ? (
          // The main next step until Rovo has judged this work item or someone accepted the exception.
          <Button appearance={deepIsNext ? 'primary' : 'default'} onClick={deepCheck}>
            Deep check with Rovo
          </Button>
        ) : null}
        {open ? (
          <Button appearance={rovoEnabled ? 'default' : 'primary'} isDisabled={busy} onClick={() => setAckOpen(true)}>
            Accept as exception
          </Button>
        ) : null}
        <Button appearance="subtle" isDisabled={busy} onClick={() => void load()}>
          Re-check
        </Button>
      </Inline>

      {rovoEnabled === false ? (
        <Text size="small" color="color.text.subtle">
          Rovo is off on this site, so Deep check is hidden. The instant check, exceptions and the guardrail still work.
        </Text>
      ) : null}

      {verdict.dismissed.length > 0 ? (
        <Stack space="space.050">
          <Text size="small" weight="medium">
            Marked not a conflict
          </Text>
          {verdict.dismissed.map((id) => (
            <Text key={id} size="small">{`${id} · ${byId.get(id)?.title ?? ''}`}</Text>
          ))}
          <Text size="small" color="color.text.subtle">
            Recorded in each decision's history and counted as a false alarm.
          </Text>
        </Stack>
      ) : null}

      {related.length > 0 ? (
        <Stack space="space.050">
          <Text size="small" weight="medium">
            Related decisions
          </Text>
          {related.map((r) => (
            <Text key={r.decisionId} size="small">{`${r.decisionId} · ${r.title}`}</Text>
          ))}
        </Stack>
      ) : null}

      <Inline>
        <Button appearance="subtle" onClick={openRegister}>
          Open the decision register
        </Button>
      </Inline>

      <ModalTransition>
        {ackOpen ? (
          <Modal onClose={() => setAckOpen(false)}>
            <ModalHeader>
              <ModalTitle>Accept as an exception</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.100">
                <Text>
                  {`Say why ${issueKey} may go against ${verdict.conflicts.map((c) => c.decisionId).join(', ')}. ` +
                    "Your name, date and reason appear on the ticket and in activity for people who can view it. Keep sensitive details out."}
                </Text>
                <Label labelFor="precedent-ack-reason">Reason</Label>
                <TextArea
                  id="precedent-ack-reason"
                  value={reason}
                  placeholder="For example: approved by the architecture group for a two-week spike."
                  onChange={(event) => setReason(String(event.target.value ?? ''))}
                />
                {message ? <Text color="color.text.danger">{message}</Text> : null}
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setAckOpen(false)}>
                Cancel
              </Button>
              <Button appearance="primary" isDisabled={busy || reason.trim().length < 3} onClick={() => void acknowledge()}>
                Accept exception
              </Button>
            </ModalFooter>
          </Modal>
        ) : null}
      </ModalTransition>

      <ModalTransition>
        {proposal ? (
          <Modal onClose={() => setProposal(null)}>
            <ModalHeader>
              <ModalTitle>{`Propose a change to ${proposal.id}`}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Stack space="space.150">
                <Text>
                  {`If ${issueKey} shows that "${proposal.title}" should change, propose a revision. ` +
                    `A reviewer approves it in Precedent's review inbox, and then it replaces ${proposal.id}.`}
                </Text>
                <Stack space="space.050">
                  <Label labelFor="precedent-revision-statement">What the decision should say</Label>
                  <TextArea
                    id="precedent-revision-statement"
                    value={draft.statement}
                    onChange={(event) => setDraft({ ...draft, statement: String(event.target.value ?? '') })}
                  />
                </Stack>
                <Stack space="space.050">
                  <Label labelFor="precedent-revision-rejected">Rejected alternatives</Label>
                  <Textfield
                    id="precedent-revision-rejected"
                    value={draft.rejected}
                    onChange={(event) => setDraft({ ...draft, rejected: String(event.target.value ?? '') })}
                  />
                  <Text size="small" color="color.text.subtle">
                    Comma-separated. A work item that names one is flagged as a likely conflict.
                  </Text>
                </Stack>
                <Stack space="space.050">
                  <Label labelFor="precedent-revision-watch">Watch terms</Label>
                  <Textfield
                    id="precedent-revision-watch"
                    value={draft.watch}
                    onChange={(event) => setDraft({ ...draft, watch: String(event.target.value ?? '') })}
                  />
                </Stack>
                <Stack space="space.050">
                  <Label labelFor="precedent-revision-why">Why should it change?</Label>
                  <TextArea
                    id="precedent-revision-why"
                    value={draft.why}
                    placeholder="For example: session data expires within a day, so the transaction argument does not apply to it."
                    onChange={(event) => setDraft({ ...draft, why: String(event.target.value ?? '') })}
                  />
                </Stack>
                {proposalError ? <Text color="color.text.danger">{proposalError}</Text> : null}
              </Stack>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setProposal(null)}>
                Cancel
              </Button>
              <Button
                appearance="primary"
                isDisabled={busy || draft.why.trim().length < 10 || draft.statement.trim().length < 3}
                onClick={() => void submitProposal()}
              >
                Send for review
              </Button>
            </ModalFooter>
          </Modal>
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
