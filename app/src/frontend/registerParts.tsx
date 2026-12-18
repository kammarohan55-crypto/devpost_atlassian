// Building blocks of the register page: the decision form, the tables and cards.

import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  ButtonGroup,
  DatePicker,
  DynamicTable,
  EmptyState,
  ErrorMessage,
  Form,
  FormSection,
  HelperMessage,
  Inline,
  Label,
  Link,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  RequiredAsterisk,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  User,
  useForm,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { Decision, DecisionStatus, Verdict } from '../shared/types';
import { decisionNumber } from '../shared/text';
import { healthSignals, needingAttention } from '../shared/health';

export const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius',
  padding: 'space.200',
});

const STATUS_LOOK: Record<DecisionStatus, 'success' | 'new' | 'default' | 'removed'> = {
  Active: 'success',
  Proposed: 'new',
  Superseded: 'default',
  Revoked: 'removed',
};

export const StatusLozenge = ({ status }: { status: DecisionStatus }) => (
  <Lozenge appearance={STATUS_LOOK[status]}>{status}</Lozenge>
);

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

// ---------------------------------------------------------------------------
// Decision form
// ---------------------------------------------------------------------------

export type FormMode = { kind: 'new' } | { kind: 'edit'; decision: Decision } | { kind: 'supersede'; decision: Decision };

interface FormValues {
  title: string;
  statement: string;
  rationale: string;
  rejectedAlternatives: string;
  watchTerms: string;
  tags: string;
  decidedOn: string;
  reviewBy: string;
  sourceUrls: string;
}

export interface RecheckSummary {
  rechecked: number;
  cleared: number;
  failed: number;
  /** The decisions that left Active, whose conflicts were rechecked. */
  decisionIds?: string[];
}

type SaveResult = { ok: true; decision: Decision; recheck?: RecheckSummary } | { ok: false; error: string };

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One sentence about the work items rechecked after decisions left Active or were deleted. */
export function recheckText(recheck: RecheckSummary | null | undefined, subject?: string): string {
  if (!recheck || recheck.rechecked + recheck.failed === 0) return '';
  const items = plural(recheck.rechecked, 'work item');
  const against = subject ?? (recheck.decisionIds && recheck.decisionIds.length > 0 ? recheck.decisionIds.join(', ') : 'it');
  const cleared = `${recheck.cleared} no longer conflict${recheck.cleared === 1 ? 's' : ''}`;
  const failed = recheck.failed > 0 ? ` ${recheck.failed} could not be read.` : '';
  return ` Rechecked ${items} flagged against ${against}: ${cleared}.${failed}`;
}

const today = () => new Date().toISOString().slice(0, 10);

function defaultsFor(mode: FormMode): FormValues {
  const blank: FormValues = {
    title: '',
    statement: '',
    rationale: '',
    rejectedAlternatives: '',
    watchTerms: '',
    tags: '',
    decidedOn: new Date().toISOString().slice(0, 10),
    reviewBy: '',
    sourceUrls: '',
  };
  if (mode.kind === 'new') return blank;
  const d = mode.decision;
  const shared = {
    rejectedAlternatives: d.rejectedAlternatives.join(', '),
    watchTerms: d.watchTerms.join(', '),
    tags: d.tags.join(', '),
  };
  if (mode.kind === 'supersede') return { ...blank, ...shared, title: `${d.title} (revised)`, statement: d.statement };
  return {
    ...shared,
    title: d.title,
    statement: d.statement,
    rationale: d.rationale,
    decidedOn: d.decidedOn ?? '',
    reviewBy: d.reviewBy ?? '',
    sourceUrls: d.sourceUrls.join(', '),
  };
}

export const DecisionForm = (props: {
  mode: FormMode;
  onClose: () => void;
  onSaved: (decision: Decision, kind: FormMode['kind'], recheck?: RecheckSummary) => void;
}) => {
  const { mode } = props;
  const { register, handleSubmit, getFieldId, formState } = useForm<FormValues>({ defaultValues: defaultsFor(mode) });
  const [error, setError] = useState<string | null>(null);

  const submit = async (values: FormValues) => {
    setError(null);
    const fields = { ...values, supersedesId: mode.kind === 'supersede' ? mode.decision.id : undefined };
    const id = mode.kind === 'edit' ? mode.decision.id : undefined;
    try {
      const result = (await invoke('saveDecision', { id, fields })) as SaveResult;
      if (result.ok) props.onSaved(result.decision, mode.kind, result.recheck);
      else setError(result.error);
    } catch {
      setError('Could not save the decision. Try again.');
    }
  };

  const heading =
    mode.kind === 'new' ? 'Record a decision' : mode.kind === 'edit' ? `Edit ${mode.decision.id}` : `Supersede ${mode.decision.id}`;

  const field = (name: keyof FormValues, label: string, input: React.ReactNode, help?: string, required = false) => (
    <Stack space="space.050">
      <Label labelFor={getFieldId(name)}>
        {label}
        {required ? <RequiredAsterisk /> : null}
      </Label>
      {input}
      {formState.errors[name] ? <ErrorMessage>{`${label} is required.`}</ErrorMessage> : null}
      {help ? <HelperMessage>{help}</HelperMessage> : null}
    </Stack>
  );

  return (
    <Modal onClose={props.onClose} width="large">
      <Form onSubmit={handleSubmit(submit)}>
        <ModalHeader>
          <ModalTitle>{heading}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <FormSection>
            <Stack space="space.150">
              {mode.kind === 'supersede' ? (
                <SectionMessage appearance="information">
                  <Text>{`Saving makes ${mode.decision.id} Superseded. Work items flagged against it are re-checked against the new decision.`}</Text>
                </SectionMessage>
              ) : null}
              {field('title', 'Title', <Textfield {...register('title', { required: true })} placeholder="Stay on PostgreSQL" />, undefined, true)}
              {field(
                'statement',
                'Decision',
                <TextArea {...register('statement', { required: true })} placeholder="All services store their data in PostgreSQL." />,
                'What the team decided, in one or two sentences.',
                true,
              )}
              {field('rationale', 'Why', <TextArea {...register('rationale')} placeholder="One engine to run, back up and secure." />)}
              {field(
                'rejectedAlternatives',
                'Rejected alternatives',
                <Textfield {...register('rejectedAlternatives')} placeholder="MongoDB, DynamoDB" />,
                'Comma-separated. Work that names one of these is flagged as a likely conflict.',
              )}
              {field(
                'watchTerms',
                'Watch terms',
                <Textfield {...register('watchTerms')} placeholder="mongo, mongoose, nosql" />,
                'Other words that signal a conflict. Comma-separated.',
              )}
              {field('tags', 'Tags', <Textfield {...register('tags')} placeholder="database, storage" />, 'Topics, for related-decision matching.')}
              <Inline space="space.200" shouldWrap>
                {field('decidedOn', 'Decided on', <DatePicker {...register('decidedOn')} placeholder="Optional" />)}
                {field('reviewBy', 'Review by', <DatePicker {...register('reviewBy')} placeholder="Optional" />)}
              </Inline>
              {field('sourceUrls', 'Source link', <Textfield {...register('sourceUrls')} placeholder="https://..." />, 'Where the decision was made: a page, ADR or work item.')}
              {error ? (
                <SectionMessage appearance="error">
                  <Text>{error}</Text>
                </SectionMessage>
              ) : null}
            </Stack>
          </FormSection>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={props.onClose}>
            Cancel
          </Button>
          <LoadingButton appearance="primary" type="submit" isLoading={formState.isSubmitting}>
            Save decision
          </LoadingButton>
        </ModalFooter>
      </Form>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Decision table
// ---------------------------------------------------------------------------

const Health = ({ decision }: { decision: Decision }) => {
  const { flagged, acknowledged, dismissed } = decision.stats;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const kinds = new Set(healthSignals(decision, today()).map((signal) => signal.kind));
  return (
    <Stack space="space.050">
      <Text size="small">{`${count(flagged, 'flag')} · ${count(acknowledged, 'exception')} · ${count(dismissed, 'false alarm')}`}</Text>
      <Inline space="space.050" shouldWrap>
        {kinds.has('exceptions') || kinds.has('friction') ? <Lozenge appearance="moved">Revisit?</Lozenge> : null}
        {kinds.has('review-due') ? <Lozenge appearance="new">Review due</Lozenge> : null}
        {kinds.has('false-alarms') ? <Lozenge appearance="default">Tune watch terms</Lozenge> : null}
      </Inline>
    </Stack>
  );
};

/** Decisions whose conflicts say they may need to change: the feedback loop on decisions. */
export const AttentionPanel = (props: { decisions: Decision[]; busy: boolean; onRevise: (d: Decision) => void }) => {
  const entries = needingAttention(props.decisions, today()).slice(0, 3);
  if (entries.length === 0) return null;
  return (
    <SectionMessage appearance="warning" title={`${entries.length === 1 ? '1 decision needs' : `${entries.length} decisions need`} attention`}>
      <Stack space="space.100">
        {entries.map(({ decision, signals }) => (
          <Inline key={decision.id} space="space.100" alignBlock="center" spread="space-between" shouldWrap>
            <Stack space="space.025">
              <Text weight="medium">{`${decision.id} · ${decision.title}`}</Text>
              <Text size="small">{signals.map((signal) => signal.text).join(' ')}</Text>
            </Stack>
            <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onRevise(decision)}>
              Revise
            </Button>
          </Inline>
        ))}
      </Stack>
    </SectionMessage>
  );
};

export const DecisionTable = (props: {
  decisions: Decision[];
  busy: boolean;
  onEdit: (d: Decision) => void;
  onSupersede: (d: Decision) => void;
  onRevoke: (d: Decision) => void;
}) => {
  const head = {
    cells: [
      { key: 'id', content: 'ID', isSortable: true },
      { key: 'decision', content: 'Decision' },
      { key: 'rejected', content: 'Rejected' },
      { key: 'status', content: 'Status' },
      { key: 'owner', content: 'Owner' },
      { key: 'health', content: 'Health' },
      { key: 'actions', content: '' },
    ],
  };
  const rows = props.decisions.map((d) => ({
    key: d.id,
    cells: [
      { key: decisionNumber(d.id), content: <Text weight="bold">{d.id}</Text> },
      {
        key: `${d.id}-decision`,
        content: (
          <Stack space="space.050">
            <Text weight="medium">{d.title}</Text>
            <Text size="small" color="color.text.subtle">
              {d.statement}
            </Text>
            {d.supersededById ? <Text size="small">{`Replaced by ${d.supersededById}`}</Text> : null}
            {d.supersedesId ? <Text size="small">{`Replaces ${d.supersedesId}`}</Text> : null}
          </Stack>
        ),
      },
      { key: `${d.id}-rejected`, content: <Text size="small">{d.rejectedAlternatives.join(', ') || '—'}</Text> },
      { key: `${d.id}-status`, content: <StatusLozenge status={d.status} /> },
      { key: `${d.id}-owner`, content: d.ownerAccountId ? <User accountId={d.ownerAccountId} /> : <Text>—</Text> },
      { key: `${d.id}-health`, content: <Health decision={d} /> },
      {
        key: `${d.id}-actions`,
        content: (
          <ButtonGroup>
            <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onEdit(d)}>
              Edit
            </Button>
            {d.status === 'Active' ? (
              <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onSupersede(d)}>
                Supersede
              </Button>
            ) : null}
            {d.status === 'Active' ? (
              <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onRevoke(d)}>
                Revoke
              </Button>
            ) : null}
          </ButtonGroup>
        ),
      },
    ],
  }));
  return <DynamicTable head={head} rows={rows} rowsPerPage={15} emptyView={<Text>No decisions in this view.</Text>} />;
};

// ---------------------------------------------------------------------------
// Review inbox
// ---------------------------------------------------------------------------

const listOf = (items: string[]) => (items.length > 0 ? items.join(', ') : 'none');

/** "https://x.atlassian.net/browse/PLAT-7" reads as "PLAT-7"; other links as their host and path. */
const linkLabel = (url: string) => {
  const key = /\/browse\/([A-Z][A-Z0-9_]*-\d+)/.exec(url);
  if (key) return key[1];
  return url.replace(/^https?:\/\//, '').slice(0, 60);
};

/** What a proposed revision changes compared with the decision it replaces. */
const RevisionDiff = ({ next, prev }: { next: Decision; prev: Decision }) => {
  const lines: string[] = [];
  if (next.statement !== prev.statement) lines.push(`Was: ${prev.statement}`);
  if (listOf(next.rejectedAlternatives) !== listOf(prev.rejectedAlternatives)) {
    lines.push(`Rejects: ${listOf(prev.rejectedAlternatives)} → ${listOf(next.rejectedAlternatives)}`);
  }
  if (listOf(next.watchTerms) !== listOf(prev.watchTerms)) {
    lines.push(`Watch terms: ${listOf(prev.watchTerms)} → ${listOf(next.watchTerms)}`);
  }
  return (
    <Stack space="space.025">
      <Text size="small" weight="medium">{`Changes ${prev.id} · ${prev.title}`}</Text>
      {lines.map((line) => (
        <Text key={line} size="small" color="color.text.subtle">
          {line}
        </Text>
      ))}
    </Stack>
  );
};

export const InboxList = (props: {
  decisions: Decision[];
  all: Decision[];
  busy: boolean;
  onApprove: (d: Decision) => void;
  onReject: (d: Decision) => void;
  onEdit: (d: Decision) => void;
}) => {
  if (props.decisions.length === 0) {
    return (
      <EmptyState
        header="Nothing to review"
        description="Decisions proposed by the Rovo agent or by coding agents over MCP wait here until a person approves them."
      />
    );
  }
  return (
    <Stack space="space.150">
      {props.decisions.map((d) => (
        <Box key={d.id} xcss={cardStyle}>
          <Stack space="space.100">
            <Inline spread="space-between" alignBlock="center">
              <Text weight="bold">{`${d.id} · ${d.title}`}</Text>
              <Lozenge appearance="new">{d.origin === 'ai' ? 'Proposed by an AI agent' : 'Proposed'}</Lozenge>
            </Inline>
            <Text>{d.statement}</Text>
            {d.rationale ? <Text size="small" color="color.text.subtle">{`Why: ${d.rationale}`}</Text> : null}
            {d.rejectedAlternatives.length > 0 ? <Text size="small">{`Rejects: ${d.rejectedAlternatives.join(', ')}`}</Text> : null}
            {d.watchTerms.length > 0 ? <Text size="small">{`Watch terms: ${d.watchTerms.join(', ')}`}</Text> : null}
            {d.supersedesId ? <Text size="small">{`Replaces ${d.supersedesId} when approved.`}</Text> : null}
            {(() => {
              const prev = d.supersedesId ? props.all.find((x) => x.id === d.supersedesId) : undefined;
              return prev ? <RevisionDiff next={d} prev={prev} /> : null;
            })()}
            <Inline space="space.050" alignBlock="center">
              <Text size="small" color="color.text.subtle">
                Requested by
              </Text>
              {d.createdByAccountId ? <User accountId={d.createdByAccountId} /> : <Text size="small">an agent</Text>}
              <Text size="small" color="color.text.subtle">
                {day(d.createdAt)}
              </Text>
            </Inline>
            {d.sourceUrls.length > 0 ? (
              <Inline space="space.075" alignBlock="center" shouldWrap>
                <Text size="small" color="color.text.subtle">
                  Source
                </Text>
                {d.sourceUrls.map((url) => (
                  <Link key={url} href={url} openNewTab>
                    {linkLabel(url)}
                  </Link>
                ))}
              </Inline>
            ) : null}
            <Inline space="space.100">
              <Button appearance="primary" isDisabled={props.busy} onClick={() => props.onApprove(d)}>
                Approve
              </Button>
              <Button isDisabled={props.busy} onClick={() => props.onEdit(d)}>
                Edit
              </Button>
              <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onReject(d)}>
                Reject
              </Button>
            </Inline>
          </Stack>
        </Box>
      ))}
    </Stack>
  );
};

// ---------------------------------------------------------------------------
// Open conflicts (JQL over the indexed verdict property)
// ---------------------------------------------------------------------------

interface ConflictRow {
  key: string;
  summary: string;
  statusName: string;
  verdict: Verdict | null;
}

type ConflictsResponse = { ok: true; rows: ConflictRow[] } | { ok: false; error: string };

export const ConflictsPanel = () => {
  const [state, setState] = useState<ConflictsResponse | null>(null);
  const load = async () => {
    setState(null);
    try {
      setState((await invoke('openConflicts')) as ConflictsResponse);
    } catch {
      setState({ ok: false, error: 'Could not search for open conflicts.' });
    }
  };
  useEffect(() => {
    void load();
  }, []);

  if (!state) return <Spinner label="Searching work items" />;
  if (!state.ok) {
    return (
      <SectionMessage appearance="warning">
        <Text>{state.error}</Text>
      </SectionMessage>
    );
  }
  const head = {
    cells: [
      { key: 'key', content: 'Work item' },
      { key: 'summary', content: 'Summary' },
      { key: 'verdict', content: 'Verdict' },
      { key: 'decisions', content: 'Decisions' },
      { key: 'status', content: 'Workflow status' },
    ],
  };
  const rows = state.rows.map((r) => ({
    key: r.key,
    cells: [
      { key: `${r.key}-k`, content: <Link href={`/browse/${r.key}`}>{r.key}</Link> },
      { key: `${r.key}-s`, content: <Text>{r.summary}</Text> },
      {
        key: `${r.key}-v`,
        content:
          r.verdict?.status === 'conflict' ? (
            <Lozenge appearance="removed">Conflict</Lozenge>
          ) : (
            <Lozenge appearance="moved">Likely conflict</Lozenge>
          ),
      },
      { key: `${r.key}-d`, content: <Text>{(r.verdict?.conflicts ?? []).map((c) => c.decisionId).join(', ')}</Text> },
      { key: `${r.key}-w`, content: <Text>{r.statusName}</Text> },
    ],
  }));
  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Text>Work items that contradict an active decision and have no accepted exception.</Text>
        <Button appearance="subtle" onClick={() => void load()}>
          Refresh
        </Button>
      </Inline>
      <DynamicTable head={head} rows={rows} rowsPerPage={20} emptyView={<Text>No open conflicts. Nice.</Text>} />
    </Stack>
  );
};
