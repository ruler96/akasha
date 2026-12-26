import type { BrainConnection } from '../src/brain-connection-port';
import type { MediaTransferPort } from '../src/media-transfer-port';

type AnswerTextOf = ({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }) => Promise<string>;

type RecordedToolCall = { tool: string; arguments: Record<string, unknown> };

type FakeBrainConnection = BrainConnection & { calls: RecordedToolCall[] };

export function createFakeBrainConnection({
  answerTextOf,
  media = unfakedMedia,
}: {
  answerTextOf: AnswerTextOf;
  media?: MediaTransferPort;
}): FakeBrainConnection {
  const calls: RecordedToolCall[] = [];
  async function answeredTextOf({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }): Promise<string> {
    calls.push({ tool: name, arguments: toolArguments });
    return answerTextOf({ name, toolArguments });
  }
  return {
    calls,
    callToolText: answeredTextOf,
    callTool: async ({ name, toolArguments, parse }) => parse(JSON.parse(await answeredTextOf({ name, toolArguments }))),
    media,
  };
}

function unfaked(): never {
  throw new Error('Media transfer is not faked here');
}

const unfakedMedia: MediaTransferPort = {
  putSingle: unfaked,
  startUpload: unfaked,
  putPart: unfaked,
  completeUpload: unfaked,
  openMedia: unfaked,
};
