import type { OwnerLanguagePort } from '@akasha/core';
import { ownerLanguageOf } from '@akasha/core';
import { OWNER_LOCALE_KEY, OWNER_LOCALE_UNKNOWN_MESSAGE } from '../constants';

export function storedOwnerLanguageOf({ storage }: { storage: DurableObjectStorage }): OwnerLanguagePort {
  return {
    current: async () => {
      const locale = await storage.get<string>(OWNER_LOCALE_KEY);
      if (locale === undefined) throw new Error(OWNER_LOCALE_UNKNOWN_MESSAGE);
      return ownerLanguageOf({ locale });
    },
  };
}
