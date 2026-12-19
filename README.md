# <img src="docs/assets/precedent-icon-512.png" alt="" width="40" align="top"> Precedent

**Precedent checks Jira tickets and AI coding plans against decisions your team has already made.**

[Watch the 2:53 demo](https://youtu.be/B713eFt0B_U) · [Install on Jira Cloud][install] · [Setup and test guide](docs/SETUP.md) · [Run the tests](#run-the-tests)

[![CI](https://github.com/kammarohan55-crypto/devpost_atlassian/actions/workflows/ci.yml/badge.svg)](https://github.com/kammarohan55-crypto/devpost_atlassian/actions/workflows/ci.yml)
[Codegeist 2026](https://codegeist2026.devpost.com/) · Apps for Software Teams · Atlassian Forge

<a href="https://youtu.be/B713eFt0B_U"><img src="docs/assets/demo.jpg" width="520" alt="Watch Precedent in Jira, Rovo and Claude Code. Move or remove — which ticket would you stop?"></a>

A team decided to keep payment data in PostgreSQL. One ticket proposes moving sessions to MongoDB.
Another removes an unused MongoDB driver. Both mention a rejected database. Only the migration
contradicts **DEC-7**. Precedent flags both, explains the match and keeps a record of how the team
resolves each one.

## Try it

Allow about five minutes for the core demo. Use an isolated Jira Cloud site with an empty Precedent
register, site and Jira admin access and a project where you can create and edit tasks.
The core check works without Rovo. You can also [test locally](#run-the-tests) without a Jira account.

1. [Install Precedent][install] and open **Jira → Apps → Precedent → Setup**.
2. Choose **Load sample data**, select a test project and choose **Create sample work items**.
3. Open each ticket and expand **Precedent** in the right column. Both should show **Likely conflict**
   with **DEC-7 · Stay on PostgreSQL**.
4. Try the two resolutions below. Then open **Decisions → DEC-7 → Details → Activity** to see both outcomes.

| Ticket | Action | Expected result |
| --- | --- | --- |
| **Move** the session store to MongoDB | If testing the [optional workflow rule](docs/SETUP.md#configure-the-guardrail), try the transition first. Then **Accept as exception** and enter a reason. | **Exception accepted** for this ticket. Retry the transition. DEC-7 stays active. |
| **Remove** the leftover MongoDB driver | With Rovo, run **Deep check with Rovo** and confirm a correct verdict. Without Rovo, choose **Not a conflict** on DEC-7. | **Clear** on the cleanup ticket, with the Rovo explanation or manual dismissal. |

See the [full walkthrough](docs/SETUP.md) for permissions, manual test data and troubleshooting.
Sample rules apply to Setup's tickets, tickets marked `precedent-sample` and free-text plans.

## Before a ticket exists

[Connect an MCP client](docs/SETUP.md#7-check-a-plan-over-mcp-optional) to the same sample register.
The three checks in the [Claude Code demo](https://youtu.be/B713eFt0B_U?t=115) use only
`check-change` with a plain-text `changeDescription`. No Jira key or write action is needed.

| Plan | Expected tool result | Decision |
| --- | --- | --- |
| Move the session store to MongoDB | `LIKELY_CONFLICT` | DEC-7 rejects MongoDB. |
| Introduce RabbitMQ for invoice retries | `LIKELY_CONFLICT` | DEC-4 keeps asynchronous events on Kafka. |
| Publish invoice retry events to the existing Kafka topic | `RELATED` with an empty `likelyConflicts` list | DEC-4 still applies. The revised plan follows it. |

The tool returns guidance. The coding agent decides whether to pause. The optional
[agent skill](skills/precedent/SKILL.md) explains how to record an approved exception or propose
[existing architecture decisions](docs/decisions/README.md) for human review.

## How it works

The [Forge manifest](app/manifest.yml) connects the Jira UI, issue events, workflow validator,
Rovo agent and MCP tools. All three surfaces use the same installation's decision register in Forge KVS.

| Follow a feature | Implementation | How to verify |
| --- | --- | --- |
| [Register and sample data](https://youtu.be/B713eFt0B_U?t=15) | [UI Kit register](app/src/frontend/register.tsx) · [Sample decisions and tickets](app/src/shared/sampleData.ts) | [Rovo on, off and unavailable](app/src/frontend/register.test.ts) |
| [Instant check](https://youtu.be/B713eFt0B_U?t=35) | [Jira trigger](app/src/backend/trigger.ts) · [Matcher](app/src/shared/matcher.ts) · [Issue panel](app/src/frontend/context.tsx) | [Matching tests](app/src/shared/matcher.test.ts) |
| [Workflow and exceptions](https://youtu.be/B713eFt0B_U?t=52) | [Verdict logic](app/src/shared/verdict.ts) · [Jira property and search](app/src/backend/jira.ts) | [Verdict tests](app/src/shared/verdict.test.ts) · [Live workflow test](docs/SETUP.md#4-resolve-the-migration) |
| [Rovo review](https://youtu.be/B713eFt0B_U?t=80) and [MCP](https://youtu.be/B713eFt0B_U?t=115) | [Shared actions](app/src/backend/actions.ts) · [Project MCP config](.mcp.json) | [Confirmation, sample isolation and visibility tests](app/src/backend/flows.test.ts) |
| [Proposals and history](https://youtu.be/B713eFt0B_U?t=145) | [Decision details](app/src/frontend/decisionDetail.tsx) · [Service](app/src/backend/service.ts) · [Storage](app/src/backend/store.ts) | [Replacement and recheck tests](app/src/backend/service.test.ts) · [Try a revision](docs/SETUP.md#8-revise-a-decision-last-optional) |

- **Instant checks** compare the summary, up to 4,000 description characters and labels with rejected
  alternatives and watch terms. Tags help rank related decisions. A match needs review.
- **Rovo** can review the context. A review reference ties confirmation to the reviewer, ticket,
  stored verdict and active decisions. A change to a cited rule can invalidate an earlier Deep
  check even if the original keyword no longer matches.
- **Workflow** reads the saved `precedent-verdict` issue property. Only a stored open conflict blocks
  a configured transition. A missing verdict allows it. The same property powers JQL and **Open conflicts**.
- **Revisions** wait in **Review inbox**. Approval supersedes the old decision. Jira rechecks visible
  work in batches of up to 20, starting with open conflicts. Choose **Continue recheck** for the next batch.

### Integration boundaries

The `rovo:mcp` server exposes five of the Rovo agent's seven actions. Clients can search decisions,
get one decision, check a change, propose a decision and record a plan exception. The agent's
`read-work-item` and `save-verdict` actions stay out of the MCP tool list.

The Forge app declares no external fetch permissions. Deep checks use the site's Rovo. An authorized
external MCP client receives tool results. The register and aggregate counts are shared across the
installation. Background checks can run as the app. Jira permissions filter ticket-linked activity.
Read the [privacy notice](PRIVACY.md) before using real data.

## Run the tests

From the repository root with Node.js 24 and npm, run the same checks as [CI](.github/workflows/ci.yml).

```bash
cd app
npm ci
npm run typecheck
npm test
```

The 125 tests cover the matcher, verdicts, register and service flows using simulated Jira and Forge
dependencies. They require no Atlassian login or deployment. Use the [setup guide](docs/SETUP.md)
to test actual Jira transitions, Rovo responses and MCP authentication.

<details>
<summary>Deploy a separate development copy</summary>

With the Forge CLI installed, run these commands from `app/` in your own fork. Replace
`your-site.atlassian.net` with your test site. Register once to give your copy a separate app ID.

```bash
forge login
forge register
forge lint
forge deploy -e development
forge install -e development --site your-site.atlassian.net --product jira
```

The install link and `.mcp.json` in this repository point to the submitted app. Use your own Forge
app ID for a separate MCP deployment.

</details>

[MIT license](LICENSE) · [Privacy](PRIVACY.md) · [Report an issue](https://github.com/kammarohan55-crypto/devpost_atlassian/issues)

[install]: https://developer.atlassian.com/console/install/10c81e9c-6e01-4e2a-a3e2-507001711913?signature=AYABeNnNzjuKUPCM3sCN%2Bro1toIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucByZzfVs0pxRzHMLiaLnUG5QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDENHCd%2By1OIfliWjfgIBEIA7sX7EZrGOl%2BturzbMxykl2Ku%2Fz8GNo8%2BUXCKoNkzAXAC%2BhjmYEtBaxUa6FchM7cAHUjaPptATk5AAafgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFg23A8a%2F6KR1zu9nd2SThLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMLBArhP60KC%2BIcEo9AgEQgDtS0QtHWpp23ZT5jcin03zf72C8O6n2YJt1SHtt%2BzGMiATEqpLqfCTsv1v8ZCfuCmoQraQR0rpCU2XbngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRV4p6gecmj6ngkHjDZz6sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzvrQZopfGd%2BDuxAAACARCAOxfGFxybrQI2zog4FtxZMGqD9rU%2BKTZxOVZnxj8KzYhxYc6qde8VtNcsij9AG0zv2%2Fsuf1LNI0l%2FubgcAgAAAAAMAAAQAAAAAAAAAAAAAAAAACzrgtNwcgXTNe6sqoVaYt%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKJ4x2kx1krhSAU6uD7LFYLa41M2mzRu40hpnlCsqIljIjDb94el1fcI0yuOGs1Nra9VW3V1JbwmibTegumJdDBUKQ%3D&product=jira
