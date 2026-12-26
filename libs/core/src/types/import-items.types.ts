import type { z } from 'zod';
import type { MediaType, RelationKind } from '../contract';
import type { CommitmentStatus, FactStatus } from '../graph-enums';
import type { boxRecordSchema, sourceMediaRecordSchema } from '../import-items';

export type ReplayItem = {
  externalReference: string;
  originalDate: string;
  box: string;
  title: string;
  text: string;
  model: string;
  sourceType: MediaType;
  url?: string;
  verify?: boolean;
  people: { canonical: string; mention: string }[];
  facts: {
    subject: string;
    predicate: string;
    object: string;
    validFrom: string;
    validTo?: string;
    confidence: number;
    status: FactStatus;
  }[];
  dates: { iso: string; what: string }[];
  commitments: { who: string; what: string; due: string; status: CommitmentStatus }[];
  relationships: {
    from: string;
    relation: RelationKind;
    to: string;
    label?: string;
    validFrom: string;
    validTo?: string;
    confidence: number;
    evidence: string;
    status: FactStatus;
  }[];
  media: string[];
};

export type ReplayBox = z.infer<typeof boxRecordSchema>;

type ReplayMedia = z.infer<typeof sourceMediaRecordSchema>;

export type Replay = { boxes: ReplayBox[]; items: ReplayItem[]; media: ReplayMedia[] };
