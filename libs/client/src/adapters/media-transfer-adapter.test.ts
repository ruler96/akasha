import {
  AuthenticationExpiredError,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_SERVER_ERROR_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  HTTP_UNPROCESSABLE_STATUS_CODE,
  MediaUploadGoneError,
  type Fetcher,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import {
  MEDIA_REQUEST_TIMEOUT_MILLISECONDS,
  MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND,
  MEDIA_TRANSFER_TIMEOUT,
  MILLISECONDS_PER_SECOND,
} from '../constants';
import { ANSWER_POLICY } from '../answer-policy';
import { brainConnectionOf } from './brain-connection-adapter';

const SESSION = { serverUrl: 'https://akasha.example/mcp/', token: 'session-token' };
const SHA256 = 'a'.repeat(64);
const UPLOAD_ID = 'upload 1';
const ONE_MEGABYTE_BYTES = 1000 * 1000;
const ONE_MEGABYTE_TRANSFER_MILLISECONDS = 8000;
const COMPLETION_PART_COUNT = 5000;
const MEDIA_ADDRESS = `https://akasha.example/mcp/media/${SHA256}`;
const BEARER_AUTHORIZATION = 'Bearer session-token';

type SentRequest = { url: string; init: (RequestInit & { timeoutMilliseconds?: number }) | undefined };

function recordingFetcher({ answer }: { answer: () => Response }): { fetcher: Fetcher; sent: SentRequest[] } {
  const sent: SentRequest[] = [];
  const fetcher: Fetcher = async (input, init) => {
    sent.push({ url: String(input), init });
    return answer();
  };
  return { fetcher, sent };
}

function mediaOf({ fetcher }: { fetcher: Fetcher }) {
  return brainConnectionOf({ session: SESSION, fetcher, transferTimeout: MEDIA_TRANSFER_TIMEOUT, answerPolicy: ANSWER_POLICY }).media;
}

function headersOf({ request }: { request: SentRequest }): Headers {
  return new Headers(request.init?.headers);
}

describe('mediaTransferOf putSingle', () => {
  it('puts the bytes at the media address with the session token, the mime and the length', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response(null, { status: 200 }) });
    await mediaOf({ fetcher }).putSingle({ sha256: SHA256, mime: 'text/plain', bytes: new Uint8Array(5) });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(MEDIA_ADDRESS);
    expect(sent[0]?.init?.method).toBe('PUT');
    expect(headersOf({ request: sent[0]! }).get('authorization')).toBe(BEARER_AUTHORIZATION);
    expect(headersOf({ request: sent[0]! }).get('content-type')).toBe('text/plain');
    expect(headersOf({ request: sent[0]! }).get('content-length')).toBe('5');
  });

  it('bounds the request with the base timeout', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response(null, { status: 200 }) });
    await mediaOf({ fetcher }).putSingle({ sha256: SHA256, mime: 'text/plain', bytes: new Uint8Array(5) });
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(MEDIA_REQUEST_TIMEOUT_MILLISECONDS);
  });

  it('scales the timeout with the bytes it sends, at the transfer floor', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response(null, { status: 200 }) });
    await mediaOf({ fetcher }).putSingle({ sha256: SHA256, mime: 'text/plain', bytes: new Uint8Array(ONE_MEGABYTE_BYTES) });
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(MEDIA_REQUEST_TIMEOUT_MILLISECONDS + ONE_MEGABYTE_TRANSFER_MILLISECONDS);
  });

  it('takes the base and the floor of the timeout from the policy it is given', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response(null, { status: 200 }) });
    const media = brainConnectionOf({
      session: SESSION,
      fetcher,
      transferTimeout: { baseMilliseconds: 1000, floorBytesPerSecond: 10 },
      answerPolicy: ANSWER_POLICY,
    }).media;
    await media.putSingle({ sha256: SHA256, mime: 'text/plain', bytes: new Uint8Array(50) });
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(1000 + 5000);
  });

  it('takes the base timeout from the media constant', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response(null, { status: 200 }) });
    await mediaOf({ fetcher }).putSingle({ sha256: SHA256, mime: 'application/octet-stream', bytes: new Uint8Array(ONE_MEGABYTE_BYTES) });
    expect(sent[0]!.init!.timeoutMilliseconds! - ONE_MEGABYTE_TRANSFER_MILLISECONDS).toBe(MEDIA_REQUEST_TIMEOUT_MILLISECONDS);
  });

  it('refuses an unauthorized answer with the authentication error', async () => {
    const { fetcher } = recordingFetcher({ answer: () => new Response('no', { status: HTTP_UNAUTHORIZED_STATUS_CODE }) });
    await expect(mediaOf({ fetcher }).putSingle({ sha256: SHA256, mime: 'text/plain', bytes: new Uint8Array(1) })).rejects.toBeInstanceOf(
      AuthenticationExpiredError,
    );
  });

  it('names the status and the server message of any other failure', async () => {
    const { fetcher } = recordingFetcher({ answer: () => new Response('too big', { status: HTTP_SERVER_ERROR_STATUS_CODE }) });
    await expect(mediaOf({ fetcher }).putSingle({ sha256: SHA256, mime: 'text/plain', bytes: new Uint8Array(1) })).rejects.toThrow(
      'Server answered 500: too big',
    );
  });
});

describe('mediaTransferOf startUpload', () => {
  it('bounds the request with the base timeout', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => Response.json({ uploadId: UPLOAD_ID }) });
    await mediaOf({ fetcher }).startUpload({ sha256: SHA256, mime: 'video/mp4' });
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(MEDIA_REQUEST_TIMEOUT_MILLISECONDS);
  });
});

describe('mediaTransferOf multipart upload', () => {
  it('starts an upload with the mime and returns its id', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => Response.json({ uploadId: UPLOAD_ID }) });
    const uploadId = await mediaOf({ fetcher }).startUpload({ sha256: SHA256, mime: 'video/mp4' });
    expect(uploadId).toBe(UPLOAD_ID);
    expect(sent[0]?.url).toBe(`${MEDIA_ADDRESS}/uploads`);
    expect(sent[0]?.init?.method).toBe('POST');
    expect(headersOf({ request: sent[0]! }).get('content-type')).toBe('video/mp4');
    expect(headersOf({ request: sent[0]! }).get('authorization')).toBe(BEARER_AUTHORIZATION);
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(MEDIA_REQUEST_TIMEOUT_MILLISECONDS);
  });

  it('puts a numbered part at the encoded upload address and returns its etag', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => Response.json({ partNumber: 2, etag: 'etag-2' }) });
    const part = await mediaOf({ fetcher }).putPart({ sha256: SHA256, uploadId: UPLOAD_ID, partNumber: 2, bytes: new Uint8Array(3) });
    expect(part).toEqual({ partNumber: 2, etag: 'etag-2' });
    expect(sent[0]?.url).toBe(`${MEDIA_ADDRESS}/uploads/upload%201/2`);
    expect(sent[0]?.init?.method).toBe('PUT');
    expect(headersOf({ request: sent[0]! }).get('content-length')).toBe('3');
    expect(headersOf({ request: sent[0]! }).get('authorization')).toBe(BEARER_AUTHORIZATION);
  });

  it('scales the timeout of a part with its bytes, at the transfer floor', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => Response.json({ partNumber: 2, etag: 'etag-2' }) });
    await mediaOf({ fetcher }).putPart({ sha256: SHA256, uploadId: UPLOAD_ID, partNumber: 2, bytes: new Uint8Array(ONE_MEGABYTE_BYTES) });
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(MEDIA_REQUEST_TIMEOUT_MILLISECONDS + ONE_MEGABYTE_TRANSFER_MILLISECONDS);
  });

  it('completes the upload with the parts as a JSON body', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response(null, { status: 200 }) });
    const parts = [
      { partNumber: 1, etag: 'etag-1' },
      { partNumber: 2, etag: 'etag-2' },
    ];
    await mediaOf({ fetcher }).completeUpload({ sha256: SHA256, uploadId: UPLOAD_ID, parts });
    expect(sent[0]?.url).toBe(`${MEDIA_ADDRESS}/uploads/upload%201/complete`);
    expect(sent[0]?.init?.method).toBe('POST');
    expect(headersOf({ request: sent[0]! }).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(sent[0]?.init?.body))).toEqual({ parts });
  });

  it('scales the timeout of the completion with the size of its parts list', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response(null, { status: 200 }) });
    const parts = Array.from({ length: COMPLETION_PART_COUNT }, (_, index) => ({ partNumber: index + 1, etag: `etag-${index + 1}` }));
    await mediaOf({ fetcher }).completeUpload({ sha256: SHA256, uploadId: UPLOAD_ID, parts });
    const completionBytes = new TextEncoder().encode(JSON.stringify({ parts })).byteLength;
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(
      MEDIA_REQUEST_TIMEOUT_MILLISECONDS + Math.floor((completionBytes * MILLISECONDS_PER_SECOND) / MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND),
    );
  });

  it.each([HTTP_NOT_FOUND_STATUS_CODE, HTTP_UNPROCESSABLE_STATUS_CODE])(
    'reports the upload gone when a part is answered %i',
    async (status) => {
      const { fetcher } = recordingFetcher({ answer: () => new Response('gone', { status }) });
      await expect(
        mediaOf({ fetcher }).putPart({ sha256: SHA256, uploadId: UPLOAD_ID, partNumber: 1, bytes: new Uint8Array(1) }),
      ).rejects.toBeInstanceOf(MediaUploadGoneError);
    },
  );

  it.each([HTTP_NOT_FOUND_STATUS_CODE, HTTP_UNPROCESSABLE_STATUS_CODE])(
    'reports the upload gone when the completion is answered %i',
    async (status) => {
      const { fetcher } = recordingFetcher({ answer: () => new Response('gone', { status }) });
      await expect(mediaOf({ fetcher }).completeUpload({ sha256: SHA256, uploadId: UPLOAD_ID, parts: [] })).rejects.toBeInstanceOf(
        MediaUploadGoneError,
      );
    },
  );

  it('refuses an unauthorized part with the authentication error, not as a gone upload', async () => {
    const { fetcher } = recordingFetcher({ answer: () => new Response('no', { status: HTTP_UNAUTHORIZED_STATUS_CODE }) });
    await expect(
      mediaOf({ fetcher }).putPart({ sha256: SHA256, uploadId: UPLOAD_ID, partNumber: 1, bytes: new Uint8Array(1) }),
    ).rejects.toBeInstanceOf(AuthenticationExpiredError);
  });

  it('does not report a server failure on a part as a gone upload', async () => {
    const { fetcher } = recordingFetcher({ answer: () => new Response('boom', { status: HTTP_SERVER_ERROR_STATUS_CODE }) });
    await expect(
      mediaOf({ fetcher }).putPart({ sha256: SHA256, uploadId: UPLOAD_ID, partNumber: 1, bytes: new Uint8Array(1) }),
    ).rejects.toThrow('Server answered 500: boom');
  });
});

describe('mediaTransferOf openMedia', () => {
  it('gets the media with the session token and hands back the body stream', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response('media-body') });
    const body = await mediaOf({ fetcher }).openMedia({ sha256: SHA256, size: 10 });
    expect(sent[0]?.url).toBe(MEDIA_ADDRESS);
    expect(headersOf({ request: sent[0]! }).get('authorization')).toBe(BEARER_AUTHORIZATION);
    expect(await new Response(body).text()).toBe('media-body');
  });

  it('scales the timeout with the size of the media it fetches', async () => {
    const { fetcher, sent } = recordingFetcher({ answer: () => new Response('media-body') });
    await mediaOf({ fetcher }).openMedia({ sha256: SHA256, size: ONE_MEGABYTE_BYTES });
    expect(sent[0]?.init?.timeoutMilliseconds).toBe(MEDIA_REQUEST_TIMEOUT_MILLISECONDS + ONE_MEGABYTE_TRANSFER_MILLISECONDS);
  });

  it('refuses a missing media with the server answer', async () => {
    const { fetcher } = recordingFetcher({ answer: () => new Response('missing', { status: HTTP_NOT_FOUND_STATUS_CODE }) });
    await expect(mediaOf({ fetcher }).openMedia({ sha256: SHA256, size: 1 })).rejects.toThrow('Server answered 404: missing');
  });
});
