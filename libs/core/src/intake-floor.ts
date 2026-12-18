import type { Domain, Sensitivity } from './contract';
import { SENSITIVITY_ORDER } from './policy';
import { detectDomains, detectInjection, detectSensitivity } from './sensitivity-rules';
import { normalizeText } from './text';

export type IntakeAssessment = { sensitivity: Sensitivity; injectionSuspected: boolean };

function higherSensitivity({ first, second }: { first: Sensitivity; second: Sensitivity }): Sensitivity {
  return SENSITIVITY_ORDER.indexOf(first) >= SENSITIVITY_ORDER.indexOf(second) ? first : second;
}

export function assessIntake({
  text,
  domain,
  proposedSensitivity,
}: {
  text: string;
  domain: Domain;
  proposedSensitivity: Sensitivity;
}): IntakeAssessment {
  const normalizedText = normalizeText({ text });
  const floor = detectSensitivity({ normalizedText, domains: [domain, ...detectDomains({ normalizedText })] });
  return {
    sensitivity: higherSensitivity({ first: proposedSensitivity, second: floor }),
    injectionSuspected: detectInjection({ normalizedText }),
  };
}

export function restrictedBoxFloorDivergence({ floor, boxSlug }: { floor: Sensitivity; boxSlug: string }): string {
  return `sensitivity floor ${floor} above restricted box ${boxSlug}`;
}

export function openBoxFloorHoldReason({ floor, boxSlug }: { floor: Sensitivity; boxSlug: string }): string {
  return `sensitivity floor ${floor} above open box ${boxSlug}`;
}
