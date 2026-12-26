export enum CodeChallengeMethod {
  S256 = 'S256',
}

export enum HttpMethod {
  Delete = 'DELETE',
  Get = 'GET',
  Head = 'HEAD',
  Post = 'POST',
  Put = 'PUT',
}

export enum HttpStatus {
  Ok = 200,
  Redirect = 302,
  BadRequest = 400,
  Unauthorized = 401,
  Forbidden = 403,
  NotFound = 404,
  MethodNotAllowed = 405,
  Conflict = 409,
  LengthRequired = 411,
  PayloadTooLarge = 413,
  InternalServerError = 500,
  UnprocessableEntity = 422,
  TooManyRequests = 429,
  ServiceUnavailable = 503,
}

export enum HttpHeader {
  AcceptLanguage = 'accept-language',
  Authorization = 'authorization',
  CacheControl = 'cache-control',
  ClientAddress = 'cf-connecting-ip',
  ContentSecurityPolicy = 'content-security-policy',
  ContentDisposition = 'content-disposition',
  ContentLength = 'content-length',
  ContentType = 'content-type',
  ContentTypeOptions = 'x-content-type-options',
  Origin = 'origin',
  ReferrerPolicy = 'referrer-policy',
  RetryAfter = 'retry-after',
  WwwAuthenticate = 'www-authenticate',
}

export enum ContentType {
  Html = 'text/html; charset=utf-8',
  Json = 'application/json',
  Text = 'text/plain; charset=utf-8',
}

export enum ChallengeKind {
  Registration = 'registration',
  Authentication = 'authentication',
  Approval = 'approval',
}

export enum PreparationInstanceStatus {
  Idle = 'idle',
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
}

export enum VisionFinishReason {
  Stop = 'stop',
  Length = 'length',
}

export enum BrainRecoveryKind {
  Bookmark = 'bookmark',
  Restore = 'restore',
}

export enum BrainRecoveryStatus {
  Armed = 'armed',
  Completed = 'completed',
  Failed = 'failed',
}

export enum BrainRecoveryFailure {
  Bookmark = 'bookmark',
  Store = 'store',
  Arm = 'arm',
  Restart = 'restart',
  Confirm = 'confirm',
  Settle = 'settle',
}

export enum OwnerDeletionMode {
  Plan = 'plan',
  Delete = 'delete',
}

export enum OwnerDeletionRefusal {
  NotFound = 'owner_not_found',
  NotSuspended = 'owner_not_suspended',
  ConfirmationMismatch = 'confirmation_mismatch',
}

export enum EdgeSpendLimit {
  Open = 'open',
  TotalLimitReached = 'total_limit_reached',
}

export enum EdgeExtractorState {
  Configured = 'configured',
  NotConfigured = 'not_configured',
}

export enum PreparationCleanupKind {
  Cleaned = 'cleaned',
  Failed = 'failed',
}
