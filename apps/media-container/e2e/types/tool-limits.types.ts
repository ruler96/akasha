import { ProbeScenario } from '../tool-limits-constants';

export type Stopped = { kind: string; elapsedMilliseconds: number };

export type ProbeResults = Record<ProbeScenario, Stopped | string | string[]>;
