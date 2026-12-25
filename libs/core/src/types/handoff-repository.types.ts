import type { Domain, Sensitivity } from '../contract';

export type HandoffRecord = {
  id: number;
  title: string;
  goal: string;
  currentState: string;
  decisions: string;
  nextSteps: string;
  openQuestions: string;
  sourceIds: string;
  model: string;
  targetHint: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  injectionSuspected: number;
  createdAt: string;
  boxSlug: string;
};

export type HandoffListRecord = HandoffRecord & { pickupCount: number };

export type HandoffPickupRecord = { model: string; pickedUpAt: string };

export type NewHandoff = {
  title: string;
  goal: string;
  currentState: string;
  decisions: string;
  nextSteps: string;
  openQuestions: string;
  sourceIds: string;
  model: string;
  targetHint: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  injectionSuspected: number;
  createdAt: string;
};
