import type { LocaleSource } from '../locale';

type PasskeyRecord = {
  credentialId: string;
  publicKeyHex: string;
  createdAt: string;
};

type NewLocalOwnerRecord = {
  displayName: string;
  locale: string;
  localeSource: LocaleSource;
  timeZone: string;
  timeZoneSource: LocaleSource;
};

export type LocalEnrollmentRecord = {
  ownerId: string;
  passkey: PasskeyRecord;
  newOwner: NewLocalOwnerRecord | null;
};
