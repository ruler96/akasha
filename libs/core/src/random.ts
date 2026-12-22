export type Random = { uuid: () => string; fraction: () => number };

export const systemRandom: Random = { uuid: () => crypto.randomUUID(), fraction: () => Math.random() };
