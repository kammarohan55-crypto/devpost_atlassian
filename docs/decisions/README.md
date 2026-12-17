# Precedent's own decisions

These are the architecture decisions behind Precedent, written as ADRs. We keep them in
Precedent too: a coding agent connected over MCP checks its changes against them before
it edits this repo.

| ADR | Decision |
| --- | --- |
| [0001](0001-no-forge-llm-module.md) | No Forge LLM module and no paid AI API |
| [0002](0002-no-external-egress.md) | No external egress: all data stays on Atlassian |
| [0003](0003-forge-kvs-and-issue-property.md) | Decisions in Forge KVS, verdicts in a Jira issue property |
| [0004](0004-deterministic-instant-check.md) | The instant check is deterministic; AI is the precise second layer |
| [0005](0005-ui-kit-only.md) | UI Kit only, no Custom UI |

## Try it: import these ADRs over MCP

With Precedent's MCP server connected (see [SETUP.md](../SETUP.md#7-connect-an-ai-coding-agent-over-mcp-optional)), ask your agent:

> Read the ADRs in docs/decisions and propose each one to Precedent as a decision.

Each one lands in **Precedent → Review inbox** as *Proposed by an AI agent*. It guards
nothing until a person approves it.
