import { describe } from 'vitest';
import { runAnswerReaderContract } from '../../test/contract/answer-reader-contract';
import { fakeAnswerReader } from '../../test/fakes/fake-answer-reader';
import { mcpAnswerReaderOf } from './mcp-answer-adapters';

describe('fakeAnswerReader', () => {
  runAnswerReaderContract({ createReader: () => fakeAnswerReader });
});

describe('mcpAnswerReaderOf', () => {
  runAnswerReaderContract({ createReader: mcpAnswerReaderOf });
});
