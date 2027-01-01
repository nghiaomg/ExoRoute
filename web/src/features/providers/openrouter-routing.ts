// Pure helpers for the OpenRouter per-model routing editor. The server
// validates again; these checks only keep obvious mistakes out of the request.

export const OPENROUTER_MAX_UPSTREAM_PROVIDERS = 32;
export const OPENROUTER_MAX_SLUG_LENGTH = 128;

export type OpenRouterFallbackChoice = 'default' | 'allow' | 'deny';

/** Splits a comma or newline separated list, trims it and drops duplicates. */
export function parseUpstreamProviders(text: string): string[] {
  const seen = new Set<string>();
  const slugs: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const slug = raw.trim();
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      slugs.push(slug);
    }
  }
  return slugs;
}

export type UpstreamProvidersProblem = 'too_many' | 'invalid_slug' | null;

export function upstreamProvidersProblem(slugs: string[]): UpstreamProvidersProblem {
  if (slugs.length > OPENROUTER_MAX_UPSTREAM_PROVIDERS) return 'too_many';
  if (slugs.some((slug) => slug.length > OPENROUTER_MAX_SLUG_LENGTH || !/^[A-Za-z0-9/._-]+$/.test(slug))) {
    return 'invalid_slug';
  }
  return null;
}

export function formatUpstreamProviders(slugs: readonly string[] | null | undefined): string {
  return (slugs ?? []).join(', ');
}

export function fallbackChoiceFrom(value: boolean | null | undefined): OpenRouterFallbackChoice {
  if (value === true) return 'allow';
  if (value === false) return 'deny';
  return 'default';
}

export function fallbackValueFrom(choice: OpenRouterFallbackChoice): boolean | null {
  if (choice === 'allow') return true;
  if (choice === 'deny') return false;
  return null;
}
