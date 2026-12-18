# Precedent: build guide for Claude Code

Read this first in every session. The full hackathon context (rules, judging, links) is in
`CODEGEIST_2026_CONTEXT.md`, which is gitignored. Read it only when you need a rule, date or link.
The living plan is the Claude Doc "Codegeist 2026 — Win Plan":
https://claude.ai/artifact/RstJXvkj5tdUoCEwgHSbTm

## What we're building

**Precedent** is a Forge app that remembers what a team has already decided. It flags new work
that contradicts a past decision: in Jira, in Rovo chat, and in AI coding agents over MCP.

- Pitch: "Your team's decisions as guardrails, for people *and* AI coding agents."
- Hackathon: Atlassian **Codegeist 2026** (Devpost). Category: **Apps for Software Teams**.
- Bonus targets: **MCP** (main), **Rovo Agents**, **Teamwork Graph**. We skip the Marketplace bonus.
- Deadline: 22 Dec 2026, 12:00 PT (23 Dec, 01:30 IST). Internal submit date: **19 Dec**.
- Owner: Rohan (RVCE student). He prefers direct, complete execution and clean, fast-to-scan output.

## Hard rules

1. **$0 budget.** Never add the Forge `llm` module (Forge LLMs bill from the first token) or any paid
   API. All AI reasoning happens in our **Rovo agent** on the site's own Rovo.
2. **No external egress** unless Rohan agrees. All data stays on Atlassian.
3. **Secrets:** `.env` is gitignored. Never print, log or commit tokens. The repo is **public**.
4. **Private notes** (strategy, spike notes) go in `notes/` or `CODEGEIST_2026_CONTEXT.md`. Both are gitignored.
5. **Teamwork Graph:**
   - Use only `api.asUser().requestTeamworkGraph()` (backend) or the `requestTeamworkGraph` bridge (frontend).
   - Declare one scope per object type, e.g. `read:graph:issue:jira`. A missing scope returns
     **empty results, not an error**.
   - Check both `data` and `errors`; HTTP 200 can carry an error.
   - Operation names follow `company_operation` (e.g. `precedent_teamMembers`).
   - Pages hold 25 rows. Back off on rate limits.
6. **Rovo actions:**
   - Inputs are LLM-generated, so never trust them for authorisation. Take the user from `context`.
   - Keep replies under 1 MB and under about 5 s. Heavy work goes to async events.
   - Agents run from **automation** won't call CREATE, UPDATE, DELETE or TRIGGER actions. There, use
     `{{agentResponse}}` in later rule steps instead.
7. **Scope or permission changes** are a major version: run `forge deploy`, then `forge install --upgrade`.
8. **Judge-proof:**
   - Every feature must work after a fresh install from the share link on a *different* site.
   - Without Rovo enabled (`rovo.isEnabled()` is false), the non-AI features must still work, with a clear notice.

## Architecture (as built, Dec 2026)

| Piece | Key | Purpose |
| --- | --- | --- |
| `action` (GET) | `search-decisions`, `check-change`, `get-decision`, `read-work-item` | Read decisions; check a work item or a free-text change (`changeDescription`) |
| `action` (CREATE) | `propose-decision`, `record-exception` | Agent or MCP client proposes a decision (status Proposed, origin `ai`), or logs a user's go-ahead despite a conflict (`agent-exception` event) |
| `action` (UPDATE) | `save-verdict` | Agent stores its Deep check verdict on a work item |
| `rovo:agent` | `precedent-agent` | Jobs: answer questions, Deep check, record decisions |
| `rovo:mcp` | `precedent-mcp` | Exposes search, check, get, propose and record-exception to Claude Code, Cursor, Rovo Dev and Rovo Studio |
| `jira:issueContext` (UI Kit) | `precedent-context` | Instant check (no AI), status lozenge via `dynamicProperties`, Deep check (`rovo.open`), accept exception, not a conflict |
| `jira:globalPage` (UI Kit) | `precedent-register` | Register, decision detail with activity, review inbox, open conflicts (JQL), setup with sample data |
| `jira:workflowValidator` | `precedent-guardrail` | Expression `issue.properties?.['precedent-verdict']?.open != 'yes'` |
| `jira:entityProperty` | `precedent-verdict-index` | JQL over `open`, `status`, `decisionIdsText` |
| `trigger` | `precedent-issue-events` | Issue created or text edited: instant check (`ignoreSelf`) |
| Forge KVS | `decision:DEC-n`, `meta:next-decision-number`, `flagged:DEC-n:KEY`, `deep-request:KEY` | Storage (`storage:app`). No Forge SQL. Flag markers count each work item once per decision. |

**Code:** pure logic in `app/src/shared/` (tested with Vitest), backend in `app/src/backend/`
(`service.ts` holds the business operations), UI in `app/src/frontend/`.

**Decision record:** `id` (DEC-n), `title`, `statement`, `rationale`, `rejectedAlternatives`, `watchTerms`, `tags`,
`status` (Proposed, Active, Superseded, Revoked), `ownerAccountId`, `decidedOn`, `reviewBy`, `sourceUrls`,
`supersedesId`, `supersededById`, `origin` (human, ai, sample), `sample`, `stats` (flagged, acknowledged,
dismissed), `history` (last 25 events).

**Verdict:** issue property `precedent-verdict`, version 2: `{ status: "clear" | "likely" | "conflict",
source: "instant" | "deep", checkedAt, checkedBy, textHash, conflicts: [{ decisionId, title, reason, matchedTerm }],
related, dismissed, acknowledged, acknowledgedIds, acknowledgedBy, acknowledgedAt, acknowledgedReason,
open: "yes" | "no", decisionIdsText, summary, judged }`. A Deep check verdict is kept while the text hash is
unchanged, every cited decision is still Active, and no Active decision that is new or changed what it rules out
after the check would newly flag the work item (`deepVerdictStale`; `judged` holds a fingerprint of the statement,
rejected alternatives and watch terms of each decision Rovo judged).

**Conflict check:**

1. **Instant, no AI:** a work item that names a rejected alternative or watch term of an Active decision is
   *likely*; tag and keyword overlap is *related*.
2. **Deep check:** the Rovo agent labels candidates CONFLICTS, RELATED or UNRELATED, then calls `save-verdict`.
3. **Resolve and enforce:** accept an exception or dismiss in the panel; the validator and JQL read `open`.
4. **Existing work:** recording, approving or editing a decision runs `recheckWorkItems`: it rechecks the open
   conflicts that cite retired decisions and searches open work items (`text ~` JQL from `shared/jql.ts`) for what
   the new or edited decision rejects, at most 20 items. Loading the sample data skips the search on purpose.

## Repo layout

| Path | Contents |
| --- | --- |
| `app/` | The Forge app root (`manifest.yml`, `package.json`, `src/`, `static/`). **Run every `forge` command from here.** |
| `skills/` | Open-source `skills/precedent/SKILL.md` for coding agents using our MCP server |
| `scripts/` | Seed demo data, helpers |
| `docs/` | Judge setup guide, architecture notes (public) |
| `notes/` | Private notes (gitignored) |

## Workflow

- **Daily loop:** `forge deploy`, `forge install --demo-site` (first time) or `forge install --upgrade`,
  then `forge logs`. Use `forge tunnel` for fast UI iteration.
- **Environments:** `development` day to day. `production` only for the judge build, from December.
- **Tests:** Vitest for pure logic (matching, verdict parsing, scoring). Run them before every deploy.
- **Skills to use:**
  - `forge-skills`:
    - forge-app-builder for new modules
    - forge-debugger on any error
    - forge-app-review and forge-security-review before the 8 Dec freeze
  - `superpowers`: plan, then TDD, then verify before claiming done.
- **Commits:** small, with clear messages. Push to `origin main`.
- **Demo data:** the fictional company "Acme Payments". The headline decision: "stay on PostgreSQL, reject
  MongoDB" (DEC-7).

## Current phase: final build and submission

Deadline **Wed 23 Dec 2026, 01:30 IST**. The running log and status live in `notes/progress.md` (read it first).
Spikes were skipped; the app was built directly on 17 Dec. Not built: `rovo:skill`, Teamwork Graph, Confluence
capture, automation. `app.rovo` metadata needs Forge CLI 16 (Node 24.22.1+); add it before 5 Jan 2027.

## Milestones

| Date | Gate |
| --- | --- |
| 13 Nov | Spikes pass |
| 17 Nov | Build Session Q&A (22:30 IST) |
| 27 Nov | End-to-end MVP |
| 4 Dec | Bonus features done |
| 8 Dec | Feature freeze |
| 12 Dec | Judge dry run on the second site |
| 18 Dec | Video public |
| 19 Dec | Submitted |

## Key docs

- Rovo agent: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/
- Action: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
- Skill: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-skill/
- MCP: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/
- Teamwork Graph API: https://developer.atlassian.com/platform/teamwork-graph/call-the-teamwork-graph-api/
  (scopes: /platform/teamwork-graph/scopes/)
- Bridge `rovo.open`: https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/rovo/
- Workflow validator: https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-workflow-validator/
- Multi-app compatibility: https://developer.atlassian.com/platform/forge/app-compatibility/
- Share link: https://developer.atlassian.com/platform/forge/distribute-your-apps/
- Limits: https://developer.atlassian.com/platform/forge/limits-invocation/
