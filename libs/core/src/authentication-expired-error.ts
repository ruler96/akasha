import { HTTP_UNAUTHORIZED_STATUS_CODE } from './constants';

export class AuthenticationExpiredError extends Error {
  constructor() {
    super(
      `Server answered ${HTTP_UNAUTHORIZED_STATUS_CODE}: the token was rejected or has expired; run akasha login (or set a fresh AKASHA_TOKEN) and run the same command again`,
    );
  }
}
