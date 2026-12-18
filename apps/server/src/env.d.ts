declare namespace Cloudflare {
  interface Env {
    DIRECTORY: D1Database;
    BRAIN: DurableObjectNamespace<import('./brain-store').BrainStore>;
    OAUTH_KV: KVNamespace;
    MEDIA: R2Bucket;
    AI: Ai;
    INVITE_LIMITER: RateLimit;
    AUTHORIZE_LIMITER: RateLimit;
    REGISTER_LIMITER: RateLimit;
    TOKEN_LIMITER: RateLimit;
    MCP_LIMITER: RateLimit;
    TYPESAFE_API_KEY?: string;
    PUBLIC_ORIGIN: string;
    JEV_LANGUAGE: string;
    TRUSTED_REDIRECT_URIS: string;
  }
}
