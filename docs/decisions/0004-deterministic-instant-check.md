# 4. The instant check is deterministic; AI is the precise second layer

- **Status:** Accepted
- **Date:** 2026-11-10
- **Tags:** ai, matching

## Decision

Every work item gets an instant check with no AI: it is a *likely conflict* when it names a
rejected alternative or a watch term of an Active decision. The Rovo agent's Deep check then
confirms or clears the flag.

## Why

- It works on every site, including sites without Rovo, and costs nothing per check.
- It is explainable: the panel says which word matched which decision.
- The AI is used where it adds precision ("removing the MongoDB driver agrees with DEC-7"),
  not as a black box in front of every work item.

## Rejected alternatives

- AI-only conflict detection
- Embeddings or vector search

## Watch terms

`embedding`, `vector search`, `ai-only`
