import { describeSpendCapContract, describeSpendLedgerContract } from '@akasha/core/test-support';
import { memorySpendLedger } from '../src/spend-ledger';

describeSpendLedgerContract({ name: 'memorySpendLedger', createLedger: memorySpendLedger });
describeSpendCapContract({ createLedger: memorySpendLedger });
