import { injectionSignalOf } from '@akasha/core';
import {
  LEGACY_CODE_LINE_PATTERN,
  LEGACY_CODE_LINE_RATIO,
  LEGACY_TECHNICAL_SPEC_PATTERN,
  LEGACY_TEMPLATE_PLACEHOLDER_PATTERN,
} from './constants';

function isCodeShaped({ text }: { text: string }): boolean {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const codeLines = lines.filter((line) => LEGACY_CODE_LINE_PATTERN.test(line));
  return codeLines.length >= lines.length * LEGACY_CODE_LINE_RATIO;
}

export function legacyRuleExcludesOf({ text }: { text: string }): boolean {
  if (text.trim() === '') return true;
  if (injectionSignalOf({ text })) return true;
  if (isCodeShaped({ text })) return true;
  if (LEGACY_TEMPLATE_PLACEHOLDER_PATTERN.test(text)) return true;
  return LEGACY_TECHNICAL_SPEC_PATTERN.test(text);
}
