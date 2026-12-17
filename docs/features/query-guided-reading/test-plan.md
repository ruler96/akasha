# Test plan: Query-guided reading

## Unit

- [ ] `source-passages.test.ts` — input: a query sentence, a term list, linking words only; expected: distinct accent-folded content terms, an error for none
- [ ] `source-passages.test.ts` — input: matches at the start, end, overlapping, dense and on a very long line; expected: line-boundary cuts, one merged passage, bounded length, no repeated character
- [ ] `source-passages.test.ts` — input: a short byte budget; expected: the passage with more distinct terms kept, the rest counted and mapped, the map capped

## Core

- [ ] `read-source.test.ts` — input: a match past the first page; expected: the passage with its offset and the total length
- [ ] `read-source.test.ts` — input: owner, legal, mentor with boxes none, one, restricted, archived; expected: only readable sources, unknown ids look the same
- [ ] `search-sources.test.ts` — input: terms on nearby lines, on distant lines, in a restricted box; expected: `passage_terms`, nearby first, distant only after, nothing across the scope

## Server

- [ ] `source-tools.test.ts` — input: `read_source` with and without `query`, `read_sources` as each role and another owner; expected: untrusted tag, identical not-found, audit by count without ids or query, bounds on ids and bytes
- [ ] `injection.test.ts` — input: the injection email through both tools; expected: inside the untrusted tag, tool set closed
- [ ] `memory-protocol.test.ts`, `client-harness.test.ts` — expected: the new rules, the docs block equals the constant
