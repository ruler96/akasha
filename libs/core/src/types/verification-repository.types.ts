import type { Domain, Sensitivity } from '../contract';

export type UnverifiedSource = {
  sourceId: string;
  text: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  divergences: string;
  injectionSuspected: number;
};

export type RecentVerification = { happenedAt: string };
