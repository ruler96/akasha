// NB ADR 0010: media lives under the key of its owner, so one owner can never name another owner's object.
export function mediaKeyOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): string {
  return `owners/${ownerId}/media/${sha256}`;
}

// NB ADR 0010: a multipart upload is assembled under a staging key and copied to the media key only after its digest matches, so a failed upload never touches a verified object.
export function stagingKeyOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): string {
  return `owners/${ownerId}/staging/${sha256}`;
}
