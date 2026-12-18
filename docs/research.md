# Research history

akasha is the productised successor of a set of proofs of concept (PoCs) built before this repository existed. This page records what each PoC proved, what it did not, and the decisions that came out of it.

All PoCs were written in pt-BR, ran single-tenant (one person, one fictional persona), and used a synthetic corpus of 26 labelled items. Numbers below are copied from the PoC result files. Nothing was run against a remote Cloudflare account, and every PoC cost figure is a list-price or API-equivalent estimate.

## PoC 01: reading and extraction of files

Question: turn any input file into clean markdown plus metadata at zero cost, and learn what can run on a Worker.

- 44 of 44 tests passed. No paid API call was made.
- Audio: local Whisper turbo was the only extractor that worked. Word error rate was 0.085 raw and 0.026 after number and colloquial-form equivalences, on 4 clean synthetic clips.
- Chat screenshots and scanned PDF: Tesseract reached word coverage of 1.0 on 4 images. Apple Vision was close but dropped accents.
- Text PDF: MarkItDown reached character accuracy of 1.000 in about 1 second.
- Failure modes: MarkItDown failed on 4 of 4 audio files and returned empty output without an error on a scanned PDF, so text versus scanned detection must exist.
- Only pure parsers (VTT, WhatsApp export, ICS, CSV, email, zip, URL fetch) are Worker-portable. OCR, Whisper and Docling need a machine.

Decision at the time: the server never reads files. The client AI reads the file and sends text. This is the intake model used from PoC 04 on. akasha later added native extraction on Workers AI and media preparation in a Cloudflare Container for files an AI does not read, so the client AI is no longer the only reader.

## PoC 02: classifier

Question: classify input (domain, sensitivity, people, dates, commitments, facts, prompt injection) well and cheaply. Compared rules, several LLMs and the Jev hybrid on the same 26 items, one run each. Full numbers are in [benchmarks.md](benchmarks.md).

- Rules alone: domain F1 0.835, sensitivity accuracy 0.692, 0 dangerous errors, injection 1 of 1, at 0.08 ms per item (12,750 items per second on one core).
- Best LLM on the quality average was MiniMax at 0.775, but it made 2 dangerous errors. Haiku in batches of 10 reached domain F1 0.894 in the `claude -p` run; Sonnet did not beat Haiku and cost about 11 times more.
- A 1.5B local model produced 10 invalid outputs out of 26 and missed the injection.
- Jev hybrid: domain F1 0.848, sensitivity 0.692, 0 dangerous errors, injection 1 of 1, at about US$ 0.04 per 1,000 items and 177 ms per item. The gain over rules was small (domain F1 +0.013). On its own Jev under-classified 3 intimate items as personal; the rules floor is what brought dangerous errors to 0.

Decisions: rules always run first and set a sensitivity floor; a model or verifier can only raise sensitivity, never lower it; injection is flagged by pattern rules; Jev is a disagreement flag, not the source of truth. The PoC had no separate validation set, and the rules were tuned while reading the gold labels.

## PoC 03: graph

Question: can a SQLite/D1 schema answer the questions without a graph server?

- One schema ran in local D1 (20 of 20 statements). The store answered 15 of 15 gold questions with the source cited and no LLM.
- Facts carry validity ranges and supersession; multi-hop uses a recursive CTE with a cycle guard (depth 3 on a 10,000-entity graph: p50 0.085 ms).
- At 1 million sources: lookups by entity about 0.02 ms, but a full-text search with common terms had p95 396 ms and a complete question had p95 4.46 s. FTS5 must score every match before `LIMIT`, and the SQLite row counter does not show it.
- The role filter ran after the FTS match (domain and sensitivity were `UNINDEXED`), which explains 355 ms for scoped search.
- Cost projection at 1M facts: US$ 0 up to 500 intakes per day, US$ 9.97 per month at 5,000 per day with one question per intake. If D1 bills FTS matches as rows read, the sensitivity case is US$ 201 per month. This was not verified against a real bill.

Decisions: scope the query before the text match, store all domains of a source (the PoC stored only the primary one, which could leak across roles), and add a closing signal for commitments. Semantic duplicates were not handled.

## PoC 04: MCP server on Cloudflare

Question: expose the graph to AI clients with OAuth and per-role scope.

- Ran in Miniflare only (`wrangler dev --local`). OAuth with PKCE worked end to end; access tokens expire in 900 seconds.
- Ten tools: five reads (`buscar`, `linha_do_tempo`, `pessoa`, `compromissos_abertos`, `pendentes_de_enriquecimento`) and five writes. Every read is audited, including empty results.
- A role only sees its own domains and sensitivities at query time. The mentor role could not read, correct or forget legal and secret sources. Ingested content returns inside an untrusted-content envelope, and text that tries to close the tag is neutralised.
- Intake by the client AI: the client reads the file and calls the remember tool with text plus an optional proposed classification (51 tests, later). Enrichment writes only `proposed` facts with the originating model; it never overwrites an accepted fact.
- Open problems: a refresh token one generation old is still accepted once, there is no optimistic lock on enrichment submission, the owner secret has no attempt limit, and a role cannot see people from a domain it cannot read (a decision left open).

Decisions: client AI as parser, scoped reads, quarantine and audit, `proposed` status for model-written facts. akasha adds an owner role (all domains, up to secret), passkeys and invites on top.

## PoC 05: amplification

Question: does a second AI family improve the stored graph?

- Of 26 items, 23 (88.5%) stayed pending enrichment under rules alone.
- Saved scores: 3 of 15 gold questions correct before enrichment and 8 of 15 after. The gain came from `proposed` facts, not from agreement between models: consensus accepted 0 facts (33 divergent, 47 without consensus out of 80 decisions).
- The scoring rubric was corrected after seeing the "before" run, n is 15, and Grok was not authenticated, so the second opinion was a second Claude model (same family). The evidence is weak and the result is partial.
- Design findings: consensus needs a closed predicate vocabulary and a model of fact replacement (a dose of 10 mg then 15 mg reads as a conflict); reads also return `proposed` facts; the queue exposes injected text to any reader unless quarantined.
- Estimated cost per 1,000 items (API-equivalent): full amplification US$ 5.56, lazy US$ 3.87, Haiku only US$ 0.82.

Decision: amplification is not a core feature. akasha keeps the `proposed` status and the verifier hook, and defers cross-family consensus.

## What changed in akasha

- Multi-tenant and invite-only, with English contract names (domains, sensitivities, roles, tool names) instead of pt-BR; only the Jev question sets keep a pt-BR variant.
- Search is hybrid: full-text plus embeddings (`@cf/baai/bge-m3` on Workers AI), fused by reciprocal rank fusion ([ADR 0019](adr/0019-source-vectors-in-the-owner-database-behind-an-embedder-port.md)).
- Pure logic lives in `libs/core` with no I/O; the Worker lives in `apps/server`; the benchmark lives in `tools/benchmark`.
- The PoC limitations above (no validation set, small corpus, unverified D1 billing, FTS cost) remain open and are tracked as risks, not claimed as solved.
