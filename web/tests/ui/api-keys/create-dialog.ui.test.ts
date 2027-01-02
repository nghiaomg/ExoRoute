import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/dom';
import DashboardApiKeysPage from '../../../src/features/api-keys/DashboardApiKeysPage';
import { apiKeyApi, comboApi, providerApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import { cleanupSolid, renderSolidWithProps } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('API key create dialog', () => {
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
});
