import { beforeEach, describe, expect, it } from 'vitest';
import { AgentRole, boxScopeOf, Domain, SearchKind, Sensitivity, TermMatch, type GrantScope } from '@akasha/core';
import { sqlLexicalIndex } from '../src';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';
import { CAREER_BOX, CLIENT_BOX, scopeOf, seedBoxes, seedSource, type SearchBox } from './search-fixtures';

const LIMIT = 50;
const LEGAL_BOX: SearchBox = { slug: 'legal-matter', domain: Domain.Legal, sensitivity: Sensitivity.Secret, restricted: false };

let database: NodeSqliteDatabase;

function search({
  terms,
  match = TermMatch.All,
  kind,
  scope = scopeOf({ role: AgentRole.Owner }),
  limit = LIMIT,
}: {
  terms: string[];
  match?: TermMatch;
  kind?: SearchKind;
  scope?: GrantScope;
  limit?: number;
}) {
  return sqlLexicalIndex({ database }).searchRows({ terms, match, kind, boxScope: boxScopeOf({ scope }), limit });
}

function sourceIdsOf(rows: { sourceId: string }[]): string[] {
  return [...new Set(rows.map((row) => row.sourceId))].sort();
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX, LEGAL_BOX] });
  await seedSource({ database, sourceId: 'source-rafael', box: CAREER_BOX, title: 'Rafael intro', text: 'Rafael works at Acme' });
  await seedSource({ database, sourceId: 'source-lease', box: LEGAL_BOX, title: 'Acme lease', text: 'Acme lease renewal terms' });
  await seedSource({
    database,
    sourceId: 'source-confidential',
    box: CLIENT_BOX,
    title: 'Term sheet',
    text: 'Marta signed the confidential term sheet',
  });
});

describe('lexical index', () => {
  it('matches all terms with AND and any term with OR', async () => {
    const all = await search({ terms: ['rafael', 'acme'] });
    const any = await search({ terms: ['acme', 'lease'], match: TermMatch.Any });
    expect(sourceIdsOf(all)).toEqual(['source-rafael']);
    expect(sourceIdsOf(any)).toEqual(['source-lease', 'source-rafael']);
  });

  it('filters by kind', async () => {
    const titles = await search({ terms: ['acme'], kind: SearchKind.Title });
    expect(titles.map(({ kind, sourceId }) => ({ kind, sourceId }))).toEqual([{ kind: SearchKind.Title, sourceId: 'source-lease' }]);
  });

  it('never leaks a domain or sensitivity the role cannot see', async () => {
    const asMentor = await search({ terms: ['lease'], scope: scopeOf({ role: AgentRole.Mentor }) });
    const asLegal = await search({ terms: ['lease'], scope: scopeOf({ role: AgentRole.Legal }) });
    const asOwner = await search({ terms: ['lease'], scope: scopeOf({ role: AgentRole.Owner }) });
    expect(asMentor).toEqual([]);
    expect(asLegal.length).toBeGreaterThan(0);
    expect(asOwner.length).toBe(asLegal.length);
  });

  it('refuses a search without terms', async () => {
    await expect(search({ terms: [] })).rejects.toThrow('Search without terms');
  });

  it('never returns a restricted box row to a scope that does not name the box', async () => {
    const found = (scope: GrantScope) => search({ terms: ['confidential'], scope });
    expect(await found(scopeOf({ role: AgentRole.Legal }))).toEqual([]);
    expect(await found(scopeOf({ role: AgentRole.Legal, allowedBoxes: [CAREER_BOX.slug] }))).toEqual([]);
    expect((await found(scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }))).length).toBeGreaterThan(0);
    expect((await found(scopeOf({ role: AgentRole.Owner }))).length).toBeGreaterThan(0);
  });
});
