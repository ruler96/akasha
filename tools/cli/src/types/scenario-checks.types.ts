import type { Clock, Environment, Pause, Repeat } from '@akasha/core';
import type { nodeProcessSpawnerOf } from '@akasha/process-adapters';
import type { ScenarioGroup, ToolState } from '../scenario-groups';
import type { CheckResult } from './scenario-groups.types';
import type { FixtureEncoder } from '../fixture-encoder-port';
import type { SpawnEnd } from './spawn-outcome.types';

export type Outcome = { status: number; end: SpawnEnd; stdout: string; stderr: string };

export type ScenarioContext = {
  clock: Clock;
  environment: Environment;
  repeat: Repeat;
  pause: Pause;
  serverUrl: string;
  toolState: ToolState;
  scenarioName: string;
  fixtureEncoder: FixtureEncoder;
  processSpawner: ReturnType<typeof nodeProcessSpawnerOf>;
};

export type Scenario = { name: string; group: ScenarioGroup; run: (context: ScenarioContext) => Promise<Omit<CheckResult, 'name'>> };
