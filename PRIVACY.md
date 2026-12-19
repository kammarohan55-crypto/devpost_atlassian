# Precedent privacy notice

Precedent runs on Atlassian Forge. The app has no remote backend, web triggers, analytics service or
external fetch permissions. Optional MCP clients receive data when you authorize and use them.

## Who can see what

**The decision register is shared across the Jira installation.** People who can open it can see decision
text, owners, aggregate counts and activity without a linked Jira ticket. This includes proposals and
plan exceptions recorded without a ticket key. Use text and links suitable for everyone with register access.

Precedent checks ticket-linked activity against the current user's [Jira access](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-bulkfetch-post).
It withholds the event, actor, key and note if Jira cannot verify access. The register also filters
recognized Jira ticket links such as `/browse/KEY-123` on the current site. The agent's decision
detail omits such links. Other URLs and manual references in free text can be shared. Do not paste
restricted ticket content into decision text. Aggregate counts can include hidden events.

A Jira administrator controls loading and removing sample decisions and resetting the register.
Regular editing, approval and revocation do not require a separate reviewer role. The workflow rule is
a decision aid. Jira users with edit access can change [issue properties](https://developer.atlassian.com/cloud/jira/platform/jira-entity-properties/).

## What is stored

| Location | Information |
| --- | --- |
| Forge KVS, per installation | Decision text, alternatives, watch terms, tags, dates, links, status, owner and creator account IDs, counters and the latest 25 events per decision. Events can include work item keys, actors, times, proposed changes and exception notes. |
| Forge KVS, operational data | The next decision number, flags keyed by decision and work item to prevent double counting, and Deep check request timestamps keyed by work item. A saved Deep check normally clears its request marker. An unfinished request can leave a timestamp behind. |
| Jira work item property `precedent-verdict` | Status, cited decisions, reasons, related decisions, dismissals, a summary, text hash, decision fingerprints, timestamps, account IDs for Deep checks and exceptions, and the exception reason. |
| Jira sample marker | Setup creates tickets with the `precedent-sample` property set to true. A user can also opt in a test ticket with the `precedent-sample` label. |

Short-lived Forge KVS keys coordinate updates to a decision. A Deep check passes a short review
reference back to the save action to detect stale results. It grants no access to Jira.

Precedent uses Atlassian user components to display people by account ID. Free-text fields and source
links can contain personal information if you supply it. Do not include credentials, restricted ticket
details or confidential reasons. Operational logs can include work item keys, verdict status and
diagnostic details from failed Jira requests.

## How checks and integrations use data

- The instant check reads a work item's summary, description and labels. Event handlers and collapsed
  status checks can run as the app. Instant verdicts can be written as the app even when a person opens
  the panel. Exceptions, dismissals and Deep check saves use the acting user's Jira permissions.
- The site's Rovo agent can receive decision and work item text. When asked to draft a decision from
  a discussion it can read comments and their author display names with the user's Jira access.
- [External MCP access](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)
  requires installation-level enablement and authorization. A client can receive decision text, sources,
  health and recent history. An issue-key check can also return readable Jira work item text and labels.
  Tool results may be processed or retained by the client or its model provider under their policies.
  For a read-only demonstration, use a fictional free-text plan without an issue key.

## Retention and cleanup

- **Remove sample data** removes sample decisions, including new revisions of those decisions.
  **Start over** permanently removes all decisions and history. Neither removes Jira work items or their
  sample markers. Continue cleanup in batches of up to 20 visible open conflicts. Other verdicts and
  request markers may remain. Open the relevant panel to recheck a ticket.
- Uninstalling disconnects the installation from its Forge data. Atlassian applies its
  [hosted storage retention policy](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).
  A reinstall starts with a separate installation. Treat Jira verdict properties as separate data that
  may remain on work items after uninstall.

## Contact

Open a [GitHub issue](https://github.com/kammarohan55-crypto/devpost_atlassian/issues) with a general
description. Keep personal details, site identifiers and work item contents out of public reports.
