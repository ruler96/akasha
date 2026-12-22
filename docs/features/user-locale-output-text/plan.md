# Plan

- [x] Red: catalogue fallback and reason; header locale parse; sign-in page `lang` (tests fail for the right reason first).
- [x] Add `OutputTextKey`, the English catalogue and `outputTextOf`.
- [x] Add `localeOfAcceptLanguage` and export it.
- [x] Sign-in page reads `Accept-Language` and renders the catalogue; `pageResponse` declares `language`.
- [x] Part 2: pt-BR copy for the same keys (`libs/core/src/output-text.ts`).
- [x] Invite and approval titles move to the catalogue; invite reads the header, approval reads the owner's stored locale.
- [ ] Error and refusal bodies move to the catalogue.

| Step | What breaks | Signal | Back out |
| --- | --- | --- | --- |
| A page is added without `language` | Compile error | `tsc` in `apps/server` | Pass `language` |
| A catalogue key has no English text | Compile error (`Record<OutputTextKey, string>`) | `tsc` in `libs/core` | Add the English text |
