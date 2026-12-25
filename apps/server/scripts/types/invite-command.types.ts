export type InviteArguments = { label: string; ownerId: string | null; isRemote: boolean; persistTo: string | null };

export type InviteRecordInput = { tokenHash: string; label: string; ownerId: string | null; createdAt: Date };
