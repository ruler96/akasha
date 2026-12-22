# Test plan: Server-side entity linking (edges) with a hosted model

Every checkbox states the input and the exact expected outcome. A ticked box carries evidence after `— evidence:` (commit hash, log path, counts).

## The failing test first

- [ ] `libs/core/src/edge-rules.test.ts` (P1) — input: an edge whose evidence is not a literal substring of the window; expected: dropped by the rule filter.
- [ ] Confirmed it fails for the right reason: the rule module does not exist yet (import error), not a wrong assertion.

## Unit (core, P1)

- [ ] Eligibility: empty text → not eligible; code → not eligible; intimate box → not eligible; secret box → not eligible; injection flag → not eligible; ordinary text → eligible.
- [ ] Redaction: CPF `123.456.789-09` → token; CNPJ → token; phone `+55 41 99999-0000` → token; digit run of 8 characters → token; a 7-character number is kept. Edge: the redacted text keeps its length class (token replaces the run).
- [ ] Windows: 29,999 characters → one window; 30,000 → one window; 30,001 → two windows, the second starting at 29,800 (200 overlap). Edge: empty text → zero windows.
- [ ] Rule filter: a literal evidence kept; an evidence with one altered word dropped; a placeholder `ela` on either side dropped; `from` equal to `to` dropped.
- [ ] Entity resolution: exact name → existing entity; alias → existing entity; similarity above threshold with one candidate → existing entity; similarity below threshold → new entity; two candidates above threshold → merge proposal, never an automatic merge.
- [ ] Edge merge: (from, to, relation) from source A then source B → one edge with two evidence rows; re-applying source A → no new row.
- [ ] The error path: the port returns `InvalidResponse` → the job is `failed` with that reason, and no edge is written.

## Adapter (P3)

- [ ] Request options: the body contains `provider: {data_collection: 'deny', require_parameters: true}`, `reasoning: {effort: 'low'}`, `usage: {include: true}`, and a strict `json_schema` with the relations enum.
- [ ] Invalid JSON once, valid JSON on retry → one edge set, one extra request counted in the cost.
- [ ] Timeout → `Timeout` failure after the attempt limit.
- [ ] 429 with `Retry-After` → backoff uses the Pause port with that delay; no real sleep in tests.
- [ ] 5xx → `Unavailable` after the attempt limit.
- [ ] The API key never appears in an error message or a log line.
- [ ] Live (opt-in, `pnpm --filter @akasha/e2e test:live`, skipped without `OPENROUTER_API_KEY`): one short window; expected: a valid response, cost reported, cost under US$0.01.

## Runner (P4) and request level

- [ ] Pending → running → done for an eligible source with two windows; expected: edges written once, job `done`, cost equal to the sum of the window costs.
- [ ] Idempotency: run the same key twice; expected: zero new entity, edge or evidence rows and zero additional cost on the second run.
- [ ] Crash and resume: the fake crashes after window 1; expected: the job is `running`; after the stale timeout it is reclaimed and completes without duplicating window 1's edges.
- [ ] Daily cap: the spend ledger at the cap; expected: the job stops before the request, state stays `pending`, no `failed`, and the next UTC day resumes it.
- [ ] Isolation: owner A's job never reads owner B's graph; expected: entity resolution sees only owner A's entities.
- [ ] Role and sensitivity: an intimate-box source is never sent to the adapter; expected: the fake adapter receives zero calls for it.
- [ ] Progress: `extraction_status` after a run; expected: counts per state, today's spend, the last error text.
- [ ] Concurrency: with `EDGE_CONCURRENCY` items queued; expected: the fake never has more in flight than the constant.

## e2e (P5)

- [ ] Intake a source with two named people and a company; expected: proposals visible through the review tools, no confirmed relationship, no merged entity.
- [ ] Run the backlog command twice; expected: the second run reports zero new work.

## Edge cases found during execution

Empty on purpose. The tester adds one checkbox per new case (input, exact expected outcome) and a regression test for each.

## Adversarial review

The reviewer picks the three claims most likely to be wrong and tries to refute each. Candidates: that the rule filter never lets an unsupported edge through; that no run charges twice; that a restricted box's text never reaches the adapter.
