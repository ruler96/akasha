import { describe, expect, it } from 'vitest';
import { parseBatchOutput } from './batch-output';
import { FailureReason } from './classification';

const validClassification = {
  id: 'item-a',
  domains: ['money'],
  sensitivity: 'personal',
  summary: 'Resumo',
  people: [],
  dates: [{ iso: '2026-12-14', what: '14/12/2026' }],
  commitments: [],
  facts: [],
  injectionSuspected: false,
};

describe('parseBatchOutput', () => {
  it('turns an empty model response into a failure for every item in the batch', () => {
    const result = parseBatchOutput({ outputText: null, expectedIds: ['item-a', 'item-b'] });
    expect(result.results).toEqual([]);
    expect(result.failures).toEqual([
      { id: 'item-a', reason: FailureReason.EmptyResponse },
      { id: 'item-b', reason: FailureReason.EmptyResponse },
    ]);
  });

  it('reads a JSON array even with text around it', () => {
    const result = parseBatchOutput({
      outputText: `Segue:\n${JSON.stringify([validClassification])}\nFim`,
      expectedIds: ['item-a'],
    });
    expect(result.results.map((item) => item.id)).toEqual(['item-a']);
    expect(result.failures).toEqual([]);
  });

  it('flags a per-item failure when the sensitivity field is invalid', () => {
    const result = parseBatchOutput({
      outputText: JSON.stringify([{ ...validClassification, sensitivity: 'secreto' }]),
      expectedIds: ['item-a'],
    });
    expect(result.results).toEqual([]);
    expect(result.failures).toEqual([expect.objectContaining({ id: 'item-a', reason: FailureReason.InvalidOutput })]);
  });

  it('flags as missing the item that did not come back in the list', () => {
    const result = parseBatchOutput({
      outputText: JSON.stringify([validClassification]),
      expectedIds: ['item-a', 'item-b'],
    });
    expect(result.failures).toEqual([{ id: 'item-b', reason: FailureReason.Missing }]);
  });

  it('flags every item as without a JSON array when the output has no list', () => {
    const result = parseBatchOutput({ outputText: 'Não consegui classificar.', expectedIds: ['item-a'] });
    expect(result.failures).toEqual([{ id: 'item-a', reason: FailureReason.NoJsonArray }]);
  });

  it('flags every item as without a JSON array when the JSON is broken', () => {
    const result = parseBatchOutput({ outputText: '[{"id": "item-a",', expectedIds: ['item-a'] });
    expect(result.failures).toEqual([{ id: 'item-a', reason: FailureReason.NoJsonArray }]);
  });
});
