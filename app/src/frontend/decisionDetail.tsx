// The decision detail view: the full record and its activity, newest first. The activity
// shows every flag, exception and change, including exceptions accepted in AI agents.

import React from 'react';
import {
  Box,
  Button,
  Heading,
  Icon,
  Inline,
  Link,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Stack,
  Text,
  User,
  xcss,
} from '@forge/react';
import type { Decision } from '../shared/types';
import { describeEvent } from '../shared/activity';
import { when } from './format';
import { plural, StatusLozenge } from './registerParts';

const rowStyle = xcss({
  paddingBlock: 'space.075',
  borderBottomWidth: 'border.width',
  borderBottomStyle: 'solid',
  borderBottomColor: 'color.border',
});

// What happened lines up under the actor's name, past the avatar.
const eventStyle = xcss({ paddingInlineStart: 'space.600' });

// Precedent's own events (instant checks) show an app badge where a person's avatar would be,
// sized and inset like the User component's avatar so names line up.
const appActorStyle = xcss({ paddingInlineStart: 'space.050', paddingBlock: 'space.100' });
const appBadgeStyle = xcss({ backgroundColor: 'color.background.brand.bold', borderRadius: '16px', padding: 'space.050' });

const AppActor = () => (
  <Box xcss={appActorStyle}>
    <Inline space="space.100" alignBlock="center">
      <Box xcss={appBadgeStyle}>
        <Inline>
          <Icon glyph="decision" label="" size="medium" color="color.icon.inverse" />
        </Inline>
      </Box>
      <Text as="span">Precedent</Text>
    </Inline>
  </Box>
);

const Field = (props: { label: string; children: React.ReactNode }) => (
  <Stack space="space.025">
    <Text size="small" weight="semibold" color="color.text.subtle">
      {props.label}
    </Text>
    {props.children}
  </Stack>
);

const listOrDash = (items: string[]) => (items.length > 0 ? items.join(', ') : '—');

export const DecisionDetail = (props: {
  decision: Decision;
  busy: boolean;
  onClose: () => void;
  onEdit: (d: Decision) => void;
  onSupersede: (d: Decision) => void;
  onRevoke: (d: Decision) => void;
}) => {
  const d = props.decision;
  const { flagged, acknowledged, dismissed } = d.stats;
  const agentExceptions = d.history.filter((e) => e.type === 'agent-exception').length;
  return (
    <Modal onClose={props.onClose} width="large">
      <ModalHeader>
        <Inline space="space.100" alignBlock="center">
          <ModalTitle>{`${d.id} · ${d.title}`}</ModalTitle>
          <StatusLozenge status={d.status} />
        </Inline>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          <Text>{d.statement}</Text>
          {d.rationale ? (
            <Field label="Why">
              <Text>{d.rationale}</Text>
            </Field>
          ) : null}
          <Inline space="space.400" shouldWrap>
            <Field label="Rejected">
              <Text>{listOrDash(d.rejectedAlternatives)}</Text>
            </Field>
            <Field label="Watch terms">
              <Text>{listOrDash(d.watchTerms)}</Text>
            </Field>
            <Field label="Tags">
              <Text>{listOrDash(d.tags)}</Text>
            </Field>
          </Inline>
          <Inline space="space.400" shouldWrap>
            <Field label="Owner">{d.ownerAccountId ? <User accountId={d.ownerAccountId} /> : <Text>—</Text>}</Field>
            <Field label="Decided">
              <Text>{d.decidedOn ?? '—'}</Text>
            </Field>
            <Field label="Review by">
              <Text>{d.reviewBy ?? '—'}</Text>
            </Field>
            <Field label="Health">
              <Text>{`${plural(flagged, 'flag')} · ${plural(acknowledged, 'exception')} · ${plural(dismissed, 'false alarm')}`}</Text>
            </Field>
          </Inline>
          {d.supersedesId || d.supersededById ? (
            <Text size="small">
              {[d.supersedesId ? `Replaces ${d.supersedesId}.` : '', d.supersededById ? `Replaced by ${d.supersededById}.` : '']
                .filter(Boolean)
                .join(' ')}
            </Text>
          ) : null}
          {d.sourceUrls.length > 0 ? (
            <Field label="Sources">
              <Stack space="space.025">
                {d.sourceUrls.map((url) => (
                  <Link key={url} href={url} openNewTab>
                    {url}
                  </Link>
                ))}
              </Stack>
            </Field>
          ) : null}

          <Stack space="space.050">
            <Heading size="xsmall">Activity</Heading>
            {agentExceptions > 0 ? (
              <Text size="small" color="color.text.subtle">
                {`Includes ${plural(agentExceptions, 'exception')} accepted in AI coding agents or Rovo chat.`}
              </Text>
            ) : null}
            {d.history.length === 0 ? <Text>No activity yet.</Text> : null}
            {d.history.map((event, index) => {
              const line = describeEvent(event);
              return (
                <Box key={`${event.at}-${index}`} xcss={rowStyle}>
                  <Stack space="space.025">
                    <Inline space="space.100" alignBlock="center" shouldWrap>
                      {event.by ? <User accountId={event.by} /> : <AppActor />}
                      <Text as="span" size="small" color="color.text.subtle">
                        {when(event.at) || line.date}
                      </Text>
                    </Inline>
                    <Box xcss={eventStyle}>
                      <Text as="span">
                        {line.text}
                        {line.issueKey ? ' · ' : null}
                        {line.issueKey ? (
                          <Link href={`/browse/${line.issueKey}`} openNewTab>
                            {line.issueKey}
                          </Link>
                        ) : null}
                      </Text>
                    </Box>
                  </Stack>
                </Box>
              );
            })}
            {d.history.length >= 25 ? (
              <Text size="small" color="color.text.subtle">
                Showing the latest 25 events.
              </Text>
            ) : null}
          </Stack>
        </Stack>
      </ModalBody>
      <ModalFooter>
        {d.status === 'Active' ? (
          <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onRevoke(d)}>
            Revoke
          </Button>
        ) : null}
        {d.status === 'Active' ? (
          <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onSupersede(d)}>
            Supersede
          </Button>
        ) : null}
        <Button appearance="subtle" isDisabled={props.busy} onClick={() => props.onEdit(d)}>
          Edit
        </Button>
        <Button appearance="primary" onClick={props.onClose}>
          Close
        </Button>
      </ModalFooter>
    </Modal>
  );
};
