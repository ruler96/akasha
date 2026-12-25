export type HandoffView = {
  id: number;
  title: string;
  goal: string;
  currentState: string;
  decisions: string[];
  nextSteps: string[];
  openQuestions: string[];
  model: string;
  targetHint: string | null;
  boxSlug: string;
  sensitivity: string;
  injectionSuspected: boolean;
  createdAt: string;
};

export type HandoffSummaryView = {
  id: number;
  title: string;
  boxSlug: string;
  model: string;
  targetHint: string | null;
  sensitivity: string;
  injectionSuspected: boolean;
  createdAt: string;
  pickupCount: number;
};

export type HandoffBriefItem = { title: string; model: string; createdAt: string };
