// NB ADR 0010: media lives under the key of its owner, so one owner can never name another owner's object.
export function mediaKeyOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): string {
  return `owners/${ownerId}/media/${sha256}`;
}

// NB ADR 0010: a multipart upload is assembled under a staging key and copied to the media key only after its digest matches, so a failed upload never touches a verified object.
export function stagingKeyOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): string {
  return `owners/${ownerId}/staging/${sha256}`;
}

// NB ADR 0023: every object an owner has is under this prefix, so deleting an owner removes exactly that owner's objects and no other.
export function ownerObjectsPrefixOf({ ownerId }: { ownerId: string }): string {
  return `owners/${ownerId}/`;
}

// NB ADR 0023: a handoff attachment lives under its owner's prefix and its handoff's segment, so closing one handoff never removes bytes another handoff uses.
export function handoffAttachmentKeyOf({ ownerId, handoffId, sha256 }: { ownerId: string; handoffId: number; sha256: string }): string {
  return `owners/${ownerId}/handoff/${handoffId}/${sha256}`;
}

const MEDIA_PREPARATION_INSTANCE_SEPARATOR = ':';

export function preparationInstanceNameOf({ ownerId, sha256 }: { ownerId: string; sha256: string }): string {
  return `${ownerId}${MEDIA_PREPARATION_INSTANCE_SEPARATOR}${sha256}`;
}
