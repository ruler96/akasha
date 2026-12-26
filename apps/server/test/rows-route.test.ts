import { describe, expect, it } from 'vitest';
import { routedResponseOf } from '../e2e/rows-route';
import { type RowsBrain } from '../e2e/types/rows-route.types';

const NO_ENV = {} as Cloudflare.Env;
const NO_CONTEXT = {} as ExecutionContext;
const OPAQUE_STATEMENT = 'statement the route hands to the brain untouched';

describe('e2e rows route', () => {
  it('hands every other path to the fallback', async () => {
    const response = await routedResponseOf({
      request: new Request('http://localhost/other'),
      env: NO_ENV,
      context: NO_CONTEXT,
      fallback: async () => new Response('fallback'),
      brainOf: () => {
        throw new Error('the brain is not reached');
      },
    });
    expect(await response.text()).toBe('fallback');
  });

  it('runs the statement on the owner brain and returns its rows', async () => {
    const calls: { ownerId: string; sql: string; params: unknown[] }[] = [];
    const brain: RowsBrain = {
      rows: async ({ sql, params }) => (calls.push({ ownerId: 'owner-a', sql, params }), [{ count: 2 }]),
    };
    const response = await routedResponseOf({
      request: new Request('http://localhost/e2e/rows', {
        method: 'POST',
        body: JSON.stringify({ ownerId: 'owner-a', sql: OPAQUE_STATEMENT, params: [] }),
      }),
      env: NO_ENV,
      context: NO_CONTEXT,
      fallback: async () => new Response('fallback'),
      brainOf: ({ ownerId }) => {
        expect(ownerId).toBe('owner-a');
        return brain;
      },
    });
    expect(await response.json()).toEqual([{ count: 2 }]);
    expect(calls).toEqual([{ ownerId: 'owner-a', sql: OPAQUE_STATEMENT, params: [] }]);
  });
});
