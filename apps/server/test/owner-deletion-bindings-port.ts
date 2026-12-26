export type OwnerDeletionBindingsPort = {
  interruptedMediaBucketOf({ interruption }: { interruption: string }): Cloudflare.Env['MEDIA'];
  pagedMediaBucketOf({
    keys,
    pageSize,
    deletedBatches,
  }: {
    keys: string[];
    pageSize: number;
    deletedBatches: string[][];
  }): Cloudflare.Env['MEDIA'];
  pagedOauthNamespaceOf({ names, pageSize, deleted }: { names: string[]; pageSize: number; deleted: string[] }): Cloudflare.Env['OAUTH_KV'];
};
