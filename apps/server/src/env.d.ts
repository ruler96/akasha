declare namespace Cloudflare {
  interface Env {
    DIRECTORY: D1Database;
    BRAIN: DurableObjectNamespace<import('./adapters/durable-brain-store').DurableBrainStore>;
    MEDIA_PREPARER?: DurableObjectNamespace<import('./adapters/durable-media-preparation-container').DurableMediaPreparationContainer>;
    OAUTH_KV: KVNamespace;
    MEDIA: R2Bucket;
    AI: Ai;
    INVITE_LIMITER: RateLimit;
    AUTHORIZE_LIMITER: RateLimit;
    REGISTER_LIMITER: RateLimit;
    TOKEN_LIMITER: RateLimit;
    MCP_LIMITER: RateLimit;
    TYPESAFE_API_KEY?: string;
    OPENROUTER_API_KEY?: string;
    OPENROUTER_BASE_URL: string;
    JEV_SYSTEM_ONE_URL: string;
    OPERATOR_TOKEN?: string;
    PUBLIC_ORIGIN: string;
    JEV_DAILY_SPEND_CAP_USD: string;
    EMBEDDING_DAILY_SPEND_CAP_USD: string;
    EDGE_DAILY_SPEND_CAP_USD: string;
    EDGE_TOTAL_SPEND_CAP_USD: string;
    TRUSTED_REDIRECT_URIS: string;
    EXPOSE_SQL_ERROR_CAUSE?: string;
  }
}
