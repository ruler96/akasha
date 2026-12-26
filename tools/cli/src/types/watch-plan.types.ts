import type { MediaType } from '@akasha/core';

export type WatchPlanLine = {
  externalReference: string;
  box: string;
  title: string;
  text: string;
  originalDate: string;
  sourceType: MediaType;
  model: string;
  mediaPaths: { path: string; mime: string }[];
};
