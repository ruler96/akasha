# Test plan

- [x] The split test keeps every page and every part under the injected ceiling (`libs/media-preparer/src/media-preparer.test.ts`).
- [x] The refusal test names the injected ceiling and runs on a 100-byte page (`libs/media-preparer/src/media-preparer.test.ts`).
- [x] The whole media-preparer suite passes (97 tests).
- [x] The architecture gate passes (`tools/architecture`, 146 tests).
- [x] The red evidence is the CI timeout at 5000 ms on the 30 MB fixture (run #247, media-preparer.test.ts:558).
