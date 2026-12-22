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
- Production behaviour is unchanged: the ceiling still defaults to the core constant.

## Design

- `createMediaPreparation` takes an optional `textCeilingBytes`, defaulting to `MEDIA_PDF_TEXT_CEILING_BYTES`, and passes it through `pdfRenditions` and `pdfTextLayerRenditions` to `pdfTextRenditionsOf`.
- The split test passes a 100-byte ceiling and three 60-byte pages.

## Failure handling

None at runtime. The refusal test for a single page over the real ceiling still uses the production constant.
