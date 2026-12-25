import type { RelationKind, Sensitivity } from '../contract';
import type { EdgeConfidence } from '../graph-enums';
import type { EdgeEligibility } from '../edge-extraction';

export type ProposedEdge = {
  from: string;
  relation: RelationKind;
  label: string;
  to: string;
  evidence: string;
  validFrom: string | null;
  confidence: EdgeConfidence;
};

export type EdgeIneligibility = Exclude<EdgeEligibility, EdgeEligibility.Eligible>;

export type EdgeEligibilityInput = { text: string; sensitivity: Sensitivity; ceiling: Sensitivity };
