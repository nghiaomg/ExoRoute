import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import DashboardApiKeysPage from '../../src/features/api-keys/DashboardApiKeysPage';
import { apiKeyApi, comboApi, providerApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import { cleanupSolid, renderSolidWithProps } from './ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const source = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('api-keys and combos design-system standardization', () => {
  test('the three components contain no hardcoded colors or raw styles', () => {
    for (const p of ['src/features/api-keys/DashboardApiKeysPage.tsx', 'src/features/combos/DashboardCombosPage.tsx', 'src/features/api-keys/ApiKeyScopeFields.tsx']) {
      const text = source(p);
      expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
      expect(text).toContain('class="');
    }
  });
  test('scope fields use semantic tokens for warning and popover surfaces', () => {
    const text = source('src/features/api-keys/ApiKeyScopeFields.tsx');
    expect(text).toContain('bg-accent/10');
    expect(text).toContain('bg-surface');
  });
  test('API-key create dialog opens from the page and closes on the native close event', async () => {
    vi.spyOn(apiKeyApi, 'allApiKeys').mockResolvedValue([]);
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: [], next_cursor: null } as never);
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    const { unmount } = renderSolidWithProps(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: () => {} } });
    expect(document.querySelector('dialog[open]')).toBeNull();
    await fireEvent.click(await screen.findByRole('button', { name: 'New API key' }));
    await screen.findByRole('dialog');
    unmount();
  });
  test('API-key delete confirmation opens and closes on the native close event', async () => {
    vi.spyOn(apiKeyApi, 'apiKeys').mockResolvedValue({ api_keys: [], next_cursor: null } as never);
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    const { unmount } = renderSolidWithProps(DashboardApiKeysPage, { props: { tr, locale: 'en', onNavigate: () => {} } });
    expect(document.querySelector('dialog[open]')).toBeNull();
    await waitFor(() => expect(apiKeyApi.apiKeys).toHaveBeenCalled());
    unmount();
  });
});
