# <img src="docs/assets/precedent-icon-256.png" alt="" width="40" align="top"> Precedent

[![CI](https://github.com/kammarohan55-crypto/devpost_atlassian/actions/workflows/ci.yml/badge.svg)](https://github.com/kammarohan55-crypto/devpost_atlassian/actions/workflows/ci.yml)

**Your team's decisions as guardrails, for people and for AI coding agents.**

Teams decide things for good reasons: "stay on PostgreSQL", "public APIs are REST", "deploy only through CI".
Months later, a new work item quietly contradicts that decision, or an AI coding agent rewrites the session
store in MongoDB because nobody told it. Precedent is an Atlassian Forge app that remembers what the team
decided and flags new work that contradicts it, in Jira, in Rovo chat and inside AI coding agents over MCP.

Built for [Codegeist 2026](https://codegeist.devpost.com/) (Apps for Software Teams).

## What it does

| Where | What happens |
| --- | --- |
| **Every Jira work item** | A *Decision check* panel shows, with zero clicks, whether the work item contradicts an active decision. The instant check is deterministic and needs no AI. |
| **Rovo** | *Deep check with Rovo* asks the Precedent agent to judge each candidate decision. It tells "migrate to MongoDB" (conflict) from "remove the old MongoDB driver" (agrees with the decision) and saves the verdict. |
| **Resolution** | Accept an exception (with a reason), mark *not a conflict*, or **propose a change to the decision** right from the work item. Who, when and why is recorded on the work item and in the decision's history. |
| **Work already in flight** | A new decision guards existing work too. When a decision is recorded, approved or edited, Precedent searches open work items for what it rejects and flags the ones that already contradict it. An earlier Rovo verdict gives way to the instant check when a new decision, or a change to what a decision rules out, applies to the work item, so a stale "clear" never hides a conflict. Edits that leave that unchanged (a new owner, a clearer rationale) keep it. |
| **Decisions that evolve** | A proposed change waits in the review inbox with a diff against the current decision. When a reviewer approves it, the old decision is superseded and Precedent rechecks every open conflict it caused, so work it no longer blocks is cleared at once. |
| **Workflow guardrail** | An optional workflow validator blocks *Start work* while a conflict is unresolved. |
| **AI coding agents (MCP)** | Claude Code, Cursor and Rovo Dev call `check-change` before they build. On a likely conflict the agent stops and explains the decision to the developer. If the developer goes ahead anyway, the agent calls `record-exception`: the override is **logged on the decision in Jira** with who, what and why, so an agent can never quietly route around a team decision. Agents can also propose decisions, for example by importing ADR files. |
| **Decision register** | A Jira page with the register, a review inbox for proposed decisions, open conflicts across projects (JQL) and setup. Each decision opens to its full record and **activity**: every flag, exception and change, including exceptions accepted in coding agents. **Decision health** turns conflicts into feedback: "Teams accepted 3 exceptions. Is it still the right call?", "4 false alarms. Tighten its watch terms?", "Its review date has passed." |

## How it works

```
                 ┌────────────── Forge app (Runs on Atlassian, no egress) ──────────────┐
 Jira work item ─┤ trigger + issue panel ──► instant check (rejected options,           │
                 │                            watch terms, tags) ──► issue property      │
                 │                                                   precedent-verdict   │
 Rovo chat ──────┤ Precedent agent ──► check-change / save-verdict ──┘   │               │
                 │                                                       ├─► JQL index   │
 Claude Code ────┤ rovo:mcp ──► check / search / propose / exception    └─► workflow    │
                 │                                                           validator   │
 Jira page ──────┤ register, review inbox, open conflicts, setup ──► Forge KVS (decisions)│
                 └───────────────────────────────────────────────────────────────────────┘
```

- **AI at write time, deterministic at read time.** When a decision is recorded, people (or the Rovo agent,
  or a coding agent's own model) describe what it rejected and which words signal a conflict. Every later
  check is a fast exact match, so it can run on every work item for free. AI runs again only for a Deep check.
- **$0 to run, Runs on Atlassian.** No Forge LLM module, no paid APIs and no egress. Reasoning happens in the site's own Rovo agent, or in the
  coding agent's model when called over MCP. Data stays in Atlassian (Forge KVS and Jira issue properties).
- **Safe with AI inputs.** Action inputs are written by an LLM, so they are never used for authorisation: work
  item keys from the Rovo context win, every Jira call runs as the user, and a verdict can only cite decisions
  that are Active in the register.

### Forge modules

| Module | Key | Purpose |
| --- | --- | --- |
| `rovo:agent` | `precedent-agent` | Answers questions, runs Deep checks, records decisions |
| `action` | `search-decisions`, `check-change`, `get-decision` (GET), `propose-decision`, `record-exception` (CREATE), `save-verdict` (UPDATE), `read-work-item` (GET) | Shared by the agent and the MCP server |
| `rovo:mcp` | `precedent-mcp` | Exposes search, check, get, propose and record-exception to MCP clients |
| `jira:issueContext` | `precedent-context` | The *Decision check* panel, with a status lozenge on every work item |
| `jira:globalPage` | `precedent-register` | Register, review inbox, open conflicts, setup |
| `jira:workflowValidator` | `precedent-guardrail` | Jira expression on the verdict property |
| `jira:entityProperty` | `precedent-verdict-index` | Makes verdicts searchable with JQL |
| `trigger` | `precedent-issue-events` | Checks work items when they are created or edited |

## Try it

**[Install Precedent on your Jira Cloud site](https://developer.atlassian.com/console/install/10c81e9c-6e01-4e2a-a3e2-507001711913?signature=AYABeNnNzjuKUPCM3sCN%2Bro1toIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucByZzfVs0pxRzHMLiaLnUG5QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDENHCd%2By1OIfliWjfgIBEIA7sX7EZrGOl%2BturzbMxykl2Ku%2Fz8GNo8%2BUXCKoNkzAXAC%2BhjmYEtBaxUa6FchM7cAHUjaPptATk5AAafgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFg23A8a%2F6KR1zu9nd2SThLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMLBArhP60KC%2BIcEo9AgEQgDtS0QtHWpp23ZT5jcin03zf72C8O6n2YJt1SHtt%2BzGMiATEqpLqfCTsv1v8ZCfuCmoQraQR0rpCU2XbngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRV4p6gecmj6ngkHjDZz6sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzvrQZopfGd%2BDuxAAACARCAOxfGFxybrQI2zog4FtxZMGqD9rU%2BKTZxOVZnxj8KzYhxYc6qde8VtNcsij9AG0zv2%2Fsuf1LNI0l%2FubgcAgAAAAAMAAAQAAAAAAAAAAAAAAAAACzrgtNwcgXTNe6sqoVaYt%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKJ4x2kx1krhSAU6uD7LFYLa41M2mzRu40hpnlCsqIljIjDb94el1fcI0yuOGs1Nra9VW3V1JbwmibTegumJdDBUKQ%3D&product=jira)** (production build, eligible for Runs on Atlassian).
Then follow **[docs/SETUP.md](docs/SETUP.md)**: about 5 minutes for sample data, a conflict on a work item,
Rovo, the workflow guardrail and MCP.

For coding agents, use the open-source skill file **[skills/precedent/SKILL.md](skills/precedent/SKILL.md)**.

Precedent's own architecture decisions are in **[docs/decisions](docs/decisions/README.md)** as ADRs. A coding agent
imports all five into Precedent's review inbox with one prompt over MCP (setup guide, step 7); we ran exactly that
against the production build.

## Develop

```bash
cd app
npm install
npm test          # Vitest: matcher, verdict, revision, health, JQL and input logic
npm run typecheck
forge lint
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

## Licence

MIT
