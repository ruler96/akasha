# The text-ceiling split test is deterministic

**Status:** In review
**Tier:** 🟢 (test and a test-only injection point; no runtime, owner, storage or auth change)
**Owner approval:** not required
**ADRs:** none
**Not changing:** the production ceiling (`MEDIA_PDF_TEXT_CEILING_BYTES`) or what the preparer does at it.

## Problem

`splits a text layer over the text ceiling` built three pages of about 10 MB each to cross the 16 MiB ceiling, then wrote, read and compared around 30 MB. Under CI load it exceeded the 5 s test timeout.

## Goals

- The split test runs on a tiny fixture.
- Production behaviour is unchanged: the composition roots pass the core constant as the ceiling.

## Design

- `createMediaPreparation` and `createMediaPreparer` take a required `textCeilingBytes` (no default), passed through `pdfRenditions` and `pdfTextLayerRenditions` to `pdfTextRenditionsOf`.
- The media container, the CLI local preparer and the e2e probe pass `MEDIA_PDF_TEXT_CEILING_BYTES`.
- The preparer's refusal message is built from the injected ceiling. The server's permanent-failure reason keeps the core constant `MEDIA_PDF_TEXT_OVER_CEILING_REASON`, which is unchanged.
- Every test passes a 100-byte ceiling; the split test uses three 60-byte pages and the refusal test a single 100-byte page.

## Failure handling

None at runtime. Callers that omit the ceiling fail to typecheck instead of silently using a default.
