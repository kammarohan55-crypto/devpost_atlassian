# <img src="docs/assets/precedent-icon-256.png" alt="" width="40" align="top"> Precedent

[![CI](https://github.com/kammarohan55-crypto/devpost_atlassian/actions/workflows/ci.yml/badge.svg)](https://github.com/kammarohan55-crypto/devpost_atlassian/actions/workflows/ci.yml)

**Your team's decisions as guardrails, for people and for AI coding agents.**

An engineer proposes moving sessions to MongoDB. A teammate wants to remove an old MongoDB driver.
Both tickets mention the same database. Only one contradicts the team's decision to stay on PostgreSQL.

Precedent brings that decision and its rationale into Jira, Rovo chat and an AI coding agent's plan.
Built on Forge for [Codegeist 2026](https://codegeist2026.devpost.com/) in Apps for Software Teams.

**Judges:** install from [Try it](#try-it), then follow the [setup and test guide](docs/SETUP.md).
The core Jira walkthrough takes about five minutes and works without Rovo.

## What it does

| Where | What happens |
| --- | --- |
| **Jira work item** | The Precedent row shows a status. Expand it to see the matching decision, rationale and owner. Rejected options and watch terms trigger **Likely conflict** without AI. |
| **Rovo** | **Deep check with Rovo** asks the agent to compare the work with the decision. Review and confirm the save. The panel can then explain why removing the old driver is consistent with the rule. |
| **Workflow** | An optional validator checks the stored verdict on a configured transition. A conflict stays open until someone resolves it. A missing check does not block a transition. |
| **Resolution** | Accept an exception with a reason, dismiss a false alarm for this ticket, or propose a change. The register shows recent activity, including exception notes. |
| **Review inbox** | Review a proposed revision alongside the decision it replaces. Approval activates the replacement and supersedes its predecessor. |
| **Work in progress** | A register change rechecks visible work in batches of up to 20, starting with existing conflicts. Select **Continue recheck** for the next batch. |
| **Coding agents over MCP** | Ask a connected client to call `check-change` on a plan. The tool returns a verdict and guidance. The client can pause, record an explicitly approved exception or propose a decision. |
| **Decision register** | Review health counters and recent activity. **Open conflicts** retrieves up to 50 visible results per page across projects. |

## How it works

The Jira register, Rovo agent and MCP tools use the same decisions in Forge KVS.

```text
Jira event or panel → Instant check ────────┐
                                           ├→ Jira verdict → Panel, JQL and workflow rule
Rovo chat → Deep check → Confirmed save ────┘

Coding agent → MCP check-change → Plan verdict and guidance for the agent
```

- **Matching.** The deterministic check reads the summary, up to 4,000 characters of description and
  labels. Tags help rank related decisions. Rovo can distinguish a migration from a cleanup.
- **Rechecks.** Deep checks store fingerprints of the statement, rejected alternatives and watch terms.
  A change to a cited rule invalidates the old conflict even if the matching keyword disappears.
  A review reference ties confirmation to the reviewer, ticket, saved check and active decisions.
  If these change, run a new Deep check. Older verdicts without fingerprints may need a fresh check too.
- **Hosting.** Forge KVS holds the register. A Jira issue property supplies the status, workflow validator
  and JQL index. The app declares no external fetch permissions and uses no paid model API. Deep checks
  use the site's Rovo. An authorized external MCP client receives tool results and uses its own model.
- **Access.** Agent actions take the actor from Forge context. Issue reads for a person use their Jira
  permissions. Background checks run as the app, and instant verdicts can be stored as the app.
  Decision text and counters are shared across the installation. Jira access checks filter ticket-linked
  events from each decision's latest 25 entries. Review [Privacy](PRIVACY.md) before using real data.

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
Follow the **[setup and test guide](docs/SETUP.md)** on an isolated test site. Allow about five
minutes for the core Jira walkthrough. Sample decisions apply to Setup's sample tickets, manually
labeled `precedent-sample` tickets and free-text plan checks. Use that label for older demo tickets.
Try the optional workflow block before accepting an exception. Rovo and MCP need additional setup.

The [agent skill](skills/precedent/SKILL.md) explains how to check a plan and propose decisions from
[architecture decision records](docs/decisions/README.md). Start with the read-only MCP example in
[step 7](docs/SETUP.md#7-check-a-plan-over-mcp-optional).

## Repo map

| Path | Contents |
| --- | --- |
| [`app/`](app) | The Forge app: `manifest.yml`, backend and Rovo actions in `src/backend/`, UI Kit screens in `src/frontend/`, pure logic and Vitest tests in `src/shared/` |
| [`docs/SETUP.md`](docs/SETUP.md) | Setup and test guide for judges |
| [`docs/decisions/`](docs/decisions/README.md) | Precedent's own architecture decision records, ready to import over MCP |
| [`skills/precedent/`](skills/precedent/SKILL.md) | Agent skill for coding agents that use the Precedent MCP server |
| [`scripts/`](scripts) | `make_icon.py` draws the app icon |
| [`PRIVACY.md`](PRIVACY.md) | What the app stores and who can see it |
| [`.mcp.json`](.mcp.json) | Connects Claude Code in this repository to the Precedent and Atlassian MCP servers |

## Develop

```bash
cd app
npm ci
npm test          # Vitest covers shared logic and service flows with simulated Jira and storage
npm run typecheck
forge login
forge register    # once, in a fork: gives your copy its own app ID
forge lint
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

## Licence

MIT
