# Provider answers are validated at the adapter

**Status:** In review
**Tier:** 🟢 (no schema, storage or auth change; adapter-local parsing)
**Owner approval:** not required (fix to existing contract)
**ADRs:** none
**Not changing:** the port contracts, retry classification, owner isolation.

## Problem

Workers AI answers (embedding, vision, transcription, markdown conversion) and container answers (upload, tile refusal) are cast with `as` without validation. A shape mismatch surfaces as a `TypeError` instead of the typed failure the port promises, and a non-JSON 422 refusal from the media container throws a `SyntaxError`.

## Goals

- Every provider answer the server reads is parsed with a zod schema at the adapter boundary.
- A mismatch maps to the port's typed failure: `ProviderFailureKind.Malformed` for the embedder, `MEDIA_MALFORMED_ANSWER_MESSAGE` for extractors, `TransientPreparationError` for the container port.

## Non-goals

- Changing retry policy or the port types.

## Design

Each adapter declares a zod schema for the fields it reads and uses `safeParse`. Schemas validate only fields the code reads.

## Failure handling

Parse failure throws the existing malformed error (extractors, container) or returns the `Malformed` outcome (embedder). Nothing is stored from a malformed answer.
