import { systemClock } from '@akasha/clock-adapters';
import { nodeEnvironmentOf, nodePauseOf, nodeRepeatOf } from '../src/adapters/node-adapters';
import { ScenarioGroup, ToolState } from '../src/scenario-groups';
import type { CheckResult } from '../src/types/scenario-groups.types';
import { requiredVariable, scenariosOf } from './scenario-checks';
import { ffmpegFixtureEncoderOf } from '../src/adapters/ffmpeg-fixture-encoder-adapter';
import { nodeProcessSpawnerOf } from '../src/adapters/process-spawner-adapter';
import type { ScenarioContext } from '../src/types/scenario-checks.types';

const environment = nodeEnvironmentOf();
const toolState =
  requiredVariable({ environment, name: 'AKASHA_MATRIX_TOOLS' }) === ToolState.Present ? ToolState.Present : ToolState.Absent;
const baseContext: Omit<ScenarioContext, 'scenarioName'> = {
  clock: systemClock,
  environment,
  repeat: nodeRepeatOf(),
  pause: nodePauseOf(),
  serverUrl: requiredVariable({ environment, name: 'AKASHA_MATRIX_SERVER' }),
  toolState,
  fixtureEncoder: ffmpegFixtureEncoderOf(),
  processSpawner: nodeProcessSpawnerOf(),
};

async function main(): Promise<void> {
  const [group] = process.argv.slice(2);
  const selected = scenariosOf({ group: group as ScenarioGroup });
  for (const scenario of selected) {
    const result = await scenario
      .run({ ...baseContext, scenarioName: scenario.name })
      .catch((error: unknown): Omit<CheckResult, 'name'> => ({
        pass: false,
        detail: `scenario threw: ${error instanceof Error ? error.message : String(error)}`,
      }));
    process.stdout.write(`${JSON.stringify({ name: scenario.name, ...result })}\n`);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
