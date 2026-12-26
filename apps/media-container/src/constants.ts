import { MEDIA_MAX_BYTES } from '@akasha/core';

export const CONTAINER_PORT = 8080;
export const ALL_INTERFACES_HOST = '0.0.0.0';
export const BIND_FAILURE_EXIT_CODE = 1;
export const WORK_DIRECTORY = '/work';
export const INPUT_FILE_NAME = 'input';
export const RENDITIONS_DIRECTORY_NAME = 'renditions';
export const INPUT_LABEL = 'original';
export const RENDITION_ROUTE_PREFIX = '/renditions/';
export const OFFSET_PARAMETER = 'offset';
export const BASE_URL = 'http://container';
export const MISSING_REQUEST_URL_MESSAGE = 'The request has no url';
export const NOT_TCP_ADDRESS_MESSAGE = 'The server is not bound to a TCP port';
export const START_BODY_MAX_BYTES = 1024;
export const UPLOAD_MAX_BYTES = MEDIA_MAX_BYTES;
export const TILES_MAX_BAND_COUNT = 8;

export enum Route {
  Input = '/input',
  Start = '/start',
  Tiles = '/tiles',
  Status = '/status',
  Root = '/',
}

export enum PreparationStatus {
  Idle = 'idle',
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
}

export enum HttpStatus {
  Ok = 200,
  Accepted = 202,
  BadRequest = 400,
  NotFound = 404,
  UnprocessableEntity = 422,
  MethodNotAllowed = 405,
  Conflict = 409,
  PayloadTooLarge = 413,
  InternalServerError = 500,
}

export enum HttpHeader {
  ContentType = 'content-type',
  ContentLength = 'content-length',
}

export const JSON_CONTENT_TYPE = 'application/json';
