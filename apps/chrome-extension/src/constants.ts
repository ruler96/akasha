import { MCP_ROUTE, MILLISECONDS_PER_SECOND } from '@akasha/client';

export const AKASHA_ORIGIN = 'http://localhost:8789';
export const MCP_ADDRESS = `${AKASHA_ORIGIN}${MCP_ROUTE}`;
export const CLIENT_NAME = 'akasha Chrome extension';
export const REMEMBER_MENU_ID = 'remember-selection';
export const REMEMBER_MENU_TITLE = 'Remember in akasha';
export const REMEMBER_SOURCE_TITLE = 'Selection from the browser';
export const REMEMBER_MODEL = 'chrome-extension';
export const SELECTION_CONTEXT = 'selection';
export const VERIFIER_BYTES = 32;
export const STATE_BYTES = 16;
export const CODE_CHALLENGE_ALGORITHM = 'SHA-256';
export const PADDING_PATTERN = /=+$/;
export const ACCESS_TOKEN_REFRESH_MARGIN_MILLISECONDS = 60 * MILLISECONDS_PER_SECOND;
export const BADGE_TEXT_ATTENTION = '!';
export const BADGE_TEXT_CLEAR = '';
export const ACTION_TITLE_DEFAULT = 'akasha';
export const NO_BOX_MESSAGE = 'Pick a box in the akasha popup first';
export const NOT_SIGNED_IN_MESSAGE = 'Sign in to akasha first';
export const SIGN_IN_NOT_COMPLETED_MESSAGE = 'Sign-in was not completed';
export const STATE_MISMATCH_MESSAGE = 'The sign-in answer does not match the request';
export const MISSING_CODE_MESSAGE = 'The sign-in answer has no code';
export const UNKNOWN_ERROR_MESSAGE = 'Unknown error';

export enum StorageKey {
  ClientId = 'clientId',
  RefreshToken = 'refreshToken',
  AccessToken = 'accessToken',
  AccessTokenExpiresAt = 'accessTokenExpiresAt',
  SelectedBoxSlug = 'selectedBoxSlug',
}

export enum MessageKind {
  SignIn = 'sign-in',
  Remember = 'remember',
}

export enum ElementId {
  SignIn = 'sign-in',
  Box = 'box',
  Status = 'status',
}
