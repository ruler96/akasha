import { type ProbeKind } from './constants';
import { type ProbeAnswers } from './types/rendition-plan.types';

export type MediaProbe = <Kind extends ProbeKind>({ kind }: { kind: Kind }) => Promise<ProbeAnswers[Kind]>;
