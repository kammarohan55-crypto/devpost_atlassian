# Precedent: setup and test guide

This guide takes about 5 minutes. Steps 1 to 4 need nothing but a Jira Cloud site. Steps 5 to 7 are
optional and show the AI and enforcement layers.

**You need:** a Jira Cloud site where you are a site admin. For step 5, Rovo must be on for the site.
For step 6, a company-managed project.

## 1. Install

1. Open the install link: INSTALL_LINK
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

Then open **Apps > Precedent**:

- **Decisions**: the register, with each decision's health (how often work was flagged against it,
  exceptions granted, false alarms). Use **Supersede** to replace a decision with a new one.
- **Review inbox**: approve DEC-10. It becomes Active and guards new work.
- **Open conflicts**: every work item with an unresolved conflict, across projects (JQL over the verdict).

## 5. Deep check with Rovo (needs Rovo)

1. Open "Remove the leftover MongoDB driver from billing-service". The keyword check flags it, because it
   mentions MongoDB.
2. Select **Deep check with Rovo**. Rovo chat opens beside the work item with the Precedent agent.
   Rovo asks you to confirm "Save decision verdict": select **Confirm selected**.
3. The agent sees that removing MongoDB agrees with DEC-7, and saves the verdict **clear** with a
   one-line explanation. The panel updates by itself within a few seconds.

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

1. A site admin turns on Precedent's tools: **admin.atlassian.com > Apps > Sites > your site >
   Connected apps > Precedent > Tools**, and switches the tools on.
2. In a terminal with Claude Code:

   ```bash
   claude mcp add --transport http precedent https://mcp.atlassian.com/forge/10c81e9c-6e01-4e2a-a3e2-507001711913
   ```

3. Start `claude`, run `/mcp`, select **precedent** and sign in with your Atlassian account. Pick your site.
4. Ask: *"We need faster session storage. Move the session store to MongoDB."*
   Claude calls `check-change`, gets LIKELY_CONFLICT with DEC-7, and stops to explain the decision instead
   of writing the code.
5. Ask: *"Record our decision to use Redis for caching, rejecting Memcached."* Claude calls
   `propose-decision`, and the decision appears in **Apps > Precedent > Review inbox**.

For better behaviour, give the agent the skill file:
[skills/precedent/SKILL.md](../skills/precedent/SKILL.md).

## Troubleshooting

- **I don't see the Decision check panel.** It sits in the right column of the work item view, under
  **Apps**, as a row named **Precedent**. Select the row to expand it. On narrow windows it moves below
  the description.
- **The panel says "No decisions recorded yet".** Do step 2 first.
- **"Sample data only loads into an empty register".** Your register already has decisions. Use
  **Remove sample data** (it removes only the sample) or add decisions yourself.
- **The guardrail is not in the list of rules.** It is offered for company-managed and team-managed
  projects, under *Validate details*. Make sure you are editing the workflow of the right project.
- **MCP: "no sites available".** The admin toggle in step 7.1 is per site. Turn on the tools first.
