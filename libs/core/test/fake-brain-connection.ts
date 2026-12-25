import type { BrainConnection } from '../src/brain-connection-port';

type AnswerTextOf = ({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }) => Promise<string>;

type RecordedToolCall = { tool: string; arguments: Record<string, unknown> };

type FakeBrainConnection = BrainConnection & { calls: RecordedToolCall[] };

export function createFakeBrainConnection({ answerTextOf }: { answerTextOf: AnswerTextOf }): FakeBrainConnection {
  const calls: RecordedToolCall[] = [];
  async function answeredTextOf({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }): Promise<string> {
    calls.push({ tool: name, arguments: toolArguments });
    return answerTextOf({ name, toolArguments });
  }
  return {
    calls,
    callToolText: answeredTextOf,
    callTool: async ({ name, toolArguments, parse }) => parse(JSON.parse(await answeredTextOf({ name, toolArguments }))),
  };
}
