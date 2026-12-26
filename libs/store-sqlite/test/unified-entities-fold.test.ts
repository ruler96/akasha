import { describe, expect, it } from 'vitest';
import { normalizeText } from '@akasha/core';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { foldedNameSql } from '../src/name-fold-sql';

const SAME_NAME_CORPUS = ['João Silva', 'JOÃO  SILVA', '  Zoë   Ñandú ', 'ANA SOUZA', 'Ângela Côrtes', 'Ação Limpa'];

async function foldedOf({ database, text }: { database: NodeSqliteDatabase; text: string }): Promise<string> {
  const row = await database.first<{ folded: string }>({ sql: `SELECT ${foldedNameSql({ column: '?' })} AS folded`, params: [text] });
  if (row === null) throw new Error('The fold query returned no row');
  return row.folded;
}

describe('folded name in SQL', () => {
  it.each(SAME_NAME_CORPUS)('folds %s the same way as normalizeText', async (name) => {
    const database = new NodeSqliteDatabase();

    expect(await foldedOf({ database, text: name })).toBe(normalizeText({ text: name }));
  });

  it('gives one value for accent and case variants of one name', async () => {
    const database = new NodeSqliteDatabase();

    expect(await foldedOf({ database, text: 'JOÃO SILVA' })).toBe(await foldedOf({ database, text: 'joao silva' }));
  });

  it('keeps a letter outside Latin-1 apart from its plain form, so it never merges by accident', async () => {
    const database = new NodeSqliteDatabase();

    expect(await foldedOf({ database, text: 'Çağrı' })).not.toBe(await foldedOf({ database, text: 'Cagri' }));
  });
});
