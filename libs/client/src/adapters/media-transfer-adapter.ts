import { type BrainSession, type Fetcher, type MediaTransferPolicy, type MediaTransferPort } from '@akasha/core';
import { z } from 'zod';
import { BEARER_SCHEME, JSON_CONTENT_TYPE, MEDIA_REQUEST_TIMEOUT_MILLISECONDS, MEDIA_ROUTE_SEGMENT, UPLOADS_SEGMENT } from '../constants';
import { assertAnswered } from './answer-status';
import { jsonOf, timedInit } from './provider-fetch';

const partSchema = z.object({ partNumber: z.number().int(), etag: z.string() });
const createdUploadSchema = z.object({ uploadId: z.string() });

function mediaAddressOf({ session, sha256 }: { session: BrainSession; sha256: string }): string {
  return `${session.serverUrl.replace(/\/$/, '')}/${MEDIA_ROUTE_SEGMENT}/${sha256}`;
}

function uploadAddressOf({ session, sha256, uploadId }: { session: BrainSession; sha256: string; uploadId: string }): string {
  return `${mediaAddressOf({ session, sha256 })}/${UPLOADS_SEGMENT}/${encodeURIComponent(uploadId)}`;
}

function authorizationOf({ session }: { session: BrainSession }): Record<string, string> {
  return { authorization: `${BEARER_SCHEME} ${session.token}` };
}

async function answeredOrRefused({ response, policy }: { response: Response; policy: MediaTransferPolicy }): Promise<void> {
  const refusal = policy.refusalOf({ status: response.status });
  if (refusal !== null) throw refusal;
  await assertAnswered({ response });
}

export function mediaTransferOf({
  session,
  fetcher,
  transferPolicy,
}: {
  session: BrainSession;
  fetcher: Fetcher;
  transferPolicy: MediaTransferPolicy;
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
          timeoutMilliseconds: transferPolicy.timeoutMillisecondsOf({ bytes: bytes.length }),
        }),
      );
      await assertAnswered({ response });
    },
    startUpload: async ({ sha256, mime }) => {
      const response = await fetcher(
        `${mediaAddressOf({ session, sha256 })}/${UPLOADS_SEGMENT}`,
        timedInit({
          init: { method: 'POST', headers: { ...authorizationOf({ session }), 'content-type': mime } },
          timeoutMilliseconds: MEDIA_REQUEST_TIMEOUT_MILLISECONDS,
        }),
      );
      await assertAnswered({ response });
      return createdUploadSchema.parse(await jsonOf({ response })).uploadId;
    },
    putPart: async ({ sha256, uploadId, partNumber, bytes }) => {
      const response = await fetcher(
        `${uploadAddressOf({ session, sha256, uploadId })}/${partNumber}`,
        timedInit({
          init: { method: 'PUT', headers: { ...authorizationOf({ session }), 'content-length': String(bytes.length) }, body: bytes },
          timeoutMilliseconds: transferPolicy.timeoutMillisecondsOf({ bytes: bytes.length }),
        }),
      );
      await answeredOrRefused({ response, policy: transferPolicy });
      return partSchema.parse(await jsonOf({ response }));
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
          timeoutMilliseconds: transferPolicy.timeoutMillisecondsOf({ bytes: new TextEncoder().encode(completion).byteLength }),
        }),
      );
      await answeredOrRefused({ response, policy: transferPolicy });
    },
    openMedia: async ({ sha256, size }) => {
      const response = await fetcher(
        mediaAddressOf({ session, sha256 }),
        timedInit({
          init: { headers: authorizationOf({ session }) },
          timeoutMilliseconds: transferPolicy.timeoutMillisecondsOf({ bytes: size }),
        }),
      );
      await assertAnswered({ response });
      return response.body;
    },
  };
}
