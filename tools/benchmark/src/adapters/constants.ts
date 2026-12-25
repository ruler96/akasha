import { BenchmarkModel } from '../constants';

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
