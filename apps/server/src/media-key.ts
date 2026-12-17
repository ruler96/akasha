// NB ADR 0010: media lives under the key of its owner, so one owner can never name another owner's object.
export function mediaKeyOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): string {
  return `owners/${ownerId}/media/${sha256}`;
}
