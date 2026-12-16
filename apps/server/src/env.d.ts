declare namespace Cloudflare {
  interface Env {
    DATABASE: D1Database;
    OAUTH_KV: KVNamespace;
    OWNER_SECRET: string;
    TYPESAFE_API_KEY: string;
    RESOURCE_URL: string;
    ISSUER_ORIGIN: string;
    JEV_LANGUAGE: string;
  }
}
