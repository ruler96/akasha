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

export enum FailureDisposition {
  Degrade = 'Degrade',
  Retry = 'Retry',
  Defer = 'Defer',
  Permanent = 'Permanent',
}

const DISPOSITION_BY_KIND: Record<ProviderFailureKind, FailureDisposition> = {
  [ProviderFailureKind.NotConfigured]: FailureDisposition.Permanent,
  [ProviderFailureKind.Unauthorized]: FailureDisposition.Permanent,
  [ProviderFailureKind.Rejected]: FailureDisposition.Permanent,
  [ProviderFailureKind.RateLimited]: FailureDisposition.Retry,
  [ProviderFailureKind.ProviderDown]: FailureDisposition.Retry,
  [ProviderFailureKind.Timeout]: FailureDisposition.Retry,
  [ProviderFailureKind.Network]: FailureDisposition.Retry,
  [ProviderFailureKind.Oversized]: FailureDisposition.Permanent,
  [ProviderFailureKind.Malformed]: FailureDisposition.Permanent,
  [ProviderFailureKind.Truncated]: FailureDisposition.Permanent,
  [ProviderFailureKind.QuotaExhausted]: FailureDisposition.Permanent,
  [ProviderFailureKind.BudgetExhausted]: FailureDisposition.Defer,
};

export function dispositionOf({ kind }: { kind: ProviderFailureKind }): FailureDisposition {
  return DISPOSITION_BY_KIND[kind];
}
