import { describe, expect, it } from 'vitest';
import { describeBrainConnectionContract } from './brain-connection-contract';
import { createFakeBrainConnection } from './fake-brain-connection';

describeBrainConnectionContract({ name: 'fake brain connection', connectionOf: createFakeBrainConnection });

describe('fake brain connection recording', () => {
  it('records every call with its tool and arguments, in order', async () => {
    const connection = createFakeBrainConnection({ answerTextOf: async () => '{}' });
    await connection.callToolText({ name: 'first', toolArguments: { cursor: null } });
    await connection.callTool({ name: 'second', toolArguments: { limit: 2 }, parse: (value) => value });
    expect(connection.calls).toEqual([
      { tool: 'first', arguments: { cursor: null } },
      { tool: 'second', arguments: { limit: 2 } },
    ]);
  });
});
