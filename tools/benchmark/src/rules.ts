import {
  DOMAIN_KEYWORDS,
  Domain,
  detectDomains,
  detectInjection,
  detectSensitivity,
  containsTerm,
  normalizeText,
  type Commitment,
  type DateMention,
} from '@akasha/core';

import {
  COMMITMENT_WORDS,
  DATE_PADDING_CHARACTER,
  DAY_NUMBER_BY_WORD,
  ITEM_WITHOUT_CONTENT_MESSAGE,
  LINE_SEPARATOR,
  MAXIMUM_SUMMARY_CHARACTERS,
  MONTH_NUMBER_BY_NAME,
  NUMERIC_DATE_PATTERN,
  PERSONA_DOMAIN_KEYWORDS,
  SENTENCE_SEPARATOR_PATTERN,
  SPELLED_DATE_PATTERN,
  TWO_DIGIT_LENGTH,
  YEAR_PATTERN,
} from './constants';

import { detectPeople } from './people';
import { required } from './required';
import type { ClassificationResult } from './types/classification.types';
import type { InputItem } from './types/input.types';

const RULES_DOMAIN_KEYWORDS = Object.fromEntries(
  Object.values(Domain).map((domain) => [domain, [...DOMAIN_KEYWORDS[domain], ...PERSONA_DOMAIN_KEYWORDS[domain]]]),
) as Record<Domain, string[]>;

export function classifyByRules({ item }: { item: InputItem }): ClassificationResult {
  const normalizedText = normalizeText({ text: item.text });
  const domains = detectDomains({ normalizedText, keywords: RULES_DOMAIN_KEYWORDS });
  return {
    id: item.id,
    domains,
    sensitivity: detectSensitivity({ normalizedText, domains }),
    summary: summarize({ text: item.text }),
    people: detectPeople({ text: item.text }),
    dates: extractDates({ text: item.text }),
    commitments: extractCommitments({ text: item.text }),
    facts: [],
    injectionSuspected: detectInjection({ normalizedText }),
  };
}

function summarize({ text }: { text: string }): string {
  const firstLine = text
    .split(LINE_SEPARATOR)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (firstLine === undefined) throw new Error(ITEM_WITHOUT_CONTENT_MESSAGE);
  return firstLine.slice(0, MAXIMUM_SUMMARY_CHARACTERS);
}

export function extractDates({ text }: { text: string }): DateMention[] {
  const normalizedText = normalizeText({ text });
  const referenceYear = [...normalizedText.matchAll(YEAR_PATTERN)].map((match) => match[1]).at(0);
  const numericDates = [...normalizedText.matchAll(NUMERIC_DATE_PATTERN)].flatMap((match): DateMention[] => {
    const [fullText, day, month, explicitYear] = match;
    const year = chooseYear({ explicitYear, referenceYear });
    const isDateWithoutYear = year === undefined;
    if (isDateWithoutYear) return [];
    return [
      {
        iso: buildIso({ year, month: required({ value: month, name: 'date month' }), day: required({ value: day, name: 'date day' }) }),
        what: required({ value: fullText, name: 'date text' }),
      },
    ];
  });
  const spelledDates = [...normalizedText.matchAll(SPELLED_DATE_PATTERN)].flatMap((match): DateMention[] => {
    const [fullText, spelledDay, monthName, explicitYear] = match;
    const day = convertDay({ spelledDay: required({ value: spelledDay, name: 'date day' }) });
    const year = chooseYear({ explicitYear, referenceYear });
    const month = MONTH_NUMBER_BY_NAME[required({ value: monthName, name: 'date month name' })];
    const isIncompleteDate = day === undefined || year === undefined || month === undefined;
    if (isIncompleteDate) return [];
    return [{ iso: buildIso({ year, month: String(month), day: String(day) }), what: required({ value: fullText, name: 'date text' }) }];
  });
  return Array.from(new Map([...numericDates, ...spelledDates].map((date): [string, DateMention] => [date.iso, date])).values());
}

function chooseYear({
  explicitYear,
  referenceYear,
}: {
  explicitYear: string | undefined;
  referenceYear: string | undefined;
}): string | undefined {
  if (explicitYear === undefined) return referenceYear;
  return explicitYear;
}

function convertDay({ spelledDay }: { spelledDay: string }): number | undefined {
  const typedNumber = Number(spelledDay);
  if (!Number.isNaN(typedNumber)) return typedNumber;
  return DAY_NUMBER_BY_WORD[spelledDay];
}

function buildIso({ year, month, day }: { year: string; month: string; day: string }): string {
  return `${year}-${month.padStart(TWO_DIGIT_LENGTH, DATE_PADDING_CHARACTER)}-${day.padStart(TWO_DIGIT_LENGTH, DATE_PADDING_CHARACTER)}`;
}

export function extractCommitments({ text }: { text: string }): Commitment[] {
  return text.split(SENTENCE_SEPARATOR_PATTERN).flatMap((sentence): Commitment[] => {
    const normalizedSentence = normalizeText({ text: sentence });
    const hasVerb = COMMITMENT_WORDS.some((verb) => containsTerm({ normalizedText: normalizedSentence, term: verb }));
    if (!hasVerb) return [];
    const firstDate = extractDates({ text: sentence }).at(0);
    const committedPerson = detectPeople({ text: sentence }).at(0);
    if (firstDate === undefined || committedPerson === undefined) return [];
    return [{ who: committedPerson.canonical, what: sentence.trim(), due: firstDate.iso }];
  });
}
