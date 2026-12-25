import type { BrainConnection, Fetcher } from '@akasha/core';
import { answerTextOf, callToolText } from './protocol-client';
import type { McpSession } from '../types/protocol-client.types';

export function brainConnectionOf({ session, fetcher }: { session: McpSession; fetcher: Fetcher }): BrainConnection {
  return {
    callToolText: ({ name, toolArguments }) => callToolText({ session, fetcher, name, toolArguments }),
    callTool: async ({ name, toolArguments, parse }) => {
      const text = await callToolText({ session, fetcher, name, toolArguments });
      return parse(JSON.parse(answerTextOf({ text })));
    },
  };
}
