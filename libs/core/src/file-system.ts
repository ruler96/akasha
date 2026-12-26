export enum SymlinkPolicy {
  Follow = 'follow',
  Refuse = 'refuse',
}

export enum WriteDisposition {
  Truncate = 'truncate',
  ExclusiveCreate = 'exclusive-create',
  Append = 'append',
}

export enum FileEntryKind {
  File = 'file',
  Directory = 'directory',
  Other = 'other',
}

export enum DigestAlgorithm {
  Sha256 = 'sha256',
}
