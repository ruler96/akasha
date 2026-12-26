import type { BoxScope, NewBox } from './types/boxes.types';
import type { AuditEntry } from './types/audit-log.types';
import type { BoxRecord } from './types/boxes.types';

type BoxAudit = AuditEntry;

export type BoxRepository = {
  visibleBoxes({ boxScope }: { boxScope: BoxScope }): Promise<BoxRecord[]>;
  visibleBoxBySlug({ boxScope, slug }: { boxScope: BoxScope; slug: string }): Promise<BoxRecord | null>;
  createBox(box: NewBox): Promise<void>;
  renameBox({ boxId, name, audit }: { boxId: number; name: string; audit: BoxAudit }): Promise<void>;
  setBoxRestriction({ boxId, restricted, audit }: { boxId: number; restricted: boolean; audit: BoxAudit }): Promise<void>;
  archiveBox({ boxId, at, audit }: { boxId: number; at: string; audit: BoxAudit }): Promise<void>;
};
