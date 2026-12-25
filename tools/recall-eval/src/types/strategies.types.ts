export type SearchStrategy = { name: string; queriesOf: (input: { question: string }) => string[][] };
