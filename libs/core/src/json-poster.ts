export type JsonPoster = (request: { url: string; body: unknown }) => Promise<Response>;
