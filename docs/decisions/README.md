# Precedent's own decisions

These architecture decision records (ADRs) explain how Precedent is built. A connected coding
agent can check a plan against them once the team approves them in the register.

| ADR | Decision |
| --- | --- |
| [0001](0001-no-forge-llm-module.md) | No Forge LLM module and no paid AI API |
| [0002](0002-no-external-egress.md) | No external fetches from the Forge app |
| [0003](0003-forge-kvs-and-issue-property.md) | Decisions in Forge KVS, verdicts in a Jira issue property |
| [0004](0004-deterministic-instant-check.md) | Deterministic instant checks with optional Rovo review |
| [0005](0005-ui-kit-only.md) | UI Kit only, no Custom UI |

## Optional ADR import over MCP

First try the [read-only plan check](../SETUP.md#7-check-a-plan-over-mcp-optional).
If you want to add proposals to the connected test site's register, ask your agent to do the following.

> Read the five numbered ADRs in docs/decisions and propose each accepted decision to Precedent.
> Leave them pending for review. Do not change any files.

New proposals appear in **Precedent → Review inbox** as *Proposed by an AI agent*.
An existing active or proposed decision with the same title prevents a duplicate.
Only approved decisions guard work.
