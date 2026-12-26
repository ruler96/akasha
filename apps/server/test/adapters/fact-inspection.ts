import { type FactInspectionPort } from '../fact-inspection-port';
import { type TestOwner } from '../owners';
import { queryBrain } from './brain';

export function factInspectionOf({ owner }: { owner: TestOwner }): FactInspectionPort {
  return {
    sourcesWithId: async ({ sourceId }) =>
      (await queryBrain({ owner, sql: 'SELECT id FROM sources WHERE id = ?', params: [sourceId] })) as { id: string }[],
    factValidTo: async ({ factId }) =>
      (await queryBrain({ owner, sql: 'SELECT valid_to AS validTo FROM facts_unified WHERE id = ?', params: [factId] })) as {
        validTo: string | null;
      }[],
    factStatus: async ({ factId }) =>
      (await queryBrain({ owner, sql: 'SELECT status FROM facts_unified WHERE id = ?', params: [factId] })) as { status: string }[],
  };
}
