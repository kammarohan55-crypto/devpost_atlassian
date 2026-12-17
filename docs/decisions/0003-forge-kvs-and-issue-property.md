# 3. Decisions in Forge KVS, verdicts in a Jira issue property

- **Status:** Accepted
- **Date:** 2026-12-17
- **Tags:** storage

## Decision

The decision register lives in Forge KVS (`decision:DEC-n`). Each work item's verdict lives
in the issue property `precedent-verdict`, indexed for JQL with `jira:entityProperty`.

## Why

- A register holds tens to hundreds of small records. KVS needs no schema migrations.
- The verdict sits on the work item, so a Jira expression (the workflow validator) and JQL
  (the open-conflicts list, users' own filters) can read it with no app code at all.

## Rejected alternatives

- Forge SQL
- A separate verdict cache table

## Watch terms

`forge sql`, `@forge/sql`, `verdict cache`, `migration`
