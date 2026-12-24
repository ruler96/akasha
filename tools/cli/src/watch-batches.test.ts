import { describe, expect, it } from 'vitest';
import { nodePauseOf } from './adapters/node-adapters';
import { NEVER_ABORTED_SIGNAL } from './constants';
import { mapInBatchesOf } from './watch-batches';

const BATCH_SIZE = 4;
const ITEM_COUNT = 20;
const PAUSE_MILLISECONDS = 1;

describe('mapInBatchesOf', () => {
  it('never runs more items at once than the batch size, and keeps the order of the results', async () => {
    const items = Array.from({ length: ITEM_COUNT }, (_, index) => index);
    let inFlight = 0;
    let maxInFlight = 0;

    const results = await mapInBatchesOf({
      items,
      batchSize: BATCH_SIZE,
      run: async (item) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await nodePauseOf()({ milliseconds: PAUSE_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
        inFlight -= 1;
        return item * 2;
      },
    });

    expect(maxInFlight).toBe(BATCH_SIZE);
    expect(results).toEqual(items.map((item) => item * 2));
  });
});
