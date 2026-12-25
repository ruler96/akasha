import { fileURLToPath } from 'node:url';
import {
  MODEL_BENCHMARK_FILE_NAME,
  MODEL_SPEND_FILE_NAME,
  VERIFIER_BENCHMARK_FILE_NAME,
  VERIFIER_SPEND_FILE_NAME,
} from './adapters/constants';

export const FIXTURES_PATH = fileURLToPath(new URL('../fixtures', import.meta.url));
const RESULTS_PATH = fileURLToPath(new URL('../results', import.meta.url));
export const ENV_PATH = fileURLToPath(new URL('../../../.env', import.meta.url));
export const GOLD_PATH = `${FIXTURES_PATH}/gold.json`;
export const QUESTIONS_PATH = `${FIXTURES_PATH}/questions.json`;
export const RULES_REFERENCE_PATH = `${RESULTS_PATH}/rules.json`;
export const HAIKU_REFERENCE_PATH = `${RESULTS_PATH}/haiku-batch.json`;
export const MODEL_SPEND_PATH = `${RESULTS_PATH}/${MODEL_SPEND_FILE_NAME}`;
export const MODEL_BENCHMARK_PATH = `${RESULTS_PATH}/${MODEL_BENCHMARK_FILE_NAME}`;
export const VERIFIER_SPEND_PATH = `${RESULTS_PATH}/${VERIFIER_SPEND_FILE_NAME}`;
export const VERIFIER_BENCHMARK_PATH = `${RESULTS_PATH}/${VERIFIER_BENCHMARK_FILE_NAME}`;
export const CHUNK_KIND_CORPUS_PATH = `${FIXTURES_PATH}/chunk-kinds/corpus.json`;
export const CHUNK_KIND_ANSWER_KEY_PATH = `${FIXTURES_PATH}/chunk-kinds/answer-key.json`;
export const CHUNK_KIND_PREDICTIONS_PATH = `${RESULTS_PATH}/chunk-kind-predictions.json`;
export const CHUNK_KIND_EXTRACTOR_PREDICTIONS_PATH = `${RESULTS_PATH}/chunk-kind-extractor-predictions.json`;
