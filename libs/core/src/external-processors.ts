import { TYPESAFE_SYSTEM_ONE_URL, VERIFIER_CHARACTER_LIMIT } from './constants';

export enum ExternalProcessor {
  TypeSafe = 'TypeSafe',
  CloudflareWorkersAi = 'Cloudflare Workers AI',
  CloudflareContainers = 'Cloudflare Containers',
  ClaudeSignInRedirect = 'Claude (sign-in redirect)',
}

export type ExternalProcessorDisclosure = { where: string; hosts: string[]; adapterFiles: string[]; receives: string; when: string };

export const EXTERNAL_PROCESSOR_DISCLOSURES: Record<ExternalProcessor, ExternalProcessorDisclosure> = {
  [ExternalProcessor.TypeSafe]: {
    where: new URL(TYPESAFE_SYSTEM_ONE_URL).host,
    hosts: [new URL(TYPESAFE_SYSTEM_ONE_URL).host],
    adapterFiles: ['libs/jev-client/src/jev-client.ts'],
    receives: `the first ${VERIFIER_CHARACTER_LIMIT.toLocaleString('en-US')} characters of each text the Jev verifier checks, with its questions on domain, sensitivity and injection`,
    when: 'only when `TYPESAFE_API_KEY` is set: on `remember`, on imported items that set `verify`, on `verify_sources`, and on the text extracted from media when verification was asked for that source',
  },
  [ExternalProcessor.CloudflareWorkersAi]: {
    where: 'your Cloudflare account, through its AI binding',
    hosts: [],
    adapterFiles: [],
    receives: 'document, image and audio bytes to read, and the text of every source chunk and every search query to embed',
    when: 'when a document, image or audio file is read, when a source chunk is embedded, and on every search',
  },
  [ExternalProcessor.CloudflareContainers]: {
    where: 'your Cloudflare account, through the media container binding',
    hosts: ['container'],
    adapterFiles: ['apps/server/src/media-preparation-adapter.ts', 'apps/server/src/media-preparation-container.ts'],
    receives: 'the original bytes of video, long audio, scanned PDFs, HEIC, TIFF and oversized images to prepare as renditions',
    when: 'only for media that needs preparation',
  },
  [ExternalProcessor.ClaudeSignInRedirect]: {
    where: 'the browser, redirected to the Claude apps (claude.ai and claude.com)',
    hosts: ['claude.ai', 'claude.com'],
    adapterFiles: [],
    receives: 'the sign-in code of an MCP connection, in the browser redirect',
    when: 'when a Claude app connects to akasha over MCP',
  },
};

export const REGISTERED_PROCESSOR_HOSTS: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ hosts }) => hosts);

export const REGISTERED_ADAPTER_FILES: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ adapterFiles }) => adapterFiles);
