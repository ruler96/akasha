import type { Fetcher } from '../fetcher-port';
import type { BrainConnection } from '../brain-connection-port';

export type BrainSession = { serverUrl: string; token: string };

export type BrainConnector = (input: { session: BrainSession; fetcher: Fetcher }) => BrainConnection;
