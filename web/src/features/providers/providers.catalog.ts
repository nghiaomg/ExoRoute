//! Pure provider-catalog grouping helpers. Moved out of
//! providers.store.svelte.ts so the store keeps only reactive state
//! and fetching; these helpers are deterministic transforms.

import type { Provider, ProviderPreset } from '../../lib/types';

export const CATEGORY_ORDER = ['custom', 'cloud_api', 'gateway', 'oauth'] as const;
export type ProviderGroupKey = (typeof CATEGORY_ORDER)[number];
export const CATEGORY_LABEL_KEYS: Record<ProviderGroupKey, string> = {
  cloud_api: 'Cloud API',
  gateway: 'Gateway',
  oauth: 'OAuth',
  custom: 'Custom',
};

export interface ProviderCatalogEntry {
  key: string;
  preset: ProviderPreset;
  provider: Provider | null;
}

export function presetCategory(preset: ProviderPreset): ProviderGroupKey {
  return (CATEGORY_ORDER as readonly string[]).includes(preset.category)
    ? (preset.category as ProviderGroupKey)
    : 'custom';
}

export function buildProviderCatalog(providers: readonly Provider[], presets: readonly ProviderPreset[]): ProviderCatalogEntry[] {
  const configuredAdapters = new Set(providers.map((provider) => provider.adapter_id));
  const entries: ProviderCatalogEntry[] = [];
  for (const provider of providers) {
    const preset = presets.find((item) => item.adapter_id === provider.adapter_id || item.id === provider.adapter_id);
    if (preset) entries.push({ key: provider.id, preset, provider });
  }
  for (const preset of presets) {
    if (!configuredAdapters.has(preset.adapter_id)) entries.push({ key: 'preset:' + preset.id, preset, provider: null });
  }
  return entries;
}

export function filterProviderCatalog(
  catalog: readonly ProviderCatalogEntry[],
  search: string,
  statusFilter: string,
): ProviderCatalogEntry[] {
  const q = search.trim().toLowerCase();
  return catalog.filter(({ preset, provider }) => {
    if (provider && statusFilter === 'enabled' && !provider.enabled) return false;
    if (provider && statusFilter === 'disabled' && provider.enabled) return false;
    if (!q) return true;
    return [preset.name, preset.id, preset.adapter_id, preset.default_base_url ?? '', provider?.name ?? '', provider?.base_url ?? '']
      .some((value) => value.toLowerCase().includes(q));
  });
}

export function groupProviderCatalog(
  filtered: readonly ProviderCatalogEntry[],
  translate: (key: string) => string,
) {
  const buckets: Record<ProviderGroupKey, ProviderCatalogEntry[]> = { cloud_api: [], gateway: [], oauth: [], custom: [] };
  for (const entry of filtered) buckets[presetCategory(entry.preset)].push(entry);
  return CATEGORY_ORDER.map((key) => ({
    key,
    label: translate(CATEGORY_LABEL_KEYS[key]),
    items: buckets[key].sort((a, b) => a.preset.name.localeCompare(b.preset.name)),
  }));
}
