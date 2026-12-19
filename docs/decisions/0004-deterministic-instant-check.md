# 4. Deterministic instant checks with optional Rovo review

- **Status:** Accepted
- **Date:** 2026-11-10
- **Tags:** ai, matching

## Decision

The instant check flags a *likely conflict* when a work item names a rejected alternative
or watch term of an active decision. It runs on creation, edits and panel checks.
On sites with Rovo, a user can request a Deep check to confirm or clear the flag.

## Why

- The instant check works without Rovo and uses no model tokens.
- The panel shows which term matched which decision.
- Rovo can explain why removing an unused MongoDB driver agrees with DEC-7 even though
  the instant check flags the word MongoDB.

## Rejected alternatives

- AI-only conflict detection
- Embeddings or vector search

## Watch terms

`embedding`, `vector search`, `ai-only`
