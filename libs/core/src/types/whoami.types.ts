import type { UserLocale } from './locale.types';

export type Whoami = {
  server: { name: string; version: string };
  role: string;
  scope: string;
  boxes: { slug: string }[];
  pendingEnrichment: number;
  userLocale: UserLocale;
};
