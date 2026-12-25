import type { Fetcher } from '@akasha/client';

export type FakeSource = { sourceId: string; title: string; text: string };

export type FakeMcpCall = { tool: string; args: Record<string, unknown>; authorization: string | null };

export type FakeMcp = {
  fetcher: Fetcher;
  calls: FakeMcpCall[];
  refreshes: { refreshToken: string }[];
  latestRefreshToken: () => string;
  invalidateAccessToken: () => void;
};
