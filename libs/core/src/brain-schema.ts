export type BrainSchema = { apply: () => void; reset: () => void };

export class BrainSchemaError extends Error {}
