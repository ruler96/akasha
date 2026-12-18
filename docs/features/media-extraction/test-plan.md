# Media text extraction — test plan

Evidence is the test name in `apps/server/test/media-extraction.test.ts` or `libs/core/src/media-extraction.test.ts`.

- [ ] Each kind (text, document, image, audio) goes through its fake and ends `done` with the text indexed. Input: one mime per kind. Expected: one call per kind, `done`, search finds the text.
- [ ] No text layer ends `failed` with the no-text reason; `extraction_status` lists it.
- [ ] Rate limit retries with backoff and counts attempts; the third try completes. Expected attempts 3, `done`.
- [ ] Bounded attempts: five transient failures end `failed` at attempt 5.
- [ ] Non-transient error fails at once.
- [ ] Fonts are `unsupported` and oversized media is `too_large` without calling the extractor.
- [ ] Daily allocation reschedules to the next UTC midnight with no attempt counted.
- [ ] `read_source` shows the `[media <hash>]` label.
- [ ] A restricted box's extracted text is invisible to a grant without that box.
- [ ] A 5 MB text attachment is extracted and found by search.
- [ ] `attach_media` links once, reports `unchanged` on repeat, refuses media not registered for the owner and unknown references, and is not offered to other roles.
- [ ] Jev runs on the extracted block only for a verification request; divergences and injection merge; a missing verifier leaves the source unverified.
- [ ] Move keeps a waiting job row and the extracted search rows follow the box.
- [ ] Forget removes the job rows.
- [ ] Export and restore: statuses match, done media is not extracted again, extracted text is searchable on the target.
- [ ] Stress: 2,000 pending jobs with a slow fake; twenty concurrent searches each under one second.
- [ ] Classification: a 4006 daily allocation message is quota; a 429 rate limit is transient, not quota.
