export type Toolbox = { call: (input: { name: string; args: Record<string, unknown> }) => Promise<unknown>; ownerId: string };
