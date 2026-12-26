import {
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_UNPROCESSABLE_STATUS_CODE,
  MediaUploadGoneError,
  type BrainSession,
  type Fetcher,
  type MediaTransferPort,
  type TransferTimeoutPolicy,
} from '@akasha/core';
import { z } from 'zod';
import {
  BEARER_SCHEME,
  JSON_CONTENT_TYPE,
  MEDIA_REQUEST_TIMEOUT_MILLISECONDS,
  MEDIA_ROUTE_SEGMENT,
  MILLISECONDS_PER_SECOND,
  UPLOADS_SEGMENT,
} from '../constants';
import type { AnswerPolicy } from '../types/answer-policy.types';
import { timedInit } from './provider-fetch';

const partSchema = z.object({ partNumber: z.number().int(), etag: z.string() });
const createdUploadSchema = z.object({ uploadId: z.string() });
const UPLOAD_GONE_STATUSES: number[] = [HTTP_NOT_FOUND_STATUS_CODE, HTTP_UNPROCESSABLE_STATUS_CODE];

function mediaAddressOf({ session, sha256 }: { session: BrainSession; sha256: string }): string {
  return `${session.serverUrl.replace(/\/$/, '')}/${MEDIA_ROUTE_SEGMENT}/${sha256}`;
}

function uploadAddressOf({ session, sha256, uploadId }: { session: BrainSession; sha256: string; uploadId: string }): string {
  return `${mediaAddressOf({ session, sha256 })}/${UPLOADS_SEGMENT}/${encodeURIComponent(uploadId)}`;
}

function authorizationOf({ session }: { session: BrainSession }): Record<string, string> {
  return { authorization: `${BEARER_SCHEME} ${session.token}` };
}

function transferTimeoutOf({ bytes, policy }: { bytes: number; policy: TransferTimeoutPolicy }): number {
  return policy.baseMilliseconds + Math.floor((bytes * MILLISECONDS_PER_SECOND) / policy.floorBytesPerSecond);
}

async function answeredOrGone({ response, answerPolicy }: { response: Response; answerPolicy: AnswerPolicy }): Promise<void> {
  if (UPLOAD_GONE_STATUSES.includes(response.status)) throw new MediaUploadGoneError();
  await answerPolicy.assertAnswered({ response });
}

export function mediaTransferOf({
  session,
  fetcher,
  transferTimeout,
  answerPolicy,
}: {
  session: BrainSession;
  fetcher: Fetcher;
  transferTimeout: TransferTimeoutPolicy;
  answerPolicy: AnswerPolicy;
}): MediaTransferPort {
  return {
    putSingle: async ({ sha256, mime, bytes }) => {
      const response = await fetcher(
        mediaAddressOf({ session, sha256 }),
        timedInit({
          init: {
            method: 'PUT',
            headers: { ...authorizationOf({ session }), 'content-type': mime, 'content-length': String(bytes.length) },
            body: bytes,
          },
          timeoutMilliseconds: transferTimeoutOf({ bytes: bytes.length, policy: transferTimeout }),
        }),
      );
      await answerPolicy.assertAnswered({ response });
    },
    startUpload: async ({ sha256, mime }) => {
      const response = await fetcher(
        `${mediaAddressOf({ session, sha256 })}/${UPLOADS_SEGMENT}`,
        timedInit({
          init: { method: 'POST', headers: { ...authorizationOf({ session }), 'content-type': mime } },
          timeoutMilliseconds: MEDIA_REQUEST_TIMEOUT_MILLISECONDS,
        }),
      );
      await answerPolicy.assertAnswered({ response });
      return createdUploadSchema.parse(await answerPolicy.jsonOf({ response })).uploadId;
    },
    putPart: async ({ sha256, uploadId, partNumber, bytes }) => {
      const response = await fetcher(
        `${uploadAddressOf({ session, sha256, uploadId })}/${partNumber}`,
        timedInit({
          init: { method: 'PUT', headers: { ...authorizationOf({ session }), 'content-length': String(bytes.length) }, body: bytes },
          timeoutMilliseconds: transferTimeoutOf({ bytes: bytes.length, policy: transferTimeout }),
        }),
      );
      await answeredOrGone({ response, answerPolicy });
      return partSchema.parse(await answerPolicy.jsonOf({ response }));
    },
    completeUpload: async ({ sha256, uploadId, parts }) => {
      const completion = JSON.stringify({ parts });
      const response = await fetcher(
        `${uploadAddressOf({ session, sha256, uploadId })}/complete`,
        timedInit({
          init: {
            method: 'POST',
            headers: { ...authorizationOf({ session }), 'content-type': JSON_CONTENT_TYPE },
            body: completion,
          },
          timeoutMilliseconds: transferTimeoutOf({ bytes: new TextEncoder().encode(completion).byteLength, policy: transferTimeout }),
        }),
      );
      await answeredOrGone({ response, answerPolicy });
    },
    openMedia: async ({ sha256, size }) => {
      const response = await fetcher(
        mediaAddressOf({ session, sha256 }),
        timedInit({
          init: { headers: authorizationOf({ session }) },
          timeoutMilliseconds: transferTimeoutOf({ bytes: size, policy: transferTimeout }),
        }),
      );
      await answerPolicy.assertAnswered({ response });
      return response.body;
    },
  };
}
