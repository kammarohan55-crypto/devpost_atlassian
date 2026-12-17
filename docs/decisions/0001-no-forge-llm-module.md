# 1. No Forge LLM module and no paid AI API

- **Status:** Accepted
- **Date:** 2026-11-08
- **Tags:** ai, cost

## Decision

All AI reasoning runs in the site's own Rovo agent, or in the MCP client's own model.
Precedent never adds the Forge `llm` module and never calls a paid AI API.

## Why

- Forge LLMs bill from the first token and have no free allowance. Precedent has a $0 budget.
- A team that already has Rovo, or a coding agent, already pays for a model. Precedent
  brings the team's decisions, not another model.
- No model keys means no secrets to store and no data sent to a model provider.

## Rejected alternatives

- Forge LLM module (`@forge/llm`)
- OpenAI or Anthropic API keys inside the app

## Watch terms

`@forge/llm`, `forge llm`, `llm module`, `openai`, `api.anthropic.com`
