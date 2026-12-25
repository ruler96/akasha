import type { Fetcher } from '../fetcher-port';
import type { BrainConnection } from '../brain-connection-port';

export type BrainConnector = (input: { session: { serverUrl: string; token: string }; fetcher: Fetcher }) => BrainConnection;
