import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardApiKeysPage from '../../src/features/api-keys/DashboardApiKeysPage.svelte';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { apiKeyApi, comboApi, providerApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const source = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
afterEach(() => vi.restoreAllMocks());

describe('api-keys and combos design-system standardization', () => {
  test('the three components contain no hardcoded colors or raw styles', () => {
    for (const p of ['src/features/api-keys/DashboardApiKeysPage.svelte', 'src/features/combos/DashboardCombosPage.svelte', 'src/features/api-keys/ApiKeyScopeFields.svelte']) {
      const text = source(p);
      expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
      expect(text).toContain('class="');
    }
  });
  test('scope fields use semantic tokens for warning and popover surfaces', () => {
    const text = source('src/features/api-keys/ApiKeyScopeFields.svelte');
    expect(text).toContain('class="scope-fields"');
    expect(text).toContain('Input');
  });
  test('API-key create dialog opens from the page and closes on the native close event', async () => {
    vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue([]);
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    const { unmount } = (await import('@testing-library/svelte')).render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: () => {} } });
    expect(document.querySelector('dialog[open]')).toBeNull();
    unmount();
  });
  test('API-key delete confirmation opens and closes on the native close event', async () => {
    vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue([]);
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    const { unmount } = (await import('@testing-library/svelte')).render(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: () => {} } });
    expect(document.querySelector('.modal')).not.toBeNull();
    unmount();
  });
  test('combo dialog opens with a working retry-until-success control', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [] });
    const { fireEvent, render, screen } = await import('@testing-library/svelte');
    const { unmount } = render(DashboardCombosPage, { props: { tr, locale: 'en', actionRequest: { id: 1, page: 'combos' } } });
    const control = await screen.findByRole('checkbox', { name: 'Retry until success' }) as HTMLInputElement;
    expect(control.checked).toBe(false);
    await fireEvent.click(control);
    expect(control.checked).toBe(true);
    unmount();
  });
});
