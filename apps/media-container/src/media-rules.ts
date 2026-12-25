import { MISSING_REQUEST_URL_MESSAGE, TILES_MAX_BAND_COUNT } from './constants';

export type StartRequest = { mime: string; size: number; extractText: boolean; fromPage: number };

export type TilesRequest = { mime: string; size: number; bandCount: number };

function isSizedRequest(value: unknown): value is { mime: string; size: number } {
  if (typeof value !== 'object' || value === null) return false;
  const { mime, size } = value as Record<string, unknown>;
  return typeof mime === 'string' && typeof size === 'number' && Number.isInteger(size) && size >= 0;
}

export function startRequestGuardOf({ firstPage }: { firstPage: number }): (value: unknown) => value is StartRequest {
  return (value): value is StartRequest => {
    if (!isSizedRequest(value)) return false;
    const { extractText, fromPage } = value as Record<string, unknown>;
    return typeof extractText === 'boolean' && typeof fromPage === 'number' && Number.isInteger(fromPage) && fromPage >= firstPage;
  };
}

export function isTilesRequest(value: unknown): value is TilesRequest {
  if (!isSizedRequest(value)) return false;
  const { bandCount } = value as Record<string, unknown>;
  return typeof bandCount === 'number' && Number.isInteger(bandCount) && bandCount > 0 && bandCount <= TILES_MAX_BAND_COUNT;
}

export function routeUrlOf({ url, baseUrl }: { url: string | undefined; baseUrl: string }): URL {
  if (url === undefined) throw new Error(MISSING_REQUEST_URL_MESSAGE);
  return new URL(url, baseUrl);
}

export type MediaRules = {
  isStartRequest: (value: unknown) => value is StartRequest;
  isTilesRequest: (value: unknown) => value is TilesRequest;
  routeUrlOf: (input: { url: string | undefined; baseUrl: string }) => URL;
};

export function mediaRulesOf({ firstPage }: { firstPage: number }): MediaRules {
  return {
    isStartRequest: startRequestGuardOf({ firstPage }),
    isTilesRequest,
    routeUrlOf,
  };
}
