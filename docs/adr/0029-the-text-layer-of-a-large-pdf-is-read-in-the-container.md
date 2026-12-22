# 0029. The text layer of a PDF over the document limit is read in the container and split like any long text

- Status: Accepted; amends [ADR 0015](0015-media-text-extraction-as-durable-jobs.md) for PDFs over the document limit, which were `too_large`
- Date: 2026-12-21
- Amended: 2026-12-22 (the text layer over the ceiling is split into child sources, below)
- Deciders: Dhyego Calota (owner); Claude (advisor)
- Inspired by: [ADR 0018](0018-server-prepares-media-in-a-container.md) (the container prepares media), [ADR 0003](0003-jev-flags-never-changes-data-the-floor-only-rises.md) (every part is checked the same way)

## Context

A text-layer PDF over 20 MiB was marked `too_large` before its text was read, so a statement or a book that a client sent in full was never searchable. Workers AI reads a PDF whole, and the Durable Object holds at most 128 MB per invocation, so the server cannot read such a file itself.

## Decision

- A PDF over `MEDIA_DOCUMENT_MAX_BYTES` (20 MiB) is queued for preparation. The server streams it to the container in parts, as it does for scanned PDFs, and starts the container with `extractText: true`.
- The container runs `pdftotext` on the file into a file and reads it as a stream, page by page. The text is cut at page boundaries into renditions of type `text/plain`, each at most 16 MiB. When the text is one rendition, it is linked to the source as before. When it is more than one, each rendition becomes a child source of the PDF, titled `<PDF title> (parte N de M)`, in the PDF's box with its domain and sensitivity. Each child then goes through the text path: a text over 200,000 characters is split into linked parts, and Jev checks each part.
- A page with no text layer, in a PDF whose other pages have one, is rendered as its own PNG rendition, one page at a time, up to the page limit. Vision reads those pages as it reads a scanned PDF, so a scanned page is never dropped. The pages are rendered in batches of 100: each batch links its renditions to the source and leaves the original pending at the next page, and the next start begins there. The original is rendered after its last batch, and `extraction_status` lists it as in progress, with the pages read of the pages to read, until then.
- A text layer that is empty falls back to the page renditions of a scanned PDF, so a large scan is still read by vision.
- A PDF over `MEDIA_PDF_MAX_BYTES` (100 MiB) is `too_large`, with the reason naming the ceiling. A single page of text over `MEDIA_PDF_TEXT_CEILING_BYTES` (16 MiB) fails the job with the reason naming that ceiling, because the Durable Object holds the rendition whole while it stores it.

## Consequences

- A text-layer PDF over 20 MiB becomes searchable. Only its pages without a text layer are rendered, so vision is called for those pages alone.
- Forgetting a PDF forgets its child sources and everything derived from them, deepest first, so no part is left under a removed parent.
- A child inherits the box, domain and sensitivity of its PDF. A PDF in a restricted box has restricted children.
- `pdftotext` runs once per batch. The text rendition is only made by the first batch.
- The per-invocation budget is unchanged. The largest text the Durable Object holds at once is 16 MiB, and the upload is in parts of 32 MiB. A rendition the container reports over 16 MiB fails the job before it is downloaded.
- The container disk holds the input and the text: about twice the input's size, as ADR 0018 already states.
- A scanned PDF without a text layer is rendered page by page in batches of 100 with the same cursor as a text-layer PDF, so no page is dropped at any size. Under 20 MiB the batches come from the non-extract path, over it from the text-layer path.
