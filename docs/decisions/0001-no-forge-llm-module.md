# 1. No Forge LLM module and no paid AI API

- **Status:** Accepted
- **Date:** 2026-11-08
- **Tags:** ai, cost

## Decision

All AI reasoning runs in the site's own Rovo agent, or in the MCP client's own model.
Precedent never adds the Forge `llm` module and never calls a paid AI API.

## Why

- Precedent has a $0 development budget. The app adds no paid inference API.
- Teams can use the Rovo agent or an authorized coding client with their existing access.
- The Forge app stores no model provider keys. A connected client receives the tool results
  and may send them to its own model provider. See [Privacy](../../PRIVACY.md).

## Rejected alternatives

- Forge LLM module (`@forge/llm`)
- OpenAI or Anthropic API keys inside the app

## Watch terms

`@forge/llm`, `forge llm`, `llm module`, `openai`, `api.anthropic.com`
