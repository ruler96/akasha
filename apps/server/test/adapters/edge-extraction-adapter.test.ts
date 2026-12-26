import { describe, expect, it } from 'vitest';
import { edgeCompletionOf } from '../../src/adapters/edge-extraction-adapter';
import { EDGE_MODEL_GATEWAY_KEY_MISSING_MESSAGE } from '../../src/constants';

describe('the edge completion adapter', () => {
  it('refuses to build without the model gateway key', () => {
    expect(() => edgeCompletionOf({ env: {} as Cloudflare.Env })).toThrow(EDGE_MODEL_GATEWAY_KEY_MISSING_MESSAGE);
  });
});
