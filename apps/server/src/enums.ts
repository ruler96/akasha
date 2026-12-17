export enum CodeChallengeMethod {
  S256 = 'S256',
}

export enum HttpMethod {
  Get = 'GET',
  Head = 'HEAD',
  Post = 'POST',
}

export enum HttpStatus {
  Ok = 200,
  Redirect = 302,
  BadRequest = 400,
  Unauthorized = 401,
  Forbidden = 403,
  NotFound = 404,
  MethodNotAllowed = 405,
  PayloadTooLarge = 413,
  TooManyRequests = 429,
}

export enum HttpHeader {
  Authorization = 'authorization',
  CacheControl = 'cache-control',
  ClientAddress = 'cf-connecting-ip',
  ContentSecurityPolicy = 'content-security-policy',
  ContentLength = 'content-length',
  ContentType = 'content-type',
  ContentTypeOptions = 'x-content-type-options',
  Origin = 'origin',
  ReferrerPolicy = 'referrer-policy',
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
