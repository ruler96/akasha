import { FTS_PREFIX_MARK } from './constants';
import { TermMatch } from './graph-enums';

const NON_WORD_PATTERN = /[^\p{L}\p{N}]+/u;
const BRAZILIAN_DATE_PATTERN = /(\d{2})\/(\d{2})\/(\d{4})/g;
const COMBINING_MARK_PATTERN = /\p{M}/gu;
const WHITESPACE_PATTERN = /\s+/g;
const REGEX_ESCAPE_PATTERN = /[.*+?^${}()|[\]\\]/g;
const TERM_QUOTE = '"';
const TERM_START_BOUNDARY = '(^|[^a-z0-9])';
const TERM_END_BOUNDARY = '($|[^a-z0-9])';
const LINKING_WORDS = new Set([
  'esta',
  'estao',
  'estar',
  'a',
  'ao',
  'aos',
  'as',
  'da',
  'das',
  'de',
  'do',
  'dos',
  'e',
  'em',
  'na',
  'nas',
  'no',
  'nos',
  'o',
  'os',
  'um',
  'uma',
  'que',
  'qual',
  'quais',
  'quem',
  'quando',
  'quanto',
  'onde',
  'se',
  'por',
  'pra',
  'para',
  'com',
  'sobre',
  'ser',
  'eh',
  'ainda',
  'atual',
  'meu',
  'minha',
  'meus',
  'minhas',
  'seu',
  'sua',
  'eu',
  'me',
  'foi',
  'vai',
  'sao',
  'tem',
  'tenho',
]);
const MONTHS_IN_PORTUGUESE: Record<string, number> = {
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
const MONTH_YEAR_PATTERN = /\b(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?: de)? (\d{4})\b/;
const FULL_ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MILLISECONDS_PER_DAY = 86400000;
const ISO_DATE_LENGTH = 10;
const TERM_PATTERN_CACHE = new Map<string, RegExp>();

export function normalizeText({ text }: { text: string }): string {
  return text.normalize('NFD').replace(COMBINING_MARK_PATTERN, '').toLowerCase().replace(WHITESPACE_PATTERN, ' ').trim();
}

function foldUnit({ unit }: { unit: string }): string {
  const folded = unit.normalize('NFD').replace(COMBINING_MARK_PATTERN, '').toLowerCase();
  return folded.length === 1 ? folded : unit;
}

export function foldText({ text }: { text: string }): string {
  return text
    .split('')
    .map((unit) => foldUnit({ unit }))
    .join('');
}

export function tokenize({ text }: { text: string }): string[] {
  return normalizeText({ text })
    .split(NON_WORD_PATTERN)
    .filter((token) => token.length > 0);
}

export function contentTerms({ text }: { text: string }): string[] {
  return tokenize({ text }).filter((token) => !LINKING_WORDS.has(token));
}

export function extractIsoDates({ text }: { text: string }): string[] {
  return Array.from(text.matchAll(BRAZILIAN_DATE_PATTERN), (match) => `${match[3]}-${match[2]}-${match[1]}`);
}

export function removeBrazilianDates({ text }: { text: string }): string {
  return text.replace(BRAZILIAN_DATE_PATTERN, ' ');
}

export function escapeRegex({ text }: { text: string }): string {
  return text.replace(REGEX_ESCAPE_PATTERN, '\\$&');
}

export function quoteFtsTerms({ terms, match, prefixMinLength }: { terms: string[]; match: TermMatch; prefixMinLength?: number }): string {
  return terms
    .map((term) => {
      const quoted = `${TERM_QUOTE}${term}${TERM_QUOTE}`;
      const isPrefix = prefixMinLength !== undefined && term.length >= prefixMinLength;
      return isPrefix ? `${quoted}${FTS_PREFIX_MARK}` : quoted;
    })
    .join(` ${match} `);
}

export function wholeWordRegex({ word }: { word: string }): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex({ text: word })}(?![\\p{L}\\p{N}])`, 'gu');
}

export function containsTerm({ normalizedText, term }: { normalizedText: string; term: string }): boolean {
  const normalizedTerm = normalizeText({ text: term });
  const cachedPattern = TERM_PATTERN_CACHE.get(normalizedTerm);
  if (cachedPattern !== undefined) return cachedPattern.test(normalizedText);
  const pattern = new RegExp(`${TERM_START_BOUNDARY}${escapeRegex({ text: normalizedTerm })}${TERM_END_BOUNDARY}`);
  TERM_PATTERN_CACHE.set(normalizedTerm, pattern);
  return pattern.test(normalizedText);
}

export function extractMonthYearEnd({ text }: { text: string }): string | null {
  const found = normalizeText({ text }).match(MONTH_YEAR_PATTERN);
  if (found === null) return null;
  const [, monthName, yearText] = found;
  if (monthName === undefined || yearText === undefined) throw new Error(`Month and year not captured: ${text}`);
  const month = MONTHS_IN_PORTUGUESE[monthName];
  const lastDay = new Date(Date.UTC(Number(yearText), month, 0)).getUTCDate();
  return `${yearText}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function subtractDays({ iso, days }: { iso: string; days: number }): string {
  const parts = FULL_ISO_DATE_PATTERN.exec(iso);
  if (parts === null) throw new Error(`Invalid ISO date: ${iso}`);
  const instant = Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) - days * MILLISECONDS_PER_DAY;
  return new Date(instant).toISOString().slice(0, ISO_DATE_LENGTH);
}

export function addDays({ iso, days }: { iso: string; days: number }): string {
  return subtractDays({ iso, days: -days });
}
