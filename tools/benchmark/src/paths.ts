import { fileURLToPath } from 'node:url';

export const FIXTURES_PATH = fileURLToPath(new URL('../fixtures', import.meta.url));
export const RESULTS_PATH = fileURLToPath(new URL('../results', import.meta.url));
export const ENV_PATH = fileURLToPath(new URL('../../../.env', import.meta.url));
export const GOLD_PATH = `${FIXTURES_PATH}/gold.json`;
export const QUESTIONS_PATH = `${FIXTURES_PATH}/questions.json`;
export const RULES_REFERENCE_PATH = `${RESULTS_PATH}/rules.json`;
export const HAIKU_REFERENCE_PATH = `${RESULTS_PATH}/haiku-batch.json`;
export const OPENROUTER_SPEND_PATH = `${RESULTS_PATH}/spend-openrouter.json`;
export const OPENROUTER_BENCHMARK_PATH = `${RESULTS_PATH}/benchmark-openrouter.json`;
export const TYPESAFE_SPEND_PATH = `${RESULTS_PATH}/spend-typesafe.json`;
export const JEV_BENCHMARK_PATH = `${RESULTS_PATH}/benchmark-jev.json`;
