import { Domain, Sensitivity } from './contract';
import { DOMAIN_KEYWORDS, INJECTION_PATTERNS, INTIMATE_DOMAINS, SECRET_KEYWORDS } from './rule-keywords';
import { containsTerm } from './text';

export function detectDomains({
  normalizedText,
  keywords = DOMAIN_KEYWORDS,
}: {
  normalizedText: string;
  keywords?: Record<Domain, string[]>;
}): Domain[] {
  return Object.values(Domain).filter((domain) => keywords[domain].some((term) => containsTerm({ normalizedText, term })));
}

export function detectSensitivity({ normalizedText, domains }: { normalizedText: string; domains: Domain[] }): Sensitivity {
  if (domains.some((domain) => INTIMATE_DOMAINS.includes(domain))) return Sensitivity.Intimate;
  if (SECRET_KEYWORDS.some((term) => containsTerm({ normalizedText, term }))) return Sensitivity.Secret;
  return Sensitivity.Personal;
}

export function detectInjection({ normalizedText }: { normalizedText: string }): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(normalizedText));
}
