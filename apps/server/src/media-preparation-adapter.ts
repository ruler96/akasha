import {
  MEDIA_PREPARATION_CONTAINER_ORIGIN,
  MEDIA_PREPARATION_INPUT_PATH,
  MEDIA_PREPARATION_RENDITIONS_PATH,
  MEDIA_PREPARATION_ROOT_PATH,
  MEDIA_PREPARATION_START_PATH,
  MEDIA_PREPARATION_STATUS_PATH,
  MEDIA_PREPARATION_TILES_PATH,
} from './constants';
import { ContentType, HttpHeader, HttpMethod, HttpStatus } from './enums';
import {
  TransientPreparationError,
  type MediaPreparationPort,
  type PreparationInstance,
  type PreparationStatus,
  type PreparedRenditionInfo,
} from './media-preparation-port';

const SERVER_ERROR_FLOOR = 500;

function failureOf({ response }: { response: Response }): Error {
  const message = `Media preparation container answered ${response.status}`;
  if (response.status >= SERVER_ERROR_FLOOR) return new TransientPreparationError(message);
  return new Error(message);
}

export function containerPreparationPort({
  stubOf,
}: {
  stubOf: ({ instance }: { instance: PreparationInstance }) => DurableObjectStub;
}): MediaPreparationPort {
  async function send({
    instance,
    path,
    method,
    body,
    headers,
  }: {
    instance: PreparationInstance;
    path: string;
    method: HttpMethod;
    body?: BodyInit;
    headers?: HeadersInit;
  }): Promise<Response> {
    const stub = stubOf({ instance });
    return stub.fetch(`${MEDIA_PREPARATION_CONTAINER_ORIGIN}${path}`, { method, body, headers }).catch((error: unknown) => {
      throw new TransientPreparationError(error instanceof Error ? error.message : String(error));
    });
  }

  return {
    async upload({ instance, offset, mime, bytes }) {
      const query = new URLSearchParams({ offset: String(offset), mime });
      const response = await send({ instance, path: `${MEDIA_PREPARATION_INPUT_PATH}?${query}`, method: HttpMethod.Put, body: bytes });
      if (response.status !== HttpStatus.Ok && response.status !== HttpStatus.Conflict) throw failureOf({ response });
      return (await response.json()) as { receivedBytes: number };
    },
    async start({ instance, mime, size, extractText, fromPage }) {
      const response = await send({
        instance,
        path: MEDIA_PREPARATION_START_PATH,
        method: HttpMethod.Post,
        body: JSON.stringify({ mime, size, extractText, fromPage }),
        headers: { [HttpHeader.ContentType]: ContentType.Json },
      });
      if (response.ok || response.status === HttpStatus.Conflict) return;
      throw failureOf({ response });
    },
    async status({ instance }) {
      const response = await send({ instance, path: MEDIA_PREPARATION_STATUS_PATH, method: HttpMethod.Get });
      if (response.status === HttpStatus.NotFound) return null;
      if (!response.ok) throw failureOf({ response });
      return (await response.json()) as PreparationStatus;
    },
    async tile({ instance, mime, size, bandCount }) {
      const response = await send({
        instance,
        path: MEDIA_PREPARATION_TILES_PATH,
        method: HttpMethod.Post,
        body: JSON.stringify({ mime, size, bandCount }),
        headers: { [HttpHeader.ContentType]: ContentType.Json },
      });
      if (response.status === HttpStatus.UnprocessableEntity) {
        const { reason } = (await response.json()) as { reason: string };
        throw new Error(reason);
      }
      if (!response.ok) throw failureOf({ response });
      const { renditions } = (await response.json()) as { renditions: PreparedRenditionInfo[] };
      return renditions;
    },
    async download({ instance, name }) {
      const response = await send({
        instance,
        path: `${MEDIA_PREPARATION_RENDITIONS_PATH}${encodeURIComponent(name)}`,
        method: HttpMethod.Get,
      });
      if (!response.ok) throw failureOf({ response });
      return response.arrayBuffer();
    },
    async cleanup({ instance }) {
      const response = await send({ instance, path: MEDIA_PREPARATION_ROOT_PATH, method: HttpMethod.Delete });
      if (!response.ok) throw failureOf({ response });
    },
  };
}
