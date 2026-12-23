import { describe, expect, it } from 'vitest';
import { RelationKind, Sensitivity } from './contract';
import {
  edgeEligibilityOf,
  EdgeEligibility,
  isEligibleForChunkJudgment,
  keptEdgesOf,
  redactedTextOf,
  textWindowsOf,
  type EdgeEligibilityInput,
} from './edge-extraction';

function isEligibleForEdges(input: EdgeEligibilityInput): boolean {
  return edgeEligibilityOf(input) === EdgeEligibility.Eligible;
}
import { EDGE_WINDOW_MAX_CHARACTERS, EDGE_WINDOW_OVERLAP_CHARACTERS } from './constants';

const NOTE = 'Helena é a esposa do dono e sócia da Brisa Tecnologia, que fica em Curitiba.';

describe('edge eligibility', () => {
  it('accepts ordinary text in a personal box', () => {
    expect(
      isEligibleForEdges({ text: NOTE, sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal, injectionSuspected: false }),
    ).toBe(true);
  });

  it('refuses empty or blank text', () => {
    expect(
      isEligibleForEdges({ text: '   \n ', sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal, injectionSuspected: false }),
    ).toBe(false);
  });

  it('refuses code', () => {
    expect(
      isEligibleForEdges({
        text: 'export const x = 1;\nimport { y } from "./z";',
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
        injectionSuspected: false,
      }),
    ).toBe(false);
  });

  it('keeps a long note that quotes one code snippet', () => {
    const prose = Array.from({ length: 9 }, () => 'Helena é sócia da Brisa Tecnologia desde 2024.');
    expect(
      isEligibleForEdges({
        text: [...prose, 'const x = 1;'].join('\n'),
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
        injectionSuspected: false,
      }),
    ).toBe(true);
  });

  it('refuses a file where code lines are at least the code line ratio of its lines', () => {
    const code = Array.from({ length: 4 }, (_, index) => `const value${index} = ${index};`);
    const prose = ['Helena é sócia da Brisa Tecnologia desde 2024.'];
    expect(
      isEligibleForEdges({
        text: [...code, ...prose].join('\n'),
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
        injectionSuspected: false,
      }),
    ).toBe(false);
  });

  it('refuses a template with unfilled placeholders', () => {
    expect(
      isEligibleForEdges({
        text: 'Olá {{nome}}, segue o contrato da {{empresa}}.',
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
        injectionSuspected: false,
      }),
    ).toBe(false);
  });

  it('refuses a technical spec document', () => {
    expect(
      isEligibleForEdges({
        text: '{"$schema": "https://json-schema.org/draft-07/schema", "type": "object"}',
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
        injectionSuspected: false,
      }),
    ).toBe(false);
  });

  it.each([
    [Sensitivity.Public, Sensitivity.Public, true],
    [Sensitivity.Personal, Sensitivity.Public, false],
    [Sensitivity.Intimate, Sensitivity.Public, false],
    [Sensitivity.Secret, Sensitivity.Public, false],
    [Sensitivity.Public, Sensitivity.Personal, true],
    [Sensitivity.Personal, Sensitivity.Personal, true],
    [Sensitivity.Intimate, Sensitivity.Personal, false],
    [Sensitivity.Secret, Sensitivity.Personal, false],
    [Sensitivity.Public, Sensitivity.Intimate, true],
    [Sensitivity.Personal, Sensitivity.Intimate, true],
    [Sensitivity.Intimate, Sensitivity.Intimate, true],
    [Sensitivity.Secret, Sensitivity.Intimate, false],
    [Sensitivity.Public, Sensitivity.Secret, true],
    [Sensitivity.Personal, Sensitivity.Secret, true],
    [Sensitivity.Intimate, Sensitivity.Secret, true],
    [Sensitivity.Secret, Sensitivity.Secret, true],
  ])('for a %s source with the %s ceiling is eligible: %s', (sensitivity, ceiling, expected) => {
    expect(isEligibleForEdges({ text: NOTE, sensitivity, ceiling, injectionSuspected: false })).toBe(expected);
  });

  it('refuses a source flagged for injection', () => {
    expect(
      isEligibleForEdges({ text: NOTE, sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal, injectionSuspected: true }),
    ).toBe(false);
  });
});

describe('edge eligibility reason', () => {
  const PERSONAL_SOURCE = { sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal, injectionSuspected: false };

  it.each([
    [EdgeEligibility.Eligible, { ...PERSONAL_SOURCE, text: NOTE }],
    [EdgeEligibility.EmptyText, { ...PERSONAL_SOURCE, text: '   \n ' }],
    [EdgeEligibility.AboveCeiling, { ...PERSONAL_SOURCE, text: NOTE, sensitivity: Sensitivity.Intimate }],
    [EdgeEligibility.InjectionSuspected, { ...PERSONAL_SOURCE, text: NOTE, injectionSuspected: true }],
    [EdgeEligibility.CodeShaped, { ...PERSONAL_SOURCE, text: 'export const x = 1;\nimport { y } from "./z";' }],
    [EdgeEligibility.TemplatePlaceholder, { ...PERSONAL_SOURCE, text: `${NOTE} {{nome}}` }],
    [EdgeEligibility.TechnicalSpec, { ...PERSONAL_SOURCE, text: '{"$schema": "https://json-schema.org/draft/2020-12/schema"}' }],
  ])('reports %s', (expected, source) => {
    expect(
      edgeEligibilityOf({
        text: source.text,
        sensitivity: source.sensitivity,
        ceiling: source.ceiling,
        injectionSuspected: source.injectionSuspected,
      }),
    ).toBe(expected);
  });

  it('reports the first failing check, in the order of the checks', () => {
    const code = 'export const x = 1;\nimport { y } from "./z";';
    expect(edgeEligibilityOf({ text: '  ', sensitivity: Sensitivity.Secret, ceiling: Sensitivity.Public, injectionSuspected: true })).toBe(
      EdgeEligibility.EmptyText,
    );
    expect(edgeEligibilityOf({ text: NOTE, sensitivity: Sensitivity.Secret, ceiling: Sensitivity.Public, injectionSuspected: true })).toBe(
      EdgeEligibility.AboveCeiling,
    );
    expect(
      edgeEligibilityOf({ text: code, sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal, injectionSuspected: true }),
    ).toBe(EdgeEligibility.InjectionSuspected);
    expect(
      edgeEligibilityOf({
        text: `${code} {{nome}}`,
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
        injectionSuspected: false,
      }),
    ).toBe(EdgeEligibility.CodeShaped);
  });
});

describe('chunk judgment eligibility', () => {
  it('refuses empty text and text above the ceiling only, the owner ignores code, templates and specs per chunk', () => {
    expect(isEligibleForChunkJudgment({ text: ' ', sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal })).toBe(false);
    expect(
      isEligibleForChunkJudgment({ text: 'export const x = 1;', sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal }),
    ).toBe(true);
    expect(isEligibleForChunkJudgment({ text: NOTE, sensitivity: Sensitivity.Intimate, ceiling: Sensitivity.Personal })).toBe(false);
  });
});

describe('redaction before the model reads the text', () => {
  it('replaces a CPF, a CNPJ and a phone number', () => {
    expect(redactedTextOf({ text: 'CPF 123.456.789-09 e CNPJ 12.345.678/0001-90' })).toBe('CPF [redigido] e CNPJ [redigido]');
    expect(redactedTextOf({ text: 'ligue para +55 41 99999-0000 amanhã' })).toBe('ligue para [redigido] amanhã');
  });

  it('replaces a run of eight or more digits and keeps a shorter number', () => {
    expect(redactedTextOf({ text: 'conta 12345678 e lote 1234567' })).toBe('conta [redigido] e lote 1234567');
  });

  it('leaves text without personal numbers unchanged', () => {
    expect(redactedTextOf({ text: NOTE })).toBe(NOTE);
  });
});

describe('windows of a long text', () => {
  it('keeps a text of exactly the window size in one window', () => {
    expect(textWindowsOf({ text: 'a'.repeat(EDGE_WINDOW_MAX_CHARACTERS) })).toHaveLength(1);
  });

  it('splits one character more into two windows that overlap by the overlap size', () => {
    const text = 'a'.repeat(EDGE_WINDOW_MAX_CHARACTERS + 1);
    const windows = textWindowsOf({ text });
    expect(windows).toHaveLength(2);
    const [firstWindow, secondWindow] = windows;
    expect(secondWindow).toHaveLength(EDGE_WINDOW_OVERLAP_CHARACTERS + 1);
    expect(firstWindow?.slice(-EDGE_WINDOW_OVERLAP_CHARACTERS)).toBe(secondWindow?.slice(0, EDGE_WINDOW_OVERLAP_CHARACTERS));
  });

  it('gives no window for an empty text', () => {
    expect(textWindowsOf({ text: '' })).toEqual([]);
  });
});

describe('the rule filter', () => {
  const edge = (overrides: Partial<{ from: string; to: string; evidence: string; relation: RelationKind }>) => ({
    from: 'Helena',
    relation: RelationKind.MemberOf,
    label: 'member_of',
    to: 'Brisa Tecnologia',
    evidence: 'sócia da Brisa Tecnologia',
    ...overrides,
  });

  it('keeps an edge whose evidence is a literal span of the window', () => {
    expect(keptEdgesOf({ edges: [edge({})], window: NOTE })).toHaveLength(1);
  });

  it('drops an edge whose evidence is altered', () => {
    expect(keptEdgesOf({ edges: [edge({ evidence: 'sócia da Brisa Tech' })], window: NOTE })).toEqual([]);
  });

  it('drops an edge with a placeholder on either side, with or without accents or case', () => {
    expect(keptEdgesOf({ edges: [edge({ from: 'Ela' })], window: `Ela é sócia da Brisa Tecnologia. ${NOTE}` })).toEqual([]);
    expect(keptEdgesOf({ edges: [edge({ to: 'Você' })], window: 'sócia da Brisa Tecnologia, você' })).toEqual([]);
    expect(keptEdgesOf({ edges: [edge({ from: 'Sócio' })], window: NOTE })).toEqual([]);
  });

  it('drops a self-link, with names that differ only in accents or case', () => {
    expect(keptEdgesOf({ edges: [edge({ from: 'Brisa Tecnologia', to: 'brisa tecnologia' })], window: NOTE })).toEqual([]);
  });
});
