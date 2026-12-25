import type { Fetcher } from '../fetcher';
import type { BrainConnection } from '../brain-connection';

export type BrainSession = { serverUrl: string; token: string };

export type BrainConnector = (input: { session: BrainSession; fetcher: Fetcher }) => BrainConnection;
