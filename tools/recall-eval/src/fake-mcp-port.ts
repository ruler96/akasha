import { type Fetcher } from '@akasha/client';
import { type FakeMcpCall } from './types/fake-mcp.types';

export type FakeMcp = {
  fetcher: Fetcher;
  calls: FakeMcpCall[];
  refreshes: { refreshToken: string }[];
  latestRefreshToken: () => string;
  invalidateAccessToken: () => void;
};
