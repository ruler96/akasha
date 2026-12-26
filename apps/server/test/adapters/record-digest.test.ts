import { describeRecordDigestContract } from '@akasha/core/test-support';
import { serverRecordDigest } from '../../src/adapters/record-digest';

describeRecordDigestContract({ name: 'serverRecordDigest', createDigest: () => serverRecordDigest });
