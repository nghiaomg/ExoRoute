import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { comboApi, providerApi, statisticsApi } from '../../src/lib/api';
import { resolveConfirm } from '../../src/lib/dashboard-ui';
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
} as unknown as GatewayCombo;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('combo card actions', () => {
  test('copy ID copies the alias and duplicate opens the duplicate flow', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const createCombo = vi.spyOn(comboApi, 'createCombo').mockResolvedValue({} as never);
    vi.spyOn(comboApi, 'combos').mockResolvedValue([combo]);
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(null);

    render(DashboardCombosPage, {
      props: {
        tr,
        locale: 'en',
        onNavigate: () => {},
        onConnectionChange: () => {},
        onProviderCountChange: () => {},
      } as never,
    });

    const copyButton = await screen.findByRole('button', { name: 'Copy combo ID ernie' });
    const duplicateButton = await screen.findByRole('button', { name: 'Duplicate combo ernie' });
    expect(copyButton).not.toBe(duplicateButton);

    await fireEvent.click(copyButton);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ernie'));
    expect(createCombo).not.toHaveBeenCalled();

    await fireEvent.click(duplicateButton);
    // Duplicating asks for confirmation first; approve it like a user would.
    resolveConfirm(true);
    await waitFor(() => expect(createCombo).toHaveBeenCalled());
  });
});