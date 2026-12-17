# Precedent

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
| **Resolution** | Accept an exception (with a reason), mark *not a conflict*, or supersede the decision. Who, when and why is recorded on the work item and in the decision's history. |
| **Workflow guardrail** | An optional workflow validator blocks *Start work* while a conflict is unresolved. |
| **AI coding agents (MCP)** | Claude Code, Cursor and Rovo Dev call `check-change` before they build. On a likely conflict the agent stops and explains the decision to the developer. Agents can also propose decisions, for example by importing ADR files. |
| **Decision register** | A Jira page with the register, a review inbox for AI-proposed decisions, open conflicts across projects (JQL), decision health ("challenged 4 times, revisit?") and setup. |

## How it works

```
                 ┌────────────── Forge app (Runs on Atlassian, no egress) ──────────────┐
 Jira work item ─┤ trigger + issue panel ──► instant check (rejected options,           │
                 │                            watch terms, tags) ──► issue property      │
                 │                                                   precedent-verdict   │
 Rovo chat ──────┤ Precedent agent ──► check-change / save-verdict ──┘   │               │
                 │                                                       ├─► JQL index   │
 Claude Code ────┤ rovo:mcp ──► check-change / search / propose          └─► workflow    │
                 │                                                           validator   │
 Jira page ──────┤ register, review inbox, open conflicts, setup ──► Forge KVS (decisions)│
                 └───────────────────────────────────────────────────────────────────────┘
```

- **AI at write time, deterministic at read time.** When a decision is recorded, people (or the Rovo agent,
  or a coding agent's own model) describe what it rejected and which words signal a conflict. Every later
  check is a fast exact match, so it can run on every work item for free. AI runs again only for a Deep check.
- **$0 to run.** No Forge LLM module and no paid APIs. Reasoning happens in the site's own Rovo agent, or in the
  coding agent's model when called over MCP. Data stays in Atlassian (Forge KVS and Jira issue properties).
- **Safe with AI inputs.** Action inputs are written by an LLM, so they are never used for authorisation: work
  item keys from the Rovo context win, every Jira call runs as the user, and a verdict can only cite decisions
  that are Active in the register.

### Forge modules

| Module | Key | Purpose |
| --- | --- | --- |
| `rovo:agent` | `precedent-agent` | Answers questions, runs Deep checks, records decisions |
| `action` | `search-decisions`, `check-change`, `get-decision` (GET), `propose-decision` (CREATE), `save-verdict` (UPDATE), `read-work-item` (GET) | Shared by the agent and the MCP server |
| `rovo:mcp` | `precedent-mcp` | Exposes search, check, get and propose to MCP clients |
| `jira:issueContext` | `precedent-context` | The *Decision check* panel, with a status lozenge on every work item |
| `jira:globalPage` | `precedent-register` | Register, review inbox, open conflicts, setup |
| `jira:workflowValidator` | `precedent-guardrail` | Jira expression on the verdict property |
| `jira:entityProperty` | `precedent-verdict-index` | Makes verdicts searchable with JQL |
| `trigger` | `precedent-issue-events` | Checks work items when they are created or edited |

## Try it

See **[docs/SETUP.md](docs/SETUP.md)** for the step-by-step guide (install, sample data, Rovo, guardrail, MCP).

For coding agents, use the open-source skill file **[skills/precedent/SKILL.md](skills/precedent/SKILL.md)**.

## Develop

```bash
cd app
npm install
npm test          # Vitest: matcher, verdict and input logic
npm run typecheck
forge lint
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

## Licence

MIT
