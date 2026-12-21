export enum ProviderFailureKind {
  NotConfigured = 'NotConfigured',
  Unauthorized = 'Unauthorized',
  Rejected = 'Rejected',
  RateLimited = 'RateLimited',
  ProviderDown = 'ProviderDown',
  Timeout = 'Timeout',
  Network = 'Network',
  Oversized = 'Oversized',
  Malformed = 'Malformed',
  Truncated = 'Truncated',
  QuotaExhausted = 'QuotaExhausted',
  BudgetExhausted = 'BudgetExhausted',
}

export enum ProviderConsumer {
  Verification = 'Verification',
  Extraction = 'Extraction',
  Embedding = 'Embedding',
}

export enum FailureDisposition {
  Degrade = 'Degrade',
  Retry = 'Retry',
  Defer = 'Defer',
  Permanent = 'Permanent',
}

const VERIFICATION_DISPOSITION_BY_KIND: Record<ProviderFailureKind, FailureDisposition> = {
  [ProviderFailureKind.NotConfigured]: FailureDisposition.Permanent,
  [ProviderFailureKind.Unauthorized]: FailureDisposition.Permanent,
  [ProviderFailureKind.Rejected]: FailureDisposition.Degrade,
  [ProviderFailureKind.RateLimited]: FailureDisposition.Degrade,
  [ProviderFailureKind.ProviderDown]: FailureDisposition.Degrade,
  [ProviderFailureKind.Timeout]: FailureDisposition.Degrade,
  [ProviderFailureKind.Network]: FailureDisposition.Degrade,
  [ProviderFailureKind.Oversized]: FailureDisposition.Degrade,
  [ProviderFailureKind.Malformed]: FailureDisposition.Degrade,
  [ProviderFailureKind.Truncated]: FailureDisposition.Degrade,
  [ProviderFailureKind.QuotaExhausted]: FailureDisposition.Degrade,
  [ProviderFailureKind.BudgetExhausted]: FailureDisposition.Degrade,
};

const EXTRACTION_DISPOSITION_BY_KIND: Record<ProviderFailureKind, FailureDisposition> = {
  [ProviderFailureKind.NotConfigured]: FailureDisposition.Permanent,
  [ProviderFailureKind.Unauthorized]: FailureDisposition.Permanent,
  [ProviderFailureKind.Rejected]: FailureDisposition.Permanent,
  [ProviderFailureKind.RateLimited]: FailureDisposition.Retry,
  [ProviderFailureKind.ProviderDown]: FailureDisposition.Retry,
  [ProviderFailureKind.Timeout]: FailureDisposition.Retry,
  [ProviderFailureKind.Network]: FailureDisposition.Retry,
  [ProviderFailureKind.Oversized]: FailureDisposition.Permanent,
  [ProviderFailureKind.Malformed]: FailureDisposition.Retry,
  [ProviderFailureKind.Truncated]: FailureDisposition.Permanent,
  [ProviderFailureKind.QuotaExhausted]: FailureDisposition.Defer,
  [ProviderFailureKind.BudgetExhausted]: FailureDisposition.Defer,
};

const EMBEDDING_DISPOSITION_BY_KIND: Record<ProviderFailureKind, FailureDisposition> = {
  [ProviderFailureKind.NotConfigured]: FailureDisposition.Permanent,
  [ProviderFailureKind.Unauthorized]: FailureDisposition.Permanent,
  [ProviderFailureKind.Rejected]: FailureDisposition.Degrade,
  [ProviderFailureKind.RateLimited]: FailureDisposition.Degrade,
  [ProviderFailureKind.ProviderDown]: FailureDisposition.Degrade,
  [ProviderFailureKind.Timeout]: FailureDisposition.Degrade,
  [ProviderFailureKind.Network]: FailureDisposition.Degrade,
  [ProviderFailureKind.Oversized]: FailureDisposition.Degrade,
  [ProviderFailureKind.Malformed]: FailureDisposition.Degrade,
  [ProviderFailureKind.Truncated]: FailureDisposition.Degrade,
  [ProviderFailureKind.QuotaExhausted]: FailureDisposition.Degrade,
  [ProviderFailureKind.BudgetExhausted]: FailureDisposition.Degrade,
};

const DISPOSITION_BY_CONSUMER: Record<ProviderConsumer, Record<ProviderFailureKind, FailureDisposition>> = {
  [ProviderConsumer.Verification]: VERIFICATION_DISPOSITION_BY_KIND,
  [ProviderConsumer.Extraction]: EXTRACTION_DISPOSITION_BY_KIND,
  [ProviderConsumer.Embedding]: EMBEDDING_DISPOSITION_BY_KIND,
};

export function dispositionOf({ consumer, kind }: { consumer: ProviderConsumer; kind: ProviderFailureKind }): FailureDisposition {
  return DISPOSITION_BY_CONSUMER[consumer][kind];
}
