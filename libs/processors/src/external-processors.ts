import { VERIFIER_CHARACTER_LIMIT } from '@akasha/core';
export enum ExternalProcessor {
  TypeSafe = 'TypeSafe',
  CloudflareWorkersAi = 'Cloudflare Workers AI',
  CloudflareContainers = 'Cloudflare Containers',
  OpenRouter = 'OpenRouter',
}

export type ExternalProcessorDisclosure = {
  where: string;
  hosts: string[];
  bindings: string[];
  adapterFiles: string[];
  receives: string;
  when: string;
};

const TYPESAFE_DISCLOSURE: ExternalProcessorDisclosure & { url: string } = {
  url: 'https://api.typesafe.ai/v1/systemone',
  where: 'api.typesafe.ai',
  hosts: ['api.typesafe.ai'],
  bindings: [],
  adapterFiles: [
    'libs/jev-client/src/adapters/jev-client.ts',
    'libs/jev-client/src/adapters/typesafe-verifier-adapter.ts',
    'apps/server/src/adapters/source-verifier-adapter.ts',
  ],
  receives: `the first ${VERIFIER_CHARACTER_LIMIT.toLocaleString('en-US')} characters of each text the Jev verifier checks, with its questions on domain, sensitivity and injection`,
  when: 'only when `TYPESAFE_API_KEY` is set: on `remember`, on imported items that set `verify`, on `verify_sources`, and on the text extracted from media when verification was asked for that source',
};

export const VERIFIER_SYSTEM_ONE_URL = TYPESAFE_DISCLOSURE.url;

export const EXTERNAL_PROCESSOR_DISCLOSURES: Record<ExternalProcessor, ExternalProcessorDisclosure> = {
  [ExternalProcessor.TypeSafe]: TYPESAFE_DISCLOSURE,
  [ExternalProcessor.CloudflareWorkersAi]: {
    where: 'your Cloudflare account, through its AI binding',
    hosts: [],
    bindings: [],
    adapterFiles: [],
    receives: 'document, image and audio bytes to read, and the text of every source chunk and every search query to embed',
    when: 'when a document, image or audio file is read, when a source chunk is embedded, and on every search',
  },
  [ExternalProcessor.OpenRouter]: {
    where: 'openrouter.ai',
    hosts: ['openrouter.ai'],
    bindings: [],
    adapterFiles: ['libs/edge-extractor-openrouter/src/adapters/openrouter-edge-extractor-adapter.ts'],
    receives:
      'the text of each eligible source, with CPF, CNPJ, phone numbers and long digit runs replaced, one window of it per call, with the edge extraction prompt',
    when: 'only when `OPENROUTER_API_KEY` is set: on eligible sources of boxes that are neither intimate nor secret, after they are imported or remembered',
  },
  [ExternalProcessor.CloudflareContainers]: {
    where: 'your Cloudflare account, through the media container binding',
    hosts: [],
    bindings: ['container'],
    adapterFiles: [
      'apps/server/src/adapters/media-preparation-adapter.ts',
      'apps/server/src/adapters/durable-media-preparation-container.ts',
    ],
    receives: 'the original bytes of video, long audio, scanned PDFs, HEIC, TIFF and oversized images to prepare as renditions',
    when: 'only for media that needs preparation',
  },
};

export const REGISTERED_PROCESSOR_HOSTS: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ hosts }) => hosts);

export const REGISTERED_ADAPTER_FILES: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ adapterFiles }) => adapterFiles);

export const REGISTERED_PROCESSOR_BINDINGS: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ bindings }) => bindings);

export const SIGN_IN_REDIRECT_HOSTS: string[] = ['claude.ai', 'claude.com'];
