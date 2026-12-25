import type { BrainConnection } from '../src/brain-connection';

export type AnswerTextOf = ({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }) => Promise<string>;

export function createFakeBrainConnection({ answerTextOf }: { answerTextOf: AnswerTextOf }): BrainConnection {
  return {
    callToolText: ({ name, toolArguments }) => answerTextOf({ name, toolArguments }),
    callTool: async ({ name, toolArguments, parse }) => parse(JSON.parse(await answerTextOf({ name, toolArguments }))),
  };
}
