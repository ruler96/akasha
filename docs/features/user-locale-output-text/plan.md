# Plan

- [x] Red: catalogue fallback and reason; header locale parse; sign-in page `lang` (tests fail for the right reason first).
- [x] Add `OutputTextKey`, the English catalogue and `outputTextOf`.
- [x] Add `localeOfAcceptLanguage` and export it.
- [x] Sign-in page reads `Accept-Language` and renders the catalogue; `pageResponse` declares `language`.
- [ ] Part 2: pt-BR copy for the same keys, after the wording is approved.
- [ ] Invite, approval and error or refusal pages move to the catalogue.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A page is added without `language` | Compile error | `tsc` in `apps/server` | Pass `language` |
| A catalogue key has no English text | Compile error (`Record<OutputTextKey, string>`) | `tsc` in `libs/core` | Add the English text |
