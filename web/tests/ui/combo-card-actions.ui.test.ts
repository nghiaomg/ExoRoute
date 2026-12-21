import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { comboApi, requestApi, statisticsApi } from '../../src/lib/api';
import type { GatewayCombo } from '../../src/lib/types';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const combo: GatewayCombo = {
  id: 'combo-1',
  name: 'ernie',
  strategy: 'priority',
  enabled: true,
  accepted_protocols: ['chat_completions'],
  retry_until_success: false,
  targets: [],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('combo card actions', () => {
  test('copies the alias from details and duplicates from the card', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const createCombo = vi.spyOn(comboApi, 'createCombo').mockResolvedValue({ ok: true, id: 'ernie-copy', combo_id: 'ernie-copy' });
    vi.spyOn(comboApi, 'combos').mockResolvedValue([combo]);
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [], page_size: 6 });
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(null);

    render(DashboardCombosPage, {
      props: {
        tr,
        locale: 'en',
        onNavigate: () => {},
        onConnectionChange: () => {},
      },
    });

    await fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Copy combo ID ernie' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ernie'));
    expect(createCombo).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
    await fireEvent.click(screen.getByRole('button', { name: 'Duplicate combo ernie' }));
    await waitFor(() => expect(createCombo).toHaveBeenCalledWith(expect.objectContaining({ name: 'ernie-copy', enabled: false })));
  });
});
