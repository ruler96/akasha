import { describe, expect, it } from 'vitest';
import type { BrainConnection } from '../src/brain-connection-port';

const TOOL_NAME = 'status';
const TOOL_ARGUMENTS = { limit: 3 };
const ANSWER = { count: 2 };
const FAILURE_MESSAGE = 'tool failed';

type AnswerTextOf = ({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }) => Promise<string>;

export function describeBrainConnectionContract({
  name,
  connectionOf,
}: {
  name: string;
  connectionOf: ({ answerTextOf }: { answerTextOf: AnswerTextOf }) => BrainConnection;
}): void {
  describe(`brain connection contract: ${name}`, () => {
    it('hands the tool name and arguments to the tool and returns the answer text', async () => {
      const received: { name: string; toolArguments: Record<string, unknown> }[] = [];
      const connection = connectionOf({
        answerTextOf: async (request) => {
          received.push(request);
          return JSON.stringify(ANSWER);
        },
      });
      expect(await connection.callToolText({ name: TOOL_NAME, toolArguments: TOOL_ARGUMENTS })).toBe(JSON.stringify(ANSWER));
      expect(received).toEqual([{ name: TOOL_NAME, toolArguments: TOOL_ARGUMENTS }]);
    });

    it('parses the answer JSON with the given parser', async () => {
      const connection = connectionOf({ answerTextOf: async () => JSON.stringify(ANSWER) });
      const count = await connection.callTool({
        name: TOOL_NAME,
        toolArguments: TOOL_ARGUMENTS,
        parse: (value) => (value as typeof ANSWER).count,
      });
      expect(count).toBe(ANSWER.count);
    });

    it('lets a failure of the tool reach the caller', async () => {
      const connection = connectionOf({
        answerTextOf: async () => {
          throw new Error(FAILURE_MESSAGE);
        },
      });
      await expect(connection.callToolText({ name: TOOL_NAME, toolArguments: TOOL_ARGUMENTS })).rejects.toThrow(FAILURE_MESSAGE);
      await expect(connection.callTool({ name: TOOL_NAME, toolArguments: TOOL_ARGUMENTS, parse: (value) => value })).rejects.toThrow(
        FAILURE_MESSAGE,
      );
    });
  });
}
