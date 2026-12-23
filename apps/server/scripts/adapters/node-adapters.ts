export const httpFetch: typeof fetch = (input, init) => fetch(input, init);

export function processEnvironment(): NodeJS.ProcessEnv {
  return process.env;
}
