import { z } from 'zod';
import { DEFAULT_LOCALE, VERIFIER_CHARACTER_LIMIT } from '@akasha/core';
import processorsData from '../processors.json';
import type { ExternalProcessorDisclosure } from './types/external-processors.types';

export enum ExternalProcessor {
  Verifier = 'verifier',
  AiBinding = 'ai-binding',
  MediaContainer = 'media-container',
  EdgeExtractor = 'edge-extractor',
}

const VERIFIER_CHARACTER_LIMIT_PLACEHOLDER = '{verifierCharacterLimit}';

const disclosureSchema = z.strictObject({
  name: z.string().min(1),
  where: z.string().min(1),
  hosts: z.array(z.string().min(1)),
  bindings: z.array(z.string().min(1)),
  adapterFiles: z.array(z.string().min(1)),
  receives: z.string().min(1),
  when: z.string().min(1),
});

const processorsSchema = z.strictObject({
  signInRedirectHosts: z.array(z.string().min(1)),
  processors: z.strictObject({
    [ExternalProcessor.Verifier]: disclosureSchema.extend({ url: z.url() }),
    [ExternalProcessor.AiBinding]: disclosureSchema,
    [ExternalProcessor.EdgeExtractor]: disclosureSchema,
    [ExternalProcessor.MediaContainer]: disclosureSchema,
  }),
});

const registry = processorsSchema.parse(processorsData);

const verifierRegistration = registry.processors[ExternalProcessor.Verifier];

export const VERIFIER_URL: string = verifierRegistration.url;

export const EXTERNAL_PROCESSOR_DISCLOSURES: Record<ExternalProcessor, ExternalProcessorDisclosure> = {
  ...registry.processors,
  [ExternalProcessor.Verifier]: {
    ...verifierRegistration,
    receives: verifierRegistration.receives.replace(
      VERIFIER_CHARACTER_LIMIT_PLACEHOLDER,
      VERIFIER_CHARACTER_LIMIT.toLocaleString(DEFAULT_LOCALE),
    ),
  },
};

export const REGISTERED_PROCESSOR_HOSTS: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ hosts }) => hosts);

export const REGISTERED_ADAPTER_FILES: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ adapterFiles }) => adapterFiles);

export const REGISTERED_PROCESSOR_BINDINGS: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).flatMap(({ bindings }) => bindings);

export const REGISTERED_PROCESSOR_NAMES: string[] = Object.values(EXTERNAL_PROCESSOR_DISCLOSURES).map(({ name }) => name);

export const SIGN_IN_REDIRECT_HOSTS: string[] = registry.signInRedirectHosts;
