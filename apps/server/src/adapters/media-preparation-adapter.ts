import {
  MEDIA_PREPARATION_INPUT_PATH,
  MEDIA_PREPARATION_RENDITIONS_PATH,
  MEDIA_PREPARATION_ROOT_PATH,
  MEDIA_PREPARATION_START_PATH,
  MEDIA_PREPARATION_STATUS_PATH,
  MEDIA_PREPARATION_TILES_PATH,
  MEDIA_PREPARATION_UNAVAILABLE_REASON,
} from '../constants';
import { z } from 'zod';
import { ContentType, HttpHeader, HttpMethod, HttpStatus, PreparationInstanceStatus } from '../enums';
import {
  TransientPreparationError,
  type MediaPreparationPort,
  type PreparationInstance,
  type PreparationRequester,
  type PreparationStatus,
  type PreparedRenditionInfo,
  type PreparationInstanceNameOf,
} from '../media-preparation-port';
import { preparationRequesterOf } from './object-stubs-adapter';

const SERVER_ERROR_FLOOR = 500;

const RENDITION_SCHEMA = z.object({ name: z.string(), mime: z.string(), size: z.number().int().nonnegative() });

const PAGE_BATCH_SCHEMA = z.object({ nextPage: z.number().int().nullable(), pageTotal: z.number().int() });

const PREPARATION_STATUS_SCHEMA = z.object({
  status: z.enum(PreparationInstanceStatus),
  reason: z.string().nullable(),
  note: z.string().nullable(),
  pageBatch: PAGE_BATCH_SCHEMA.nullable(),
  renditions: z.array(RENDITION_SCHEMA),
});

const TILES_SCHEMA = z.object({ renditions: z.array(RENDITION_SCHEMA) });

const UPLOAD_SCHEMA = z.object({ receivedBytes: z.number().int().nonnegative() });

const REFUSAL_SCHEMA = z.object({ reason: z.string() });

type PreparationNamespace = NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;

const MALFORMED_MESSAGE = 'Media preparation container answered a malformed body';

async function parsedOf<Schema extends z.ZodType>({ response, schema }: { response: Response; schema: Schema }): Promise<z.infer<Schema>> {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new TransientPreparationError(MALFORMED_MESSAGE);
  return parsed.data;
}

function failureOf({ response }: { response: Response }): Error {
  const message = `Media preparation container answered ${response.status}`;
  if (response.status >= SERVER_ERROR_FLOOR) return new TransientPreparationError(message);
  return new Error(message);
}

export const MEDIA_PREPARATION_CONTAINER_ORIGIN = 'http://container';

async function refusedOperation(): Promise<never> {
  throw new Error(MEDIA_PREPARATION_UNAVAILABLE_REASON);
}

export function unavailablePreparationOf(): MediaPreparationPort {
  return {
    isAvailable: false,
    upload: refusedOperation,
    start: refusedOperation,
    status: refusedOperation,
    tile: refusedOperation,
    download: refusedOperation,
    cleanup: refusedOperation,
  };
}

export function mediaPreparationPortOf({
  namespace,
  instanceNameOf,
}: {
  namespace: PreparationNamespace | undefined;
  instanceNameOf: PreparationInstanceNameOf;
}): MediaPreparationPort {
  if (namespace === undefined) return unavailablePreparationOf();
  return containerPreparationPort({ requester: preparationRequesterOf({ namespace, instanceNameOf }) });
}

export function containerPreparationPort({ requester }: { requester: PreparationRequester }): MediaPreparationPort {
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
    return requester
      .send({ instance, url: `${MEDIA_PREPARATION_CONTAINER_ORIGIN}${path}`, method, body, headers })
      .catch((error: unknown) => {
        throw new TransientPreparationError(error instanceof Error ? error.message : String(error));
      });
  }

  return {
    isAvailable: true,
    async upload({ instance, offset, mime, bytes }) {
      const query = new URLSearchParams({ offset: String(offset), mime });
      const response = await send({ instance, path: `${MEDIA_PREPARATION_INPUT_PATH}?${query}`, method: HttpMethod.Put, body: bytes });
      if (response.status !== HttpStatus.Ok && response.status !== HttpStatus.Conflict) throw failureOf({ response });
      return parsedOf({ response, schema: UPLOAD_SCHEMA });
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
      return parsedOf({ response, schema: PREPARATION_STATUS_SCHEMA });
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
        const { reason } = await parsedOf({ response, schema: REFUSAL_SCHEMA });
        throw new Error(reason);
      }
      if (!response.ok) throw failureOf({ response });
      const { renditions } = await parsedOf({ response, schema: TILES_SCHEMA });
      return renditions;
    },
    async download({ instance, name, size }) {
      const response = await send({
        instance,
        path: `${MEDIA_PREPARATION_RENDITIONS_PATH}${encodeURIComponent(name)}`,
        method: HttpMethod.Get,
      });
      if (!response.ok) throw failureOf({ response });
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== size) throw new TransientPreparationError(MALFORMED_MESSAGE);
      return bytes;
    },
    async cleanup({ instance }) {
      const response = await send({ instance, path: MEDIA_PREPARATION_ROOT_PATH, method: HttpMethod.Delete });
      if (!response.ok) throw failureOf({ response });
    },
  };
}
