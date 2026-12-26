import { embedderOf } from '../../src/adapters/embedder-adapter';
import { edgeExtractionIdentityOf } from '../../src/adapters/edge-extraction-adapter';
import { extractorOf, plainTextExtractor } from '../../src/adapters/extractor-adapter';
import type { ExtractionTestPort } from '../extraction-port';

export function testExtractionOf(): ExtractionTestPort {
  return { plainTextExtractor, extractorOf, embedderOf, edgeExtractionIdentityOf };
}
