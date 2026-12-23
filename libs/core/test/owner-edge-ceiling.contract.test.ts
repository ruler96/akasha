import { constantOwnerEdgeCeilingOf } from '../src/owner-edge-ceiling';
import { describeOwnerEdgeCeilingContract } from './contract/owner-edge-ceiling-contract';

describeOwnerEdgeCeilingContract({ ceilingOf: constantOwnerEdgeCeilingOf });
