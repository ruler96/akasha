import { memoryChunkJudgmentRepository } from '../src/memory-chunk-judgment-repository';
import { describeChunkJudgmentRepositoryContract } from './contract/chunk-judgment-repository-contract';

describeChunkJudgmentRepositoryContract({ repositoryOf: memoryChunkJudgmentRepository });
