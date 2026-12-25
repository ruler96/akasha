import type { z } from 'zod';
import type { statusSchema } from '../whoami-command';
import type { UserLocale } from '@akasha/core';

export type Whoami = Omit<z.infer<typeof statusSchema>, 'userLocale'> & { userLocale: UserLocale };

export type WhoamiArguments = { isVerbose: boolean };
