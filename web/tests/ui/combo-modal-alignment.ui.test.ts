import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardCombosPage from '../../src/features/combos/DashboardCombosPage.svelte';
import { comboApi, statisticsApi } from '../../src/lib/api';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) =>
  key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

function renderPage(): void {
  render(DashboardCombosPage, {
    props: {
      tr,
      locale: 'en',
      onNavigate: () => {},
      onConnectionChange: () => {},
      onProviderCountChange: () => {},
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('combo modal alignment and footer', () => {
  test('strategy select and served alias input sit on one baseline', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('unavailable'));
    renderPage();
    await fireEvent.click(await screen.findByRole('button', { name: 'New combo' }));
    expect(await screen.findByRole('heading', { name: 'New combo' })).toBeTruthy();

    const strategy = await screen.findByLabelText('Routing strategy');
    const alias = await screen.findByLabelText('Served model alias');
    // A brand-new combo derives its alias from the name until saved, so the
    // field stays editable; the hint below explains the derivation.
    expect((alias as HTMLInputElement).disabled).toBe(false);
    expect(strategy).toBeTruthy();
    expect(alias).toBeTruthy();

    // Both columns start at the top of the grid instead of centring on the
    // taller helper copy under the strategy select.
    expect(strategy.closest('.combo-config-grid')).toBeTruthy();
    expect(strategy.closest('.field')?.classList.contains('combo-config-col')).toBe(true);
    expect(alias.closest('.field')?.classList.contains('combo-config-col')).toBe(true);
    // The alias hint lives under the alias field, not as a stray sentence.
    assertHintPlacement(alias);
  });

  test('footer actions remain reachable in a scrollable body', async () => {
    vi.spyOn(comboApi, 'combos').mockResolvedValue([]);
    vi.spyOn(comboApi, 'comboProviderOptions').mockResolvedValue({ providers: [], next_cursor: null });
    vi.spyOn(statisticsApi, 'statistics').mockRejectedValue(new Error('unavailable'));
    renderPage();
    await fireEvent.click(await screen.findByRole('button', { name: 'New combo' }));
    await screen.findByRole('heading', { name: 'New combo' });

    const dialog = document.querySelector('dialog.modal') as HTMLElement | null;
    const body = document.querySelector('.combo-editor-body');
    const footer = document.querySelector('.combo-editor-footer');
    expect(dialog).toBeTruthy();
    expect(body).toBeTruthy();
    expect(footer).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Save combo/ })).toBeTruthy();

    // The dialog clips its own overflow; the body owns the vertical scroll.
    const styles = readFileSync(resolve(process.cwd(), 'src/styles/combo-editor.css'), 'utf8');
    expect(styles).toContain('max-height: calc(100dvh - 48px)');
    expect(styles).toContain('overflow-y: auto');
    expect(styles).toContain('border-top: 1px solid var(--line)');
  });

});

function assertHintPlacement(alias: HTMLElement): void {
  const field = alias.closest('.field');
  expect(field).toBeTruthy();
  const hint = field?.querySelector('small');
  expect(hint?.textContent).toContain('model alias clients request');
}

async function waitForHeading(): Promise<void> {
  await waitFor(() => expect(document.querySelector('dialog.modal')).toBeTruthy());
}
