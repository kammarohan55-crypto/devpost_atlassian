# 2. No external fetches from the Forge app

- **Status:** Accepted
- **Date:** 2026-11-08
- **Tags:** security, data

## Decision

Precedent declares no `external.fetch` permissions, remotes or web triggers. It stores decisions
in Forge KVS and verdicts in Jira. When an admin enables an external MCP client and a user
authorizes it, that client can receive tool results, including decision data and work item text.

## Why

- The app can check work without sending it to a remote backend.
- User-facing Jira reads use the person's Jira access. Background checks and instant verdict
  writes can run as the app. The installation shares a register. See [Privacy](../../PRIVACY.md)
  for what register users and connected clients can see.

## Rejected alternatives

- A remote backend
- Calls to third-party services from the app

## Watch terms

`external.fetch`, `remotes`, `webtrigger`, `egress`, `third-party api`
