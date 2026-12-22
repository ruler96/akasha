import { describe, expect, it } from 'vitest';
import { TermMatch } from './graph-enums';
import {
  containsTerm,
  contentTerms,
  extractIsoDates,
  extractMonthYearEnd,
  normalizeText,
  quoteFtsTerms,
  removeBrazilianDates,
  subtractDays,
  tokenize,
  wholeWordRegex,
} from './text';

describe('text', () => {
  it('normalizes accents, case and whitespace', () => {
    expect(normalizeText({ text: '  Ação   Rápida ' })).toBe('acao rapida');
  });

  it('tokenizes without punctuation', () => {
    expect(tokenize({ text: 'Dr. Henrique, contábil_2026' })).toEqual(['dr', 'henrique', 'contabil', '2026']);
  });

  it('drops linking words and keeps content terms', () => {
    expect(contentTerms({ text: 'Qual é o prazo atual da Vento Sul?' })).toEqual(['prazo', 'vento', 'sul']);
  });

  it('converts dd/mm/yyyy dates to ISO and removes them from the text', () => {
    expect(extractIsoDates({ text: 'Quinta, 17/12/2026, e 07/12/2026' })).toEqual(['2026-12-17', '2026-12-07']);
    expect(removeBrazilianDates({ text: 'em 17/12/2026 fecha' }).replace(/\s+/g, ' ')).toBe('em fecha');
  });

  it('finds the last day of the cited month and null without a month', () => {
    expect(extractMonthYearEnd({ text: 'até o fim de dezembro de 2026' })).toBe('2026-12-31');
    expect(extractMonthYearEnd({ text: 'em fevereiro 2028' })).toBe('2028-02-29');
    expect(extractMonthYearEnd({ text: 'nada de data' })).toBeNull();
  });

  it('subtracts days from an ISO date and rejects other formats', () => {
    expect(subtractDays({ iso: '2026-12-16', days: 30 })).toBe('2026-11-16');
    expect(subtractDays({ iso: '2026-12-16', days: -4 })).toBe('2026-12-20');
    expect(() => subtractDays({ iso: 'ontem', days: 1 })).toThrow('Invalid ISO date');
  });

  it('quotes full-text terms with the requested operator', () => {
    expect(quoteFtsTerms({ terms: ['a', 'b'], match: TermMatch.All })).toBe('"a" AND "b"');
    expect(quoteFtsTerms({ terms: ['a', 'b'], match: TermMatch.Any })).toBe('"a" OR "b"');
  });

  it('marks as prefix only the terms that reach the minimum length', () => {
    expect(quoteFtsTerms({ terms: ['ab', 'abcd'], match: TermMatch.Any, prefixMinLength: 4 })).toBe('"ab" OR "abcd"*');
  });

  it('matches whole words only', () => {
    expect('ju foi ao juri'.match(wholeWordRegex({ word: 'ju' }))).toHaveLength(1);
    expect(containsTerm({ normalizedText: 'a dose subiu', term: 'Dose' })).toBe(true);
    expect(containsTerm({ normalizedText: 'dosagem alta', term: 'dose' })).toBe(false);
  });
});
