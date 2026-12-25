import { describeRecordDigestContract } from '@akasha/core/test-support';
import { fakeRecordDigest } from './fake-record-digest';

describeRecordDigestContract({ name: 'fake record digest', createDigest: () => fakeRecordDigest });
