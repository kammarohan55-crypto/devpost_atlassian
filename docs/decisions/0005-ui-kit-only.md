# 5. UI Kit only, no Custom UI

- **Status:** Accepted
- **Date:** 2026-11-10
- **Tags:** frontend

## Decision

The issue panel and the register page use Forge UI Kit components only.

## Why

- UI Kit renders with Atlassian's design system, so Precedent looks native in Jira, in light
  and dark mode, with no CSS to maintain.
- No iframe bundle to build, secure or keep within the content security policy.

## Rejected alternatives

- Custom UI
- A separate React single-page app

## Watch terms

`custom ui`, `iframe`, `resource bundle`
