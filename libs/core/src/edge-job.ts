export enum EdgeJobState {
  Pending = 'Pending',
  Running = 'Running',
  Done = 'Done',
  JudgedSkipped = 'JudgedSkipped',
  Failed = 'Failed',
}

export enum EdgeJobEvent {
  Claim = 'Claim',
  Succeed = 'Succeed',
  Exhaust = 'Exhaust',
  CapReached = 'CapReached',
  Stale = 'Stale',
  Defer = 'Defer',
  Skip = 'Skip',
  Requeue = 'Requeue',
}

const EDGE_JOB_TRANSITIONS: Record<EdgeJobState, Partial<Record<EdgeJobEvent, EdgeJobState>>> = {
  [EdgeJobState.Pending]: { [EdgeJobEvent.Claim]: EdgeJobState.Running },
  [EdgeJobState.Running]: {
    [EdgeJobEvent.Succeed]: EdgeJobState.Done,
    [EdgeJobEvent.Skip]: EdgeJobState.JudgedSkipped,
    [EdgeJobEvent.Exhaust]: EdgeJobState.Failed,
    [EdgeJobEvent.CapReached]: EdgeJobState.Pending,
    [EdgeJobEvent.Defer]: EdgeJobState.Pending,
    [EdgeJobEvent.Stale]: EdgeJobState.Pending,
  },
  [EdgeJobState.Done]: {},
  [EdgeJobState.JudgedSkipped]: { [EdgeJobEvent.Requeue]: EdgeJobState.Pending },
  [EdgeJobState.Failed]: {},
};

export function nextEdgeJobStateOf({ state, event }: { state: EdgeJobState; event: EdgeJobEvent }): EdgeJobState {
  const next = EDGE_JOB_TRANSITIONS[state][event];
  if (next === undefined) throw new Error(`invalid edge job transition: ${state} on ${event}`);
  return next;
}

export enum EdgeRerunScope {
  OlderPrompt = 'older-prompt',
  Failed = 'failed',
  UngroundedClient = 'ungrounded-client',
}
