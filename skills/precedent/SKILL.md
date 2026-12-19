---
name: precedent
description: Checks planned changes against the team's recorded decisions (ADRs) through the Precedent MCP server before writing code. Use before adding or swapping a dependency, database, framework, API style, message broker, auth method or deployment step; when the user asks what the team decided about something; and when the user makes a new technical decision worth recording.
---

# Precedent: build what your team decided

Precedent is a Jira app that keeps a register of the decisions a team has made, for example
"DEC-7: Stay on PostgreSQL (rejected MongoDB and DynamoDB)". Its MCP server lets you check a change
before you build it, so you don't undo a decision nobody told you about.

## Tools

| Tool | Use it to |
| --- | --- |
| `check-change` | Check a planned change. Pass `changeDescription` in plain words. |
| `search-decisions` | Answer "what did we decide about X?" |
| `get-decision` | Read one decision (for example `DEC-7`) in full, with its history |
| `propose-decision` | Propose a new decision. It waits for a person to approve it in Jira. |
| `record-exception` | Log that the user goes ahead with a change that contradicts a decision, with their reason |

## 1. Check before you change architecture

Call `check-change` **before** you write code that will:

- add, remove or swap a dependency, library or framework
- add a database, cache, queue, broker or other infrastructure
- change an API style, protocol, authentication or deployment method
- touch payments, card data, security or personal data

Describe the change in one sentence, for example
`changeDescription: "store user sessions in MongoDB instead of PostgreSQL"`.

## 2. Act on the verdict

- **LIKELY_CONFLICT**: stop. Don't write the code yet. Tell the user which decision it contradicts
  (id and title), why the team decided it (rationale) and what it rejected. Ask how to proceed.
  Continue only if the user explicitly accepts the exception. Then, before writing code, call
  `record-exception` with the `decisionId`, the `change` in one sentence and the user's `reason` in
  their words (add `workItemKey` if the branch or task names one). The exception is logged on the
  decision, so the team sees it in Jira. Mention "Exception to DEC-n" and the reason in the commit
  message or pull request. If they want the decision itself to change, offer to call
  `propose-decision` with `supersedesId` set to that decision's id.
- **RELATED**: follow the related decisions, and mention them when they shape your approach.
- **NO_MATCH**: proceed, but skim `otherActiveDecisions` for anything that clearly applies.

A keyword match is not proof. Removing or migrating away from a rejected option agrees with the
decision: say so and carry on.

## 3. Record new decisions

When the user makes a technical decision in the conversation (chooses X over Y, for a reason),
offer to record it with `propose-decision`:

- a short `title` and a one-sentence `statement`
- the `rationale`
- `rejectedAlternatives` and `watchTerms` (lower-case words that would signal a conflict, including
  library and product names), both comma-separated
- `tags`, and `sourceUrl` if the decision lives in a document or pull request

It is saved as Proposed and guards nothing until a person approves it in Jira
(Apps > Precedent > Review inbox).

## 4. Import existing ADRs

To import architecture decision records (for example `docs/adr/*.md`): read each file, skip ADRs
that are superseded or rejected, and call `propose-decision` once per accepted ADR. Then tell the
user to approve them in Jira under Apps > Precedent > Review inbox.

## Setup

1. Install Precedent in Jira, then record decisions or load the sample register (Apps > Precedent > Setup).
2. A site admin turns on the tools: admin.atlassian.com > Apps > Sites > your site > Connected apps >
   Precedent > Tools.
3. In Claude Code, review and approve the Precedent server in this repository's
   [project configuration](../../.mcp.json). Outside this repository, add it once with

   ```bash
   claude mcp add --transport http precedent https://mcp.atlassian.com/forge/10c81e9c-6e01-4e2a-a3e2-507001711913
   ```

   Then sign in with `claude mcp login precedent` (or run `/mcp` inside Claude Code). Your browser opens
   Atlassian's consent page: pick your site and select **Accept**.
4. Copy this folder into your agent's skills folder (for Claude Code: `.claude/skills/precedent/`),
   or paste the snippet below into your `CLAUDE.md` or `AGENTS.md`.

## Snippet for CLAUDE.md or AGENTS.md

```markdown
## Team decisions (Precedent)
Before adding or swapping a dependency, database, framework, API style, broker, auth method or
deployment step, call the Precedent `check-change` tool with a one-line description of the change.
If it returns LIKELY_CONFLICT, stop and ask me before writing code. If I accept the exception, call
`record-exception` with my reason before you continue. When I make a new technical decision, offer to
record it with `propose-decision`.
```
