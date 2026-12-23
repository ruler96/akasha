import { describeSpendCapContract, describeSpendLedgerContract } from './contract/spend-cap-contract';
import { memorySpendLedger } from './memory-spend-ledger';

describeSpendLedgerContract({ name: 'memorySpendLedger', createLedger: memorySpendLedger });
describeSpendCapContract({ createLedger: memorySpendLedger });
