import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ProviderCreateDialog from '../../src/features/providers/ProviderCreateDialog.svelte';
import { providerApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

afterEach(() => vi.restoreAllMocks());

function renderModal() {
  return render(ProviderCreateDialog, { props: { open: true, presets: [], tr, onSaved: vi.fn(), onClose: () => {} } });
}

describe('custom provider modal scale', () => {
  test('compact secondary actions and close button use the shared scale', () => {
    renderModal();
    const addKey = screen.getByRole('button', { name: 'Add another key' });
    const addHeader = screen.getByRole('button', { name: 'Add header' });
    const closeButton = screen.getByRole('button', { name: 'Close dialog' });

    expect(addKey.className).toContain('provider-create-secondary-action');
    expect(addHeader.className).toContain('provider-create-secondary-action');
    expect(addKey.className).toContain('secondary-button');
    expect(addHeader.className).toContain('secondary-button');
    expect(closeButton).toBeTruthy();

    const componentSource = readFileSync(resolve(process.cwd(), 'src/features/providers/ProviderCreateDialog.svelte'), 'utf8');
    expect(componentSource).not.toContain('!important');
    expect(componentSource).toContain('provider-create-secondary-action');
    expect(componentSource).toContain('font-size: var(--text-sm)');
    expect(componentSource).toContain('height: var(--control-height-compact)');
    expect(componentSource).toContain('padding: 0 12px');
    expect(componentSource).toContain('height: 36px');

    const modalCss = readFileSync(resolve(process.cwd(), 'src/styles/modals-and-quota.css'), 'utf8');
    expect(modalCss).toContain('.provider-create-dialog .modal-close');
    expect(modalCss).toContain('width: var(--control-height-compact)');
    expect(modalCss).toContain('height: var(--control-height-compact)');
    expect(modalCss).toContain('border: 1px solid var(--line)');
    expect(modalCss).toContain('outline: 2px solid var(--focus-ring)');
  });

  test('inputs and select use the compact 13px / 36px scale', () => {
    renderModal();
    expect(screen.getByPlaceholderText('e.g. OpenAI compatible')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Preferred protocol' })).toBeTruthy();

    const componentSource = readFileSync(resolve(process.cwd(), 'src/features/providers/ProviderCreateDialog.svelte'), 'utf8');
    expect(componentSource).toContain('font-size: var(--text-sm)');
    expect(componentSource).toContain('height: 36px');
    expect(componentSource).toContain('border-radius: var(--radius-md, 8px)');
  });

  test('form submission still creates the provider', async () => {
    const onSaved = vi.fn();
    const create = vi.spyOn(providerApi, 'createProvider').mockResolvedValue({ ok: true, id: 'custom-1', key_tests: [] });
    render(ProviderCreateDialog, { props: { open: true, presets: [], tr, onSaved, onClose: () => {} } });

    await fireEvent.input(screen.getByPlaceholderText('e.g. OpenAI compatible'), { target: { value: 'Custom provider' } });
    await fireEvent.input(screen.getByPlaceholderText('https://api.example.com/v1'), { target: { value: 'https://api.example.com/v1' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add provider' }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSaved).toHaveBeenCalledWith('custom-1', 'generic');
  });
});
