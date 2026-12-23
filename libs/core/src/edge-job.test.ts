import { describe, expect, it } from 'vitest';
import { EdgeJobEvent, EdgeJobState, nextEdgeJobStateOf } from './edge-job';

describe('the edge job state machine', () => {
  it('claims a pending job and finishes a running one', () => {
    expect(nextEdgeJobStateOf({ state: EdgeJobState.Pending, event: EdgeJobEvent.Claim })).toBe(EdgeJobState.Running);
    expect(nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.Succeed })).toBe(EdgeJobState.Done);
  });

  it('fails a running job whose attempts are used up', () => {
    expect(nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.Exhaust })).toBe(EdgeJobState.Failed);
  });

  it('returns a running job to pending at the daily cap, without failing it', () => {
    expect(nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.CapReached })).toBe(EdgeJobState.Pending);
  });

  it('defers a running job back to pending after a transient failure, keeping its attempts', () => {
    expect(nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.Defer })).toBe(EdgeJobState.Pending);
  });

  it('reclaims a stale running job to pending', () => {
    expect(nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.Stale })).toBe(EdgeJobState.Pending);
  });

  it('keeps done terminal, so a finished key is never claimed again', () => {
    expect(() => nextEdgeJobStateOf({ state: EdgeJobState.Done, event: EdgeJobEvent.Claim })).toThrow('invalid edge job transition');
  });

  it('refuses a finish on a job that is not running', () => {
    expect(() => nextEdgeJobStateOf({ state: EdgeJobState.Pending, event: EdgeJobEvent.Succeed })).toThrow('invalid edge job transition');
  });

  it('marks a running job judged-skipped and requeues it only from that state', () => {
    expect(nextEdgeJobStateOf({ state: EdgeJobState.Running, event: EdgeJobEvent.Skip })).toBe(EdgeJobState.JudgedSkipped);
    expect(nextEdgeJobStateOf({ state: EdgeJobState.JudgedSkipped, event: EdgeJobEvent.Requeue })).toBe(EdgeJobState.Pending);
    expect(() => nextEdgeJobStateOf({ state: EdgeJobState.Done, event: EdgeJobEvent.Requeue })).toThrow('invalid edge job transition');
  });
});
