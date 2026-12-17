# 2. No external egress: all data stays on Atlassian

- **Status:** Accepted
- **Date:** 2026-11-08
- **Tags:** security, data

## Decision

Precedent declares no `external.fetch` permissions, no remotes and no web triggers. Decisions,
verdicts and work item text never leave Atlassian.

## Why

- Teams can install it without a data-processing review: it qualifies for *Runs on Atlassian*.
- Every call runs inside Forge with the user's own Jira permissions, so there is no second
  permission model to keep in sync.

## Rejected alternatives

- A remote backend
- Calls to third-party services from the app

## Watch terms

`external.fetch`, `remotes`, `webtrigger`, `egress`, `third-party api`
