# Precedent: setup and test guide

This guide takes about 5 minutes. Steps 1 to 4 need nothing but a Jira Cloud site. Steps 5 to 7 are
optional and show the AI and enforcement layers.

**You need:** a Jira Cloud site where you are a site admin. For step 5, Rovo must be on for the site.
For step 6, a company-managed project.

## 1. Install

1. Open the [install link](https://developer.atlassian.com/console/install/10c81e9c-6e01-4e2a-a3e2-507001711913?signature=AYABeNnNzjuKUPCM3sCN%2Bro1toIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucByZzfVs0pxRzHMLiaLnUG5QAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDENHCd%2By1OIfliWjfgIBEIA7sX7EZrGOl%2BturzbMxykl2Ku%2Fz8GNo8%2BUXCKoNkzAXAC%2BhjmYEtBaxUa6FchM7cAHUjaPptATk5AAafgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFg23A8a%2F6KR1zu9nd2SThLAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMLBArhP60KC%2BIcEo9AgEQgDtS0QtHWpp23ZT5jcin03zf72C8O6n2YJt1SHtt%2BzGMiATEqpLqfCTsv1v8ZCfuCmoQraQR0rpCU2XbngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAXRV4p6gecmj6ngkHjDZz6sAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzvrQZopfGd%2BDuxAAACARCAOxfGFxybrQI2zog4FtxZMGqD9rU%2BKTZxOVZnxj8KzYhxYc6qde8VtNcsij9AG0zv2%2Fsuf1LNI0l%2FubgcAgAAAAAMAAAQAAAAAAAAAAAAAAAAACzrgtNwcgXTNe6sqoVaYt%2F%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKJ4x2kx1krhSAU6uD7LFYLa41M2mzRu40hpnlCsqIljIjDb94el1fcI0yuOGs1Nra9VW3V1JbwmibTegumJdDBUKQ%3D&product=jira).
2. Pick your site and select **Install**. Accept the permissions (read and write Jira work items, app storage).

## 2. Load the sample register

1. In Jira, open **Apps** in the left sidebar, then **Precedent**.
2. Select the **Setup** tab, then **Load sample data**.

You now have 10 decisions from "Acme Payments", a fictional payments company. The headline is
**DEC-7: Stay on PostgreSQL**, which rejected MongoDB and DynamoDB. One decision (DEC-10) waits in the
**Review inbox**, as if an AI agent had proposed it.

## 3. See a conflict on a work item

1. Still on **Setup**, under *2. See it on a work item*, pick any project and select **Create sample work items**.
   This creates two work items:
   - "Move the session store to MongoDB" (contradicts DEC-7)
   - "Remove the leftover MongoDB driver from billing-service" (a false alarm, see step 5)

   You can also create your own work item that mentions MongoDB, GraphQL, RabbitMQ or a manual deploy.
2. Open "Move the session store to MongoDB". In the right column, under **Apps**, the **Precedent** row
   shows the lozenge **Likely conflict**. Select it to expand the panel and see DEC-7, why the team
   decided it, and who owns it.

No AI was used: the instant check matches the options a decision rejected and its watch terms.

## 4. Resolve it

In the panel, pick one:

- **Accept as exception**: give a reason (for example "approved spike, two weeks"). Your name, the date and
  the reason are saved on the work item and in DEC-7's history. The panel shows **Exception accepted**.
- **Not a conflict**: dismisses DEC-7 for this work item only.
- **Propose a change**: when the work item shows that the decision itself should change. Edit what the
  decision should say, its rejected alternatives and watch terms, and say why. For example, allow MongoDB
  for short-lived session data only: remove "MongoDB" from the rejected alternatives and "mongo" from the
  watch terms. The revision goes to the review inbox.

Then open **Apps > Precedent**:

- **Review inbox**: your proposed change waits here, with a diff against DEC-7 and a link to the work item.
  Select **Approve**. The revision replaces DEC-7, and Precedent rechecks every open conflict DEC-7 caused.
  The message says how many work items no longer conflict, and the work item is cleared without anyone
  opening it. (DEC-10 also waits here, as if an AI agent had proposed it.)
- **Decisions**: the register, with each decision's health: flags, exceptions and false alarms.
  **Needs attention** turns them into feedback, for example "Teams accepted 3 exceptions. Is it still the
  right call?". In the sample, DEC-4's review date has passed. Use **Revise** or **Supersede** to replace a
  decision. Select a decision's id or **Details** to see its full record and **activity**: every work item it
  flagged, each exception with its reason, and every change, with who and when.
- **Open conflicts**: every work item with an unresolved conflict, across projects (JQL over the verdict).
- **Record a decision**: a new decision also guards work already in flight. When you record, approve or
  edit a decision, Precedent searches open work items for what it rejects and flags the ones that already
  contradict it; the message says how many. (Loading the sample data skips this on purpose, so the fictional
  Acme decisions never flag your real work.)

## 5. Deep check with Rovo (needs Rovo)

1. Open "Remove the leftover MongoDB driver from billing-service". The keyword check flags it, because it
   mentions MongoDB.
2. Select **Deep check with Rovo**. Rovo chat opens beside the work item with the Precedent agent.
   Rovo asks you to confirm "Save decision verdict": select **Confirm selected**.
3. The agent sees that removing MongoDB agrees with DEC-7, and saves the verdict **clear** with a
   one-line explanation. An open panel updates by itself within a few seconds and shows
   *Deep check by Rovo*. If the panel closed when Rovo opened, select the **Precedent** row again.

Rovo chat needs a browser window about 1280 px wide or more. If nothing opens, widen the window, or open
**Ask Rovo** in the top bar, pick **Precedent** and ask "Deep check" followed by the work item key.

You can also chat with the agent: open Rovo, pick **Precedent**, and ask "What have we decided about databases?"

If Rovo is off, the panel says so and hides the Deep check button. Everything else still works.

## 6. Block risky transitions (optional, company-managed project)

1. Open the project's **Project settings > Workflows** and select **Edit workflow**.
2. Select the transition into *In Progress* (in a simplified workflow: *Any status → In Progress*).
   In the side panel, under **Rules**, select **+** next to **Validate details**, pick
   **Precedent decision guardrail**, then **Select** and **Add**.
3. Select **Update workflow**.
4. Try to move "Move the session store to MongoDB" to *In Progress*. Jira refuses: *"Precedent: this work
   item contradicts a team decision…"*. Accept an exception in the panel, then try again: it moves.

## 7. Connect an AI coding agent over MCP (optional)

1. A site admin turns on Precedent's tools at **admin.atlassian.com**:
   **Apps > Sites > your site > Connected apps**, search for **Precedent**, select **View app details**,
   scroll to **Tools**, and select **Enable tools** next to *Expose tools to MCP-compatible apps*.
2. In a terminal with Claude Code (the `.mcp.json` in this repository already includes Precedent):

   ```bash
   claude mcp add --transport http precedent https://mcp.atlassian.com/forge/10c81e9c-6e01-4e2a-a3e2-507001711913
   ```

3. Sign in: run `claude mcp login precedent` (or start `claude`, run `/mcp` and select **precedent**). Your
   browser opens Atlassian's consent page, *"Claude Code is requesting access to Precedent"*. Pick your site
   and select **Accept**. If it says the server is *awaiting approval* (you are in a clone of this repository),
   start `claude` once in that folder, confirm the servers from its `.mcp.json`, then run the login again.
4. Ask: *"We need faster session storage. Move the session store to MongoDB."*
   Claude calls `check-change`, gets LIKELY_CONFLICT with DEC-7, and stops to explain the decision instead
   of writing the code.
5. Reply: *"Go ahead anyway: it's a throwaway spike for the demo."* Claude calls `record-exception`, then
   writes the code. In Jira, **Apps > Precedent**, select **Details** on DEC-7: its activity shows
   *Exception accepted in an AI agent*, with your name, the change and your reason, and its health counts
   one more exception.
6. Ask: *"Record our decision to use Redis for caching, rejecting Memcached."* Claude calls
   `propose-decision`, and the decision appears in **Apps > Precedent > Review inbox**.
7. Import existing ADRs: in a clone of this repository, ask *"Read the ADRs in docs/decisions and propose
   each one to Precedent as a decision."* Precedent's own five architecture decisions land in the review
   inbox, each marked *Proposed by an AI agent*.

For better behaviour, give the agent the skill file:
[skills/precedent/SKILL.md](../skills/precedent/SKILL.md).

## Troubleshooting

- **I don't see the Decision check panel.** It sits in the right column of the work item view, under
  **Apps**, as a row named **Precedent**. Select the row to expand it. On narrow windows it moves below
  the description.
- **The panel says "No decisions recorded yet".** Do step 2 first.
- **"Sample data only loads into an empty register".** Your register already has decisions. On the
  **Setup** tab, **Remove sample data** removes only the sample, and **Start over** deletes every decision
  (Jira admins only, after a confirmation). Either way, work items with an open conflict are rechecked, so
  none stays blocked.
- **The guardrail is not in the list of rules.** It is offered for company-managed and team-managed
  projects, under *Validate details*. Make sure you are editing the workflow of the right project.
- **MCP: "no sites available".** The admin toggle in step 7.1 is per site. Turn on the tools first.
