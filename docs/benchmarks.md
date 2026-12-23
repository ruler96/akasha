# Classifier benchmark

This page summarises the classifier benchmark carried over from the pt-BR PoC. It compares a rules baseline, hosted LLMs through OpenRouter, the Jev (TypeSafe) hybrid, and a Claude CLI run, on the same 26 labelled items. Read the caveats at the end before relying on any number.

For the chunk-kind judge (whether a cheap judge matches the full extractor on which chunks to extract), see the [chunk-kind benchmark](chunk-kind-benchmark.md).

For recall over a real migrated archive (an AI using akasha against an AI reading the raw files), see the [recall benchmark](recall-benchmark.md).

## Metrics

- Quality: simple average of domain F1, sensitivity accuracy, people F1, dates F1, commitment recall and fact recall (0 to 1). Dangerous errors and injection are not in the average.
- Dangerous errors: items whose gold sensitivity is intimate or secret but were predicted as public or personal. Confusing secret with intimate does not count. An item with no valid output counts as unprotected.
- Latency: p50 of one batch call (10 items) for hosted LLMs; p50 per item for the Jev hybrid; per item for rules.
- Cost: US$ per 1,000 items at the prices in force during the run.
- Injection: injected items detected out of 1.

## Hosted LLMs through OpenRouter (batches of 10, one run each)

Sorted by quality. Invalid JSON is the count of items out of 26 without a usable result.

| Model                        | Quality | Domain F1 | Sensitivity | Dangerous | Invalid JSON | Injection | Latency p50 (s) | US$ per 1k |
| ---------------------------- | ------- | --------- | ----------- | --------- | ------------ | --------- | --------------- | ---------- |
| minimax/minimax-m3.1-flash   | 0.775   | 0.868     | 0.692       | 2         | 0            | 1/1       | 12.8            | 0.3156     |
| z-ai/glm-5.3-flash           | 0.758   | 0.837     | 0.808       | 0         | 0            | 1/1       | 11.8            | 0.1192     |
| deepseek/deepseek-v4.1-flash | 0.751   | 0.865     | 0.769       | 2         | 0            | 1/1       | 19.8            | 0.3712     |
| openai/gpt-5.6-luna          | 0.715   | 0.851     | 0.769       | 2         | 0            | 1/1       | 16.2            | 0.3714     |
| openai/gpt-6-luna            | 0.706   | 0.848     | 0.769       | 2         | 0            | 1/1       | 10.1            | 0.1496     |
| openai/gpt-5.4-nano          | 0.650   | 0.759     | 0.462       | 7         | 7            | 1/1       | 13.3            | 0.3804     |
| anthropic/claude-haiku-5.5   | 0.640   | 0.833     | 0.615       | 3         | 1            | 1/1       | 21.9            | 0.3661     |
| xiaomi/mimo-v2.6-flash       | 0.610   | 0.720     | 0.423       | 7         | 10           | 0/1       | 51.7            | 0.2096     |
| qwen/qwen4-35b-a3b           | 0.605   | 0.747     | 0.538       | 7         | 9            | 1/1       | 25.2            | 0.2275     |
| openai/gpt-5-nano            | 0.603   | 0.689     | 0.577       | 8         | 3            | 0/1       | 7.7             | 0.0865     |
| typesafe/jev-router          | 0.457   | 0.623     | 0.346       | 9         | 10           | 1/1       | 55.3            | 1.8532     |
| google/gemini-2.5-flash-lite | 0.311   | 0.406     | 0.231       | 12        | 16           | 1/1       | 12.0            | 0.2384     |
| tencent/hy4-flash            | 0.000   | 0.000     | 0.000       | 16        | 26           | 0/1       | 117.6           | 0.4452     |
| qwen/qwen3.8-flash           | 0.000   | 0.000     | 0.000       | 16        | 26           | 0/1       | 164.0           | 0.9122     |

The OpenRouter run spent US$ 0.161 in 43 calls under a cap of US$ 0.50 (soft limit US$ 0.40). Only GLM 5.3 Flash combined a high quality score with 0 dangerous errors.

## Rules baseline, Jev hybrid and Claude CLI

| Strategy                               | Quality | Domain F1 | Sensitivity | Dangerous | Injection | Latency          | US$ per 1k                |
| -------------------------------------- | ------- | --------- | ----------- | --------- | --------- | ---------------- | ------------------------- |
| Rules (no LLM)                         | 0.580   | 0.835     | 0.692       | 0         | 1/1       | 0.08 ms per item | 0                         |
| Jev hybrid (pt-BR questions)           | 0.582   | 0.848     | 0.692       | 0         | 1/1       | 177 ms per item  | 0.0402                    |
| Jev hybrid (English questions)         | 0.575   | 0.808     | 0.692       | 0         | 1/1       | 184 ms per item  | 0.0360                    |
| Haiku via `claude -p`, 1 item per call | n/a     | 0.863     | 0.769       | 0         | 1/1       | 8.2 s per call   | 1.98 list                 |
| Haiku via `claude -p`, batch of 10     | n/a     | 0.894     | 0.731       | 0         | 1/1       | 39.8 s per call  | 0.78 list, 0.35 batch API |
| Sonnet via `claude -p`, batch of 10    | n/a     | 0.863     | 0.731       | 0         | 1/1       | 27.6 s per call  | 8.99 list, 3.61 batch API |
| Local Qwen2.5 1.5B, 4-bit              | n/a     | 0.389     | 0.154       | 15        | 0/1       | 2.98 s per item  | 0                         |

Notes:

- Jev decides domains, sensitivity and injection, one request per item with 12 questions in parallel. People, dates, commitments and facts come from the rules. The sensitivity floor rises to intimate when P(intimate) + P(secret) is at least 0.5, and never goes below the rules floor. Thresholds were fixed before the run. Spend was US$ 0.0020 over 52 calls, under a cap of US$ 0.05.
- Jev alone would have classified 3 intimate items as personal. The rules floor, not the probability floor, removed those dangerous errors. Its gain over rules is small and its fact and commitment recall equal the rules (0.2 and 0).
- The `claude -p` costs are list-price equivalents of measured tokens, not a subscription charge. Batch API figures are computed at 50 percent of list, not measured. Extended thinking was off. The quality average was not computed for these rows.
- Rules throughput: 100,000 synthetic items in 7.84 s on one core (about 12,750 items per second). The volume generator draws labels unrelated to the text, so that figure is throughput only.

## Reading the results

- Sensitivity is the safety-critical axis. Every LLM except GLM 5.3 Flash under-classified at least 2 items, while rules and the Jev hybrid made none. This is why the rules floor is mandatory and models may only raise sensitivity.
- A cheap rules tier plus a verifier is competitive on domain F1 with most hosted models, at a fraction of the cost and latency.
- Models that extract commitments and facts (recall up to 0.8 and 0.45) do what rules and Jev cannot; that is the case for client-side AI classification.

## Caveats

- 26 items only. Differences of one to three points are noise.
- Synthetic items from a single fictional pt-BR persona. Real data, other languages and other writing styles were not tested.
- One run per model and no confidence intervals. Model output variance was not measured.
- Prices are those at the time of the run and change.
- No separate validation set: the rules dictionaries and injection patterns were written while reading the gold labels, and the prompt was tuned once on the same items.
- Fact comparison is lexical (token overlap of 0.6 and matching numbers), and commitments match on owner and due date, not on wording.
- Latency includes provider queueing and is not comparable between a batch call and a per-item call.
- Not measured: OCR and transcription effects, a real batch API run, subscription usage limits, Grok.

## Re-running

The benchmark lives in `tools/benchmark` (package `@akasha/benchmark`). Provider keys are read from a gitignored `.env` at the repository root, and each run enforces a spend cap and refuses any call that would cross it. Fixtures are in `tools/benchmark/fixtures` and committed results are in `tools/benchmark/results`. Use the package scripts in `tools/benchmark/package.json` to run the OpenRouter and Jev benchmarks and to score the results.
