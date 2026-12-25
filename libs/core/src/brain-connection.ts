import type { Fetcher } from './fetcher';
import type { MediaTransferPort } from './media-transfer-port';

export type BrainSession = { serverUrl: string; token: string };

export type BrainConnection = {
  callToolText: ({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }) => Promise<string>;
  callTool: <Answer>({
    name,
    toolArguments,
    parse,
  }: {
    name: string;
    toolArguments: Record<string, unknown>;
    parse: (value: unknown) => Answer;
  }) => Promise<Answer>;
  media: MediaTransferPort;
};

export type BrainConnector = (input: { session: BrainSession; fetcher: Fetcher }) => BrainConnection;
