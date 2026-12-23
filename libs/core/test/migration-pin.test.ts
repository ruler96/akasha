import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SCHEMA_MIGRATIONS } from '../src';

const MIGRATION_SHA256 = [
  'ce95bd94185415e3bc1ae4f2e589d6f28e95c0474d046065a2419be63effc045',
  'a0d7834a1fd21d40358644675c1f9cf0fe18fd77cfdd986db01777bf30f16a8f',
  'f1b453ede76ec1989d990b1ce48a7f3c27ae11a3b1067dacec5916fb1f98e2c1',
  '19a799125d7a9894c957f7678b250d53cdd22154e762ce9e061eb68364b209bc',
  'dc71856fbb48494567f7effc50fd5c2177765f00804035092c14334fa7ad8976',
  'fe106271a0414e9c8c15902c90fbbcc5f470f3d1b0d8533d996f1c2822b3e324',
  'f2df8c8e6232d090f8de4fb4fa94e1aa4d3529d78842bacb8526d96fdda62424',
  'f09aa49a6a66aa84205dc55b211fcc744ab00224b17a62a8edef895aeb52dc43',
  'b43df456154c247e951a45a786ac052982ff99d868791613de7ba82c7a422cea',
  '89170263ddd227435d60dcf910772627653517e8614624c7ce058a264fbb0e1f',
  'c13c63e15ac121e0a88535cc71961857d044e672053a8f0267391e637b0cbe1a',
  '94602bba26bb32b538098a9c16ed4c2640165e4c999fae3e8e9f105bd0995763',
  '677b751cd713a2cccb2b9af56b186a9ab3072a39b99e34ab74dfb3b297872970',
  '73539561f28cc5830a5f637e4c7f1a282f8ea90d0ac604acf2181988cf806232',
  '9ffada074adabc95d8ea98107cea40baa7a26d1e97ec8803713e7309e6d7292a',
  'dc0ecaf6fd454290b7d0edb42321b5376a993a6fbde17806cb8ce52224d16440',
  'ebf3b800416cfa7ab460d456d5643dda412e789d98639fba761aa5a0d753a01b',
  '2ec203ddb7dbaa2711255104e2b070f4bbff0d7e6f7eb3495ec56d287484d448',
  '5c0b6232749281ec2f23f79b441751229054fc28efded73924aec765874f2580',
  '4919c7add74ba2f165cb03ead6be82ce3498df0775aa8e0f9045cb25a4cf24da',
  'ba437b4cf16c7dd91bcea2b56e009d469bec9262d697c53eb828e34397482f24',
  'da9cb826206d0b4e47b661878f711e8beb5a5dfb85b55d92fb4f6c6acb6d5355',
  '171e62485b16018650164dd3b16e906c7149e758360ec701bab2f6862b394342',
];
const MIGRATION_COUNT = 23;
describe('migration pin', () => {
  it('keeps the same number of entries in the same order with the same text', () => {
    expect(SCHEMA_MIGRATIONS).toHaveLength(MIGRATION_COUNT);
    expect(SCHEMA_MIGRATIONS.map((migration) => createHash('sha256').update(migration).digest('hex'))).toEqual(MIGRATION_SHA256);
  });
});
