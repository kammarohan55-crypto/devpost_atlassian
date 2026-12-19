# Precedent setup and test guide

[Watch the 2:53 demo](https://youtu.be/B713eFt0B_U) · [Jira setup](#1-install) · [Workflow rule](#configure-the-guardrail) · [MCP setup](#7-check-a-plan-over-mcp-optional) · [Troubleshooting](#troubleshooting)

**Allow about five minutes for steps 1–4.** Steps 5–6 show how to dismiss a false alarm and verify
both outcomes. Rovo, workflow changes and an MCP client are optional and take extra setup.
Without admin access, you can [run the tests locally](../README.md#run-the-tests) or follow the
[code and test links](../README.md#how-it-works) alongside the demo.

**Choose a test site.** You'll need a Jira Cloud site admin to install the app, a Jira administrator
to load the sample, and a project where you can create and edit tasks. One person can have all three
permissions. Use a company-managed test project if you want to try the workflow rule.

> Use fictional data on an isolated site. **Create sample work items** marks both tickets automatically.
> On Jira tickets, sample rules only apply to marked items or ones labeled `precedent-sample`.
> Free-text plan checks include sample rules. Decision text and aggregate counts are shared across
> the installation. Ticket-linked activity requires access to that ticket. See [Privacy](../PRIVACY.md).

## 1. Install

1. Open the [install link][install].
2. Pick the test site and select **Install**. Review and accept the requested permissions for Jira work
   item reads and writes and app storage.

## 2. Load the sample register

1. In Jira, go to **Apps → Precedent → Setup** and select **Load sample data**. This needs an empty
   register. If the site already has decisions, use a fresh test installation.
2. The Acme Payments register has ten decisions. **Decisions** initially shows eight active records,
   including **DEC-7 · Stay on PostgreSQL**. Open **Details** to see why the team rejected MongoDB
   and DynamoDB. DEC-2 is in **History** and DEC-10 is a sample proposal in **Review inbox**.

## 3. Compare two tickets

In **Setup**, pick a simple test project and select **Create sample work items**. Use the two new
keys from your site throughout this guide. They will differ from the ones in the demo.
The instant check matches rejected alternatives and watch terms without calling an AI model.

| Work item | Why the distinction matters |
| --- | --- |
| Move the session store to MongoDB | The plan introduces a database DEC-7 rejected. |
| Remove the leftover MongoDB driver from billing-service | The cleanup follows DEC-7 even though it mentions MongoDB. |

Open the **Move** ticket and scroll down the right column. Depending on the Jira layout, **Precedent**
appears under **Apps** or just below **Automation**. Its row should show **Likely conflict**.
Expand it to see the match, owner and rationale. Both tickets should match DEC-7.
Leave the warning on **Remove** open for step 5.

To check the results independently, run this optional JQL query in Jira. Once Jira finishes
indexing, both new keys should appear in the results.

```jql
issue.property[precedent-verdict].open = "yes" ORDER BY updated DESC
```

If the project list is empty or creation fails, see [Troubleshooting](#troubleshooting).
For manual tests, create tasks with those titles and add the Jira label `precedent-sample` to both.
Tickets made by older versions also need the label. Reopen **Precedent** and choose **Re-check**.

## 4. Resolve the migration

**Optional workflow test, before accepting anything.** If you want to see Jira block the move,
[configure the guardrail](#configure-the-guardrail) on the test workflow now. With the conflict still
open, try moving **Move** to **In Progress**. Jira should refuse and direct you to Precedent.
Without that validator you can go straight to the panel.

1. Expand **Precedent** on **Move**. Choose **Accept as exception**, enter “Two-week spike with synthetic
   data only” and select **Accept exception**.
2. Verify **Exception accepted** and the recorded reason. If you tried the blocked transition, repeat
   it on the same key. The Precedent rule should now allow it.
3. Leave DEC-7 active and unchanged through step 7. An exception applies to this ticket. It has no automatic
   expiration, even if the reason mentions a time limit.

## 5. Clear the false alarm

Open **Remove** and expand **Precedent**. Expect **Likely conflict** again.

- **With Rovo** select **Deep check with Rovo**. The Precedent agent should recognize that removing the
  driver agrees with DEC-7. Review **Save decision verdict** and select **Confirm selected** if correct.
  Check Jira for **Clear**, **Deep check by Rovo** and the explanation. Reopen the panel if chat collapsed it.
- **Without Rovo** choose **Not a conflict** on the DEC-7 card. Check for **Clear** and
  **Marked not a conflict** on this ticket. The instant check, exception and optional workflow rule still work.

If Rovo is on and chat does not open, widen the browser to about 1280 pixels or more. Alternatively open **Ask Rovo**,
choose **Precedent** and ask “Deep check KEY against our decisions and save the verdict.” Substitute the
cleanup ticket's key. The agent supplies a **Review reference**. Leave it unchanged. If the ticket,
active decisions or saved verdict change before confirmation, start a fresh Deep check.

## 6. Check the results in Jira

Return to **Apps → Precedent → Decisions → DEC-7 → Details**. Under **Health** and **Activity**, look for
the migration exception and the cleanup dismissal. Each decision keeps the latest 25 events.
Ticket activity can be hidden if Jira cannot verify your access. **Review inbox** shows pending proposals.
**Open conflicts** shows up to 50 visible results at a time. Use **Load more conflicts** for the next
page or **Refresh** after Jira indexes changes.

If you ran the [JQL query in step 3](#3-compare-two-tickets), run it again. Both keys should
disappear after resolution and indexing. Other open conflicts may still appear.

## 7. Check a plan over MCP (optional)

1. A site or organization admin enables [external MCP access](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)
   for this installation. Go to **admin.atlassian.com → Apps → Sites → your site → Connected apps**.
   Find **Precedent → View app details → Tools**. Select **Enable tools** for external MCP clients.
2. Use a supported client. In Claude Code, this repository's `.mcp.json` already includes Precedent.
   Review and approve that server in the project. Outside the repository, add it once with

   ```bash
   claude mcp add --transport http precedent https://mcp.atlassian.com/forge/10c81e9c-6e01-4e2a-a3e2-507001711913
   ```

3. Sign in with `claude mcp login precedent` or use `/mcp` in Claude Code and select **precedent**.
   Review the Atlassian consent screen and choose the same test site. The external client receives tool results.
4. In a fresh chat, send this read-only request without a Jira key.

   > Use only Precedent's check-change tool with changeDescription “Move the session store to MongoDB”.
   > Show the verdict, decision ID and rationale. Stop if it conflicts. Do not edit files or record anything.

   Open the tool result and check `verdict` and the decision IDs. The exception from step 4 applies
   only to that Jira ticket. Repeat with the next two plans to [replay the demo](https://youtu.be/B713eFt0B_U?t=115).

| `changeDescription` | `verdict` | What to check in the response |
| --- | --- | --- |
| Move the session store to MongoDB | `LIKELY_CONFLICT` | `likelyConflicts` includes DEC-7. |
| Introduce RabbitMQ for invoice retries | `LIKELY_CONFLICT` | `likelyConflicts` includes DEC-4. |
| Publish invoice retry events to the existing Kafka topic | `RELATED` | `likelyConflicts` is empty and `relatedDecisions` includes DEC-4. |

For ongoing use, the [agent skill](../skills/precedent/SKILL.md) explains how to check before coding.
The client decides when to invoke a tool. With explicit permission, `record-exception` logs a plan and
reason in decision activity. It does not clear a Jira ticket. `propose-decision` can put a decision or an
imported architecture decision record (ADR) into **Review inbox**. Neither write is needed here.

## 8. Revise a decision last (optional)

This changes the sample rule for all sample tickets and free-text plan checks. Finish earlier steps first.

1. Create a **new** work item titled “Try MongoDB for temporary sessions”, add the label
   `precedent-sample` and open its DEC-7 warning.
2. Choose **Propose a change**. Allow MongoDB for temporary sessions in the statement, remove
   “MongoDB” from rejected alternatives and “mongo” from watch terms, explain why, then **Send for review**.
3. In **Apps → Precedent → Review inbox**, find the revision that says it replaces DEC-7. Check the diff
   and source ticket. Select **Approve** only if the replacement link is present. Check **History** for
   the superseded DEC-7 and **Decisions** for its active replacement.
4. Check the recheck summary and the new ticket. Expand **Precedent** and select **Re-check** if necessary.

The instant check uses the configured terms. Removing “MongoDB” removes that keyword warning for the
sample. Rovo can consider the narrower exception in the statement. A new replacement of a sample
decision is also a sample and is included when an admin removes the sample.

## Configure the guardrail

Use a company-managed test workflow you have permission to edit. A shared workflow can affect other projects.

1. Open **Project settings → Workflows → Edit workflow**. Select the transition to **In Progress**
   (often **Any status → In Progress**).
2. Under **Rules**, select **+** beside **Validate details**, choose **Precedent decision guardrail**,
   then **Select → Add → Update workflow**.
3. Return to [step 4](#4-resolve-the-migration). The validator reads the saved verdict on this transition.
   It blocks a stored open conflict. It does not wait for an in-progress check.

## Troubleshooting

- **No project or a creation error?** Check permissions, reload Setup and try a project with a standard
  Task type. For **Project lookup failed**, check access and reload the page. If there are no projects, use
  **Open Projects** to create one. If your project requires extra fields, check which tickets already
  exist and create only the missing tasks manually using the titles and label in step 3.
  If a check failed after creation, use the displayed ticket links and **Re-check**. Do not create duplicates.
- **No panel or stale result?** Expand **Apps** in the work item. On narrow screens look below the
  description. Expand **Precedent**, choose **Re-check** and refresh Jira. Check edit access if saving fails.
  If a previous Deep check appears out of date, run a new Deep check.
- **Workflow test already resolved?** If DEC-7 is still active and unchanged, create a fresh migration
  task with the label `precedent-sample` and verify **Likely conflict** before retrying. Check the workflow assigned to that task type.
- **MCP shows no site?** Check step 7 on the same installation. For a pending server approval, review
  the project server in Claude Code and reconnect.
- **How much work is rechecked?** A register change starts a batch of up to 20 visible items, prioritizing
  existing conflicts. Select **Continue recheck** until finished, or **Retry search** after a search error.
  Permissions, indexing and failed requests can leave other items unchanged. Check individual items in their panels.
- **Finished testing?** In Setup, **Remove sample data** removes sample decisions. It leaves Jira tickets
  in place. Continue through the cleanup batches and re-check any remaining blocked tickets.
  **Start over** permanently deletes all decisions and their history, including real records. Neither
  action is required for this walkthrough.

[install]: https://developer.atlassian.com/console/install/10c81e9c-6e01-4e2a-a3e2-507001711913?signature=AYABeNnNzjuKUPCM3sCN%2Bro1toIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucByZzfVs0pxRzHMLiaLnUG5QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDENHCd%2By1OIfliWjfgIBEIA7sX7EZrGOl%2BturzbMxykl2Ku%2Fz8GNo8%2BUXCKoNkzAXAC%2BhjmYEtBaxUa6FchM7cAHUjaPptATk5AAafgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFg23A8a%2F6KR1zu9nd2SThLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMLBArhP60KC%2BIcEo9AgEQgDtS0QtHWpp23ZT5jcin03zf72C8O6n2YJt1SHtt%2BzGMiATEqpLqfCTsv1v8ZCfuCmoQraQR0rpCU2XbngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRV4p6gecmj6ngkHjDZz6sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzvrQZopfGd%2BDuxAAACARCAOxfGFxybrQI2zog4FtxZMGqD9rU%2BKTZxOVZnxj8KzYhxYc6qde8VtNcsij9AG0zv2%2Fsuf1LNI0l%2FubgcAgAAAAAMAAAQAAAAAAAAAAAAAAAAACzrgtNwcgXTNe6sqoVaYt%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKJ4x2kx1krhSAU6uD7LFYLa41M2mzRu40hpnlCsqIljIjDb94el1fcI0yuOGs1Nra9VW3V1JbwmibTegumJdDBUKQ%3D&product=jira
