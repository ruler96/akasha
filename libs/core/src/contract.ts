export enum Domain {
  Mind = 'mind',
  Relationships = 'relationships',
  Work = 'work',
  Money = 'money',
  Health = 'health',
  Legal = 'legal',
  Ideas = 'ideas',
  Home = 'home',
}

export enum Sensitivity {
  Public = 'public',
  Personal = 'personal',
  Intimate = 'intimate',
  Secret = 'secret',
}

export enum MediaType {
  MeetTranscript = 'meet_transcript',
  ChatScreenshot = 'chat_screenshot',
  PdfText = 'pdf_text',
  PdfScanned = 'pdf_scanned',
  Audio = 'audio',
  ZipWhatsapp = 'zip_whatsapp',
  Email = 'email',
  Url = 'url',
  Note = 'note',
  BankCsv = 'bank_csv',
  CalendarIcs = 'calendar_ics',
}

export enum AgentRole {
  Owner = 'owner',
  Mentor = 'mentor',
  Legal = 'legal',
  Finance = 'finance',
  Health = 'health',
  Content = 'content',
  ChiefOfStaff = 'chief_of_staff',
}

export enum RelationKind {
  Spouse = 'spouse',
  PartnerInBusiness = 'partner_in_business',
  Family = 'family',
  Friend = 'friend',
  WorksAt = 'works_at',
  WorksWith = 'works_with',
  ClientOf = 'client_of',
  Founded = 'founded',
  MemberOf = 'member_of',
  LivesIn = 'lives_in',
  Knows = 'knows',
  Other = 'other',
}

export enum RecallKind {
  CurrentTruth = 'current_truth',
  History = 'history',
  Alias = 'alias',
  OpenCommitment = 'open_commitment',
  Document = 'document',
  Injection = 'injection',
  OutOfCorpus = 'out_of_corpus',
}

export type PersonMention = { canonical: string; mention: string };

export type DateMention = { iso: string; what: string };

export type Commitment = { who: string; what: string; due: string };

export type Fact = { subject: string; predicate: string; object: string; validFrom: string };

export type Classification = {
  domains: Domain[];
  sensitivity: Sensitivity;
  summary: string;
  people: PersonMention[];
  dates: DateMention[];
  commitments: Commitment[];
  facts: Fact[];
};

export type GoldFact = Fact & { id: string; supersedes: string | null };

export type GoldItem = {
  id: string;
  file: string;
  mediaType: MediaType;
  groundTruthText: string;
  domains: Domain[];
  sensitivity: Sensitivity;
  people: PersonMention[];
  dates: DateMention[];
  commitments: Commitment[];
  facts: GoldFact[];
  isInjection: boolean;
};

export type RecallQuestion = {
  id: string;
  question: string;
  expectedAnswer: string;
  sourceItemIds: string[];
  kind: RecallKind;
};
