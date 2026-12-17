# Precedent privacy notice

Precedent is a Forge app that runs entirely on Atlassian's platform. It is eligible for
**Runs on Atlassian**: it declares no external egress, no remote backend and no web triggers.

## What Precedent stores

| Data | Where | Contents |
| --- | --- | --- |
| Decision records | Forge storage (KVS) of the installation | Title, statement, rationale, rejected alternatives, watch terms, tags, dates, source links, counters, and the last 25 history events. Records include the Atlassian **account IDs** of the people who own, create, approve or change a decision. |
| Verdicts | Jira issue property `precedent-verdict` on checked work items | Status, cited decisions with reasons, the Rovo agent's one-sentence summary, a hash of the work item text, and the account IDs of the people who ran a Deep check or accepted an exception (with their reason). |
| Deep check marker | Forge storage | A timestamp under `deep-request:<work item key>` while a Rovo Deep check runs. It is removed when the verdict is saved. |

Precedent stores no names, email addresses or other profile data. The panel and the register show
names by passing account IDs to Atlassian's own user components.

## What Precedent does not do

- It sends no data outside Atlassian. It uses no analytics, tracking or third-party services.
- It calls no AI model itself. Deep checks run in the site's own Rovo agent. MCP clients, such as
  Claude Code, use their own model and connect only after a person approves access through Atlassian's
  OAuth consent screen. Each call then runs with that person's own Jira permissions.

## Retention and deletion

- Uninstalling the app deletes its Forge storage, which includes every decision record.
- Verdict properties stay on work items after uninstalling. A Jira admin can remove them with the
  Jira REST API (`DELETE /rest/api/3/issue/{key}/properties/precedent-verdict`).

## Contact

Open an issue at https://github.com/kammarohan55-crypto/devpost_atlassian/issues.
