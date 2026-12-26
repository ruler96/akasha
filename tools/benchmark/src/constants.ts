import { Domain } from '@akasha/core';

export enum BenchmarkStrategy {
  Rules = 'rules',
}

export enum BenchmarkModel {
  GptNano = 'gpt-nano',
  GptMini = 'gpt-mini',
  GptNanoCheaper = 'gpt-nano-cheaper',
  GptMiniCheaper = 'gpt-mini-cheaper',
  Haiku = 'haiku',
  GeminiFlashLite = 'gemini-flash-lite',
  GptLuna = 'gpt-luna',
  GptLunaPrevious = 'gpt-luna-previous',
  VerifierRouter = 'verifier-router',
  DeepseekFlash = 'deepseek-flash',
  QwenFlash = 'qwen-flash',
  QwenMoe = 'qwen-moe',
  GlmFlash = 'glm-flash',
  MinimaxFlash = 'minimax-flash',
  TencentFlash = 'tencent-flash',
  XiaomiFlash = 'xiaomi-flash',
}

export enum ModelOrigin {
  Western = 'western',
  Chinese = 'chinese',
  Reference = 'reference',
  Hybrid = 'hybrid',
}

export const ORIGIN_BY_MODEL: Record<BenchmarkModel, ModelOrigin> = {
  [BenchmarkModel.GptNano]: ModelOrigin.Western,
  [BenchmarkModel.GptMini]: ModelOrigin.Western,
  [BenchmarkModel.GptNanoCheaper]: ModelOrigin.Western,
  [BenchmarkModel.GptMiniCheaper]: ModelOrigin.Western,
  [BenchmarkModel.Haiku]: ModelOrigin.Western,
  [BenchmarkModel.GeminiFlashLite]: ModelOrigin.Western,
  [BenchmarkModel.GptLuna]: ModelOrigin.Western,
  [BenchmarkModel.GptLunaPrevious]: ModelOrigin.Western,
  [BenchmarkModel.VerifierRouter]: ModelOrigin.Western,
  [BenchmarkModel.DeepseekFlash]: ModelOrigin.Chinese,
  [BenchmarkModel.QwenFlash]: ModelOrigin.Chinese,
  [BenchmarkModel.QwenMoe]: ModelOrigin.Chinese,
  [BenchmarkModel.GlmFlash]: ModelOrigin.Chinese,
  [BenchmarkModel.MinimaxFlash]: ModelOrigin.Chinese,
  [BenchmarkModel.TencentFlash]: ModelOrigin.Chinese,
  [BenchmarkModel.XiaomiFlash]: ModelOrigin.Chinese,
};

export enum ReasoningEffort {
  Minimal = 'minimal',
}

export const MODEL_SPEND_CAP_USD = 2;
export const MODEL_SAFETY_MARGIN_USD = 0.1;
export const REASONING_PARAMETER = 'reasoning';
export const CLASSIFICATION_TEMPERATURE = 0;
export const VERIFIER_SPEND_CAP_USD = 0.05;
export const VERIFIER_SAFETY_MARGIN_USD = 0;

export const DEFAULT_BENCHMARK_RUNS = 1;
export const ESTIMATED_RUNS = 3;
export const ESTIMATED_SUMMARY_CHARACTERS = 100;
export const ESTIMATED_SUMMARY_FILLER = 'x';
export const BATCH_SIZE = 10;
export const ITEMS_PER_THOUSAND = 1_000;
export const MILLISECONDS_PER_SECOND = 1_000;
export const REPORT_DECIMALS = 3;
export const COST_DECIMALS = 4;
export const LATENCY_DECIMALS = 1;
export const JSON_INDENT = 2;
export const ARGUMENT_LIST_SEPARATOR = ',';
export const LINE_SEPARATOR = '\n';
export const ZERO_COST_USD = 0;
export const SUMMARY_MAXIMUM_WORDS = 15;

export const RULES_REFERENCE_NAME = 'rules (no LLM)';
export const HAIKU_REFERENCE_NAME = 'claude -p haiku batch';
export const VARIABLE_PRICE_TEXT = 'variable';
export const NO_MEASUREMENT_TEXT = '-';
export const VERIFIER_COMPARISON_MODELS = [
  BenchmarkModel.GlmFlash,
  BenchmarkModel.MinimaxFlash,
  BenchmarkModel.DeepseekFlash,
  BenchmarkModel.GptLuna,
  BenchmarkModel.Haiku,
];

export const ENV_KEY_VALUE_SEPARATOR = '=';
export const ENV_QUOTE_PATTERN = /^(['"])(.*)\1$/;
export const FILE_NOT_FOUND_CODE = 'ENOENT';

export const COMMITMENT_WORDS = [
  'pagar',
  'mandar',
  'levar',
  'confirmar',
  'agendar',
  'ligar',
  'entregar',
  'enviar',
  'separar',
  'revisar',
  'ajustar',
  'renovar',
  'trocar',
];
export const YEAR_PATTERN = /\b(\d{4})\b/g;
export const NUMERIC_DATE_PATTERN = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/g;
export const SPELLED_DATE_PATTERN =
  /\b(\d{1,2}|[a-z]+(?: e [a-z]+)?) de (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?: de (\d{4}))?\b/g;
export const SENTENCE_SEPARATOR_PATTERN = /[.!?\n]+/;
export const MAXIMUM_SUMMARY_CHARACTERS = 160;
export const TWO_DIGIT_LENGTH = 2;
export const DATE_PADDING_CHARACTER = '0';
export const ITEM_WITHOUT_CONTENT_MESSAGE = 'Item without text';

export const MONTH_NUMBER_BY_NAME: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

const UNIT_WORDS = ['um', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const TEEN_WORDS = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS_WORDS = ['vinte', 'trinta'];
const TENS_BASE_VALUE = 10;
const FIRST_DAY_VALUE = 1;
const FIRST_TENS_MULTIPLIER = 2;

export const DAY_NUMBER_BY_WORD: Record<string, number> = Object.fromEntries<number>([
  ['primeiro', FIRST_DAY_VALUE],
  ...UNIT_WORDS.map((word, index): [string, number] => [word, index + FIRST_DAY_VALUE]),
  ...TEEN_WORDS.map((word, index): [string, number] => [word, index + TENS_BASE_VALUE]),
  ...TENS_WORDS.flatMap((tens, tensIndex): [string, number][] => {
    const tensValue = (tensIndex + FIRST_TENS_MULTIPLIER) * TENS_BASE_VALUE;
    return [
      [tens, tensValue],
      ...UNIT_WORDS.map((unit, index): [string, number] => [`${tens} e ${unit}`, tensValue + index + FIRST_DAY_VALUE]),
    ];
  }),
]);

export const PERSONA_DOMAIN_KEYWORDS: Record<Domain, string[]> = {
  [Domain.Mind]: [],
  [Domain.Relationships]: ['ju', 'juliana', 'lara'],
  [Domain.Work]: ['mapa criativo', 'vento sul'],
  [Domain.Money]: [],
  [Domain.Health]: ['escitalopram'],
  [Domain.Legal]: [],
  [Domain.Ideas]: ['grafo', 'wikipedia'],
  [Domain.Home]: [],
};

export const MINIMUM_FACT_OVERLAP = 0.6;
export const F1_HARMONIC_FACTOR = 2;
export const STOP_WORDS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'por',
  'a',
  'o',
  'os',
  'as',
  'um',
  'uma',
  'e',
  'que',
  'para',
  'pra',
  'ser',
  'vai',
  'foi',
  'com',
  'ate',
  'desde',
  'ao',
  'aos',
  'se',
  'sem',
  'mais',
  'pelo',
  'pela',
]);
export const THOUSANDS_IN_TOKEN_PATTERN = /(\d)\.(?=\d{3})/g;
export const DECIMAL_COMMA_PATTERN = /(\d),(\d)/g;
export const NON_TOKEN_PATTERN = /[^a-z0-9.$]+/;
export const NUMERIC_TOKEN_PATTERN = /\d/;
export const EDGE_DOTS_PATTERN = /^\.+|\.+$/g;

export const LIST_START_MARKER = '[';
export const LIST_END_MARKER = ']';
export const MISSING_POSITION = -1;

export const LEGACY_CODE_LINE_PATTERN = /^\s*(import |export |const |let |function |class )/m;
export const LEGACY_CODE_LINE_RATIO = 0.3;
export const LEGACY_TEMPLATE_PLACEHOLDER_PATTERN = /\{\{[^}]*\}\}/;
export const LEGACY_TECHNICAL_SPEC_PATTERN = /"\$schema"|^\s*openapi:/m;
export const SAMPLE_MIDDLE_DIVISOR = 2;

export const MODEL_GATEWAY_API_KEY_VARIABLE = 'OPENROUTER_API_KEY';
export const VERIFIER_API_KEY_VARIABLE = 'TYPESAFE_API_KEY';
export const MODEL_SPEND_FILE_NAME = 'spend-openrouter.json';
export const MODEL_BENCHMARK_FILE_NAME = 'benchmark-openrouter.json';
export const VERIFIER_SPEND_FILE_NAME = 'spend-typesafe.json';
export const VERIFIER_BENCHMARK_FILE_NAME = 'benchmark-jev.json';
export const VERIFIER_STRATEGY_NAME = 'jev hybrid';

export const MODEL_GATEWAY_IDS: Record<BenchmarkModel, string> = {
  [BenchmarkModel.GptNano]: 'openai/gpt-5.4-nano',
  [BenchmarkModel.GptMini]: 'openai/gpt-5.4-mini',
  [BenchmarkModel.GptNanoCheaper]: 'openai/gpt-5-nano',
  [BenchmarkModel.GptMiniCheaper]: 'openai/gpt-5-mini',
  [BenchmarkModel.Haiku]: 'anthropic/claude-haiku-5.5',
  [BenchmarkModel.GeminiFlashLite]: 'google/gemini-2.5-flash-lite',
  [BenchmarkModel.GptLuna]: 'openai/gpt-6-luna',
  [BenchmarkModel.GptLunaPrevious]: 'openai/gpt-5.6-luna',
  [BenchmarkModel.VerifierRouter]: 'typesafe/jev-router',
  [BenchmarkModel.DeepseekFlash]: 'deepseek/deepseek-v4.1-flash',
  [BenchmarkModel.QwenFlash]: 'qwen/qwen3.8-flash',
  [BenchmarkModel.QwenMoe]: 'qwen/qwen4-35b-a3b',
  [BenchmarkModel.GlmFlash]: 'z-ai/glm-5.3-flash',
  [BenchmarkModel.MinimaxFlash]: 'minimax/minimax-m3.1-flash',
  [BenchmarkModel.TencentFlash]: 'tencent/hy4-flash',
  [BenchmarkModel.XiaomiFlash]: 'xiaomi/mimo-v2.6-flash',
};
