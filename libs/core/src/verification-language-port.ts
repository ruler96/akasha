import type { OwnerLanguage } from './types/verification-language.types';

export type OwnerLanguagePort = { current: () => Promise<OwnerLanguage> };
