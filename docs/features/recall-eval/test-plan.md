# Test plan: Recall eval

## Unit

- [ ] `gold.test.ts` — input: records with and without an external reference; expected: ids by reference, empty text for a null text, unmapped paths listed
- [ ] `strategies.test.ts` — input: a Portuguese question; expected: one query of distinct content terms, one query per term, proper nouns without sentence openers, no query when nothing remains
- [ ] `metrics.test.ts` — input: rankings and gold; expected: rank, recall per cut-off, reciprocal rank, fused order
- [ ] `tool-results.test.ts` — input: structured, compact, wrapped, error and unreadable answers; expected: source ids in order, none for errors
- [ ] `token-source.test.ts` — input: concurrent callers, expiry, a 401; expected: one refresh, a private file with the rotated token, a renewed retry
- [ ] `search-eval.test.ts` — input: a corpus whose index is blind to one term; expected: one missed term counted, once per search and read
- [ ] `trace-proxy.test.ts` — input: good, bad and refused calls; expected: log lines with labels and ids, 400 and 502 answers, server keeps serving
- [ ] `classify.test.ts` — input: one trace per cause; expected: READING, RANK, INDEX, QUERY, NO_GOLD, NO_TRACE, wall time and call counts
- [ ] `commands.test.ts` — input: the gold and classify commands on temporary files; expected: summaries and private files

## Coverage honesty

- The `search` command against a real server is proven by running it on the owner's migrated data, not in CI.
