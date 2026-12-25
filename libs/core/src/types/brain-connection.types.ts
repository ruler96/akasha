import type { Fetcher } from '../fetcher';
import type { BrainConnection } from '../brain-connection';

export type BrainConnector = (input: { session: { serverUrl: string; token: string }; fetcher: Fetcher }) => BrainConnection;
