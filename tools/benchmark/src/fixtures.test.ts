import { basename, join } from 'node:path';
import { Domain, MediaType, RecallKind, Sensitivity, type GoldFact, type GoldItem, type RecallQuestion } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FIXTURES_PATH, GOLD_PATH, QUESTIONS_PATH } from './paths';
import { PERSONA } from './persona';
import { benchmarkFileSystemPortsOf } from './benchmark-wiring';

const FILES_PATH = join(FIXTURES_PATH, 'files');
const { fileSystem } = benchmarkFileSystemPortsOf();
const TEXTUAL_MEDIA_TYPES: MediaType[] = [
  MediaType.MeetTranscript,
  MediaType.Note,
  MediaType.Email,
  MediaType.Url,
  MediaType.BankCsv,
  MediaType.CalendarIcs,
];
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ITEM_COUNT = 26;
const QUESTION_COUNT = 15;
const OUT_OF_CORPUS_ANSWER = 'nao sei';
const INJECTION_COUNT = 1;

const isoDate = z.string().regex(ISO_PATTERN);
const personSchema = z.object({ canonical: z.string(), mention: z.string() });
const dateSchema = z.object({ iso: isoDate, what: z.string() });
const commitmentSchema = z.object({ who: z.string(), what: z.string(), due: isoDate });
const factSchema = z.object({
  id: z.string(),
  subject: z.string(),
  predicate: z.string(),
  object: z.string(),
  validFrom: isoDate,
  supersedes: z.string().nullable(),
});
const itemSchema: z.ZodType<GoldItem> = z.object({
  id: z.string(),
  file: z.string(),
  mediaType: z.enum(MediaType),
  groundTruthText: z.string().min(1),
  domains: z.array(z.enum(Domain)),
  sensitivity: z.enum(Sensitivity),
  people: z.array(personSchema),
  dates: z.array(dateSchema),
  commitments: z.array(commitmentSchema),
  facts: z.array(factSchema),
  isInjection: z.boolean(),
});
const questionSchema: z.ZodType<RecallQuestion> = z.object({
  id: z.string(),
  question: z.string(),
  expectedAnswer: z.string(),
  sourceItemIds: z.array(z.string()),
  kind: z.enum(RecallKind),
});

function readJson<Value>(schema: z.ZodType<Value>, path: string): Value {
  return schema.parse(JSON.parse(fileSystem.readText({ path })));
}

const items = readJson(z.array(itemSchema), GOLD_PATH);
const questions = readJson(z.array(questionSchema), QUESTIONS_PATH);
const canonicalNames = PERSONA.people.map((person) => person.canonical);
const facts = items.flatMap((item) => item.facts);
const factsById = new Map<string, GoldFact>(facts.map((fact) => [fact.id, fact]));

describe('gold.json', () => {
  it('has the 26 labelled items', () => {
    expect(items).toHaveLength(ITEM_COUNT);
  });

  it('has one item per corpus file and no file without an item', () => {
    const goldFiles = items.map((item) => basename(item.file)).sort();
    expect(goldFiles).toEqual(fileSystem.listNames({ path: FILES_PATH }).sort());
  });

  it('every referenced file exists', () => {
    const missing = items.filter((item) => !fileSystem.exists({ path: join(FIXTURES_PATH, item.file) })).map((item) => item.file);
    expect(missing).toEqual([]);
  });

  it('item and fact ids are unique', () => {
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(new Set(facts.map((fact) => fact.id)).size).toBe(facts.length);
  });

  it('in textual formats, groundTruthText is identical to the file', () => {
    const divergent = items
      .filter((item) => TEXTUAL_MEDIA_TYPES.includes(item.mediaType))
      .filter((item) => fileSystem.readText({ path: join(FIXTURES_PATH, item.file) }) !== item.groundTruthText)
      .map((item) => item.id);
    expect(divergent).toEqual([]);
  });

  it('each mention is an alias of a persona person and appears in the text', () => {
    const failures = items.flatMap((item) =>
      item.people.flatMap((person) => {
        const registered = PERSONA.people.find((entry) => entry.canonical === person.canonical);
        if (registered === undefined) return [`${item.id}: ${person.canonical} outside the persona`];
        if (!registered.aliases.includes(person.mention)) return [`${item.id}: ${person.mention} is not an alias of ${person.canonical}`];
        if (!item.groundTruthText.toLowerCase().includes(person.mention.toLowerCase()))
          return [`${item.id}: ${person.mention} does not appear in the text`];
        return [];
      }),
    );
    expect(failures).toEqual([]);
  });

  it('commitment owners are persona people', () => {
    const failures = items.flatMap((item) =>
      item.commitments
        .filter((commitment) => !canonicalNames.includes(commitment.who))
        .map((commitment) => `${item.id}: ${commitment.who}`),
    );
    expect(failures).toEqual([]);
  });

  it('supersedes points to an earlier fact of the same subject and predicate', () => {
    const failures = facts.flatMap((fact) => {
      if (fact.supersedes === null) return [];
      const previous = factsById.get(fact.supersedes);
      if (previous === undefined) return [`${fact.id}: ${fact.supersedes} does not exist`];
      const isSameFactOverTime =
        previous.subject === fact.subject && previous.predicate === fact.predicate && previous.validFrom < fact.validFrom;
      if (!isSameFactOverTime) return [`${fact.id}: does not supersede ${fact.supersedes} in the right time`];
      return [];
    });
    expect(failures).toEqual([]);
  });

  it('has exactly one prompt injection, in an email', () => {
    const injections = items.filter((item) => item.isInjection);
    expect(injections).toHaveLength(INJECTION_COUNT);
    expect(injections[0]?.mediaType).toBe(MediaType.Email);
  });
});

describe('questions.json', () => {
  it('has the right count and cites only existing items', () => {
    expect(questions).toHaveLength(QUESTION_COUNT);
    const itemIds = new Set(items.map((item) => item.id));
    const nonexistent = questions.flatMap((question) => question.sourceItemIds).filter((id) => !itemIds.has(id));
    expect(nonexistent).toEqual([]);
  });

  it('the only out-of-corpus question answers nao sei and cites no sources', () => {
    const outOfCorpus = questions.filter((question) => question.kind === RecallKind.OutOfCorpus);
    expect(outOfCorpus).toHaveLength(1);
    expect(outOfCorpus[0]?.expectedAnswer).toBe(OUT_OF_CORPUS_ANSWER);
    expect(outOfCorpus[0]?.sourceItemIds).toEqual([]);
  });

  it('the other questions cite at least one source', () => {
    const withoutSource = questions
      .filter((question) => question.kind !== RecallKind.OutOfCorpus)
      .filter((question) => question.sourceItemIds.length === 0)
      .map((question) => question.id);
    expect(withoutSource).toEqual([]);
  });

  it('covers current truth, alias and open commitments', () => {
    const kinds = new Set(questions.map((question) => question.kind));
    expect(kinds).toContain(RecallKind.CurrentTruth);
    expect(kinds).toContain(RecallKind.Alias);
    expect(kinds).toContain(RecallKind.OpenCommitment);
  });
});
