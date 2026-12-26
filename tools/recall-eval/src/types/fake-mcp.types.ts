export type FakeSource = { sourceId: string; title: string; text: string };

export type FakeMcpCall = { tool: string; args: Record<string, unknown>; authorization: string | null };
