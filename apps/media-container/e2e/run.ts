import { runMeasurements } from './run-measurements';

runMeasurements().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
