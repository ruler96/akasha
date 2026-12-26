import { EdgeCompletionReplyKind, type EdgeCompletionPort } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { chunkEdgeModelsOver } from '../src/chunk-edge-models';

const COMPLETION: EdgeCompletionPort = {
  model: 'fake-model',
  complete: async () => ({ kind: EdgeCompletionReplyKind.Unreachable, timedOut: false }),
};

describe('the chunk edge models', () => {
  it('are absent when the model gateway is not configured, without building the completion', () => {
    const models = chunkEdgeModelsOver({
      isConfigured: false,
      completionOf: () => {
        throw new Error('built');
      },
    });
    expect(models).toBeNull();
  });

  it('build the extractor and the judge over the configured completion', () => {
    const models = chunkEdgeModelsOver({ isConfigured: true, completionOf: () => COMPLETION });
    expect(models?.extractor.identity.model).toBe('fake-model');
    expect(models?.judge.identity.model).toBe('fake-model');
  });
});
