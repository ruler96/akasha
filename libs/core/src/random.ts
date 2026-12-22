export type Random = { uuid: () => string };

export const systemRandom: Random = { uuid: () => crypto.randomUUID() };
