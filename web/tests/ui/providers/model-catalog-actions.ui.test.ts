import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderModelCatalogSolid from '../../../src/features/providers/models/ProviderModelCatalog';
import ProviderModelTestsSolid from '../../../src/features/providers/models/ProviderModelTests';
import { modelTestApi, providerApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { ModelTestTarget, Provider } from '../../../src/lib/types';
import { cleanupSolid, renderSolid } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const provider: Provider = {
  id: 'example', adapter_id: 'generic', name: 'Example', base_url: 'https://example.com', enabled: true, auth_type: 'bearer',
  preferred_protocol: 'chat_completions', supported_protocols: ['chat_completions'], model_prefix: 'example',
};

afterEach(() => {
  cleanupSolid();
  vi.restoreAllMocks();
});

describe('provider model catalog', () => {
  test('validates an empty manual model and saves the prefix-stripped ID', async () => {
    vi.spyOn(providerApi, 'providerModels').mockResolvedValue({ models: [], manual_models: [] });
    const addModel = vi.spyOn(providerApi, 'addManualProviderModel').mockResolvedValue({ model: 'example/qwen-max', saved: true });
    const onProviderChanged = vi.fn();
    renderSolid(ProviderModelCatalogSolid, { provider, open: true, tr, onProviderChanged });

    await screen.findByText('No models saved yet');
    fireEvent.click(screen.getByRole('button', { name: 'Save model' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Provider model ID is required.');
    expect(addModel).not.toHaveBeenCalled();
    fireEvent.input(screen.getByRole('textbox', { name: 'Model ID' }), { target: { value: 'example/qwen-max' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save model' }));
    await waitFor(() => expect(addModel).toHaveBeenCalledWith('example', 'qwen-max'));
    expect(await screen.findByText('example/qwen-max')).toBeTruthy();
    expect(onProviderChanged).toHaveBeenCalledOnce();
  });

  test('filters and highlights saved models and restores focus when clearing', async () => {
    const models: ModelTestTarget[] = Array.from({ length: 66 }, (_, index) => ({ provider_id: 'example', model: index < 5 ? `free-model-${index}` : `paid-model-${index}` }));
    renderSolid(ProviderModelTestsSolid, { provider, models, tr, onDeleteModel: async () => {} });
    fireEvent.input(screen.getByLabelText('Search saved models'), { target: { value: '  FREE  ' } });
    expect(screen.getByText('5 / 66 saved models')).toBeTruthy();
    expect(document.querySelectorAll('mark').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    const search = screen.getByLabelText('Search saved models') as HTMLInputElement;
    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
  });

  test('runs a saved model test and displays its latency result', async () => {
    vi.spyOn(modelTestApi, 'testModels').mockResolvedValue({ results: [{ provider_id: 'example', model: 'qwen-max', test_passed: true, latency_ms: 1143, status: 200 }] });
    renderSolid(ProviderModelTestsSolid, { provider, models: [{ provider_id: 'example', model: 'qwen-max' }], tr, onDeleteModel: async () => {} });
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    const chip = await screen.findByText('1143ms');
    const icon = chip.parentElement?.querySelector('svg');
    expect(icon?.getAttribute('class')).toContain('latency-icon');
    expect(icon?.querySelector('circle')).toBeTruthy();
    expect(icon?.querySelector('line')).toBeTruthy();
  });

  test('tests all selected visible models together', async () => {
    const testModels = vi.spyOn(modelTestApi, 'testModels').mockResolvedValue({ results: [
      { provider_id: 'example', model: 'qwen-max', test_passed: true, latency_ms: 1143, status: 200 },
      { provider_id: 'example', model: 'qwen-plus', test_passed: true, latency_ms: 928, status: 200 },
    ] });
    renderSolid(ProviderModelTestsSolid, { provider, models: [{ provider_id: 'example', model: 'qwen-max' }, { provider_id: 'example', model: 'qwen-plus' }], tr, onDeleteModel: async () => {} });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all visible models' }));
    fireEvent.click(screen.getByRole('button', { name: 'Test selected (2)' }));
    await waitFor(() => expect(testModels).toHaveBeenCalledWith([{ provider_id: 'example', model: 'qwen-max' }, { provider_id: 'example', model: 'qwen-plus' }]));
    expect(await screen.findByText('All model tests passed')).toBeTruthy();
  });

  test('imports models and reports removed unsupported entries', async () => {
    vi.spyOn(providerApi, 'providerModels').mockResolvedValue({ models: ['old-model', 'manual-model'], manual_models: ['manual-model'] });
    const importModels = vi.spyOn(providerApi, 'importProviderModels').mockResolvedValue({ available: true, models: ['new-model'], pruned: ['old-model'], manual_kept: 1 });
    const onProviderChanged = vi.fn();
    renderSolid(ProviderModelCatalogSolid, { provider, open: true, tr, onProviderChanged });
    await screen.findByText('old-model');
    fireEvent.click(screen.getByRole('button', { name: 'Import models' }));
    await waitFor(() => expect(importModels).toHaveBeenCalledWith('example'));
    expect(await screen.findByText('new-model')).toBeTruthy();
    expect(screen.queryByText('old-model')).toBeNull();
    expect(screen.getByText('manual-model')).toBeTruthy();
    expect(await screen.findByText('Imported 1 models. Removed 1 unsupported saved models: old-model')).toBeTruthy();
    expect(onProviderChanged).toHaveBeenCalledOnce();
  });

  test('requires a second click to delete a saved model', async () => {
    const onDeleteModel = vi.fn().mockResolvedValue(undefined);
    renderSolid(ProviderModelTestsSolid, { provider, models: [{ provider_id: 'example', model: 'qwen-max' }], tr, onDeleteModel });
    fireEvent.click(screen.getByRole('button', { name: 'Delete model “qwen-max”' }));
    fireEvent.click(screen.getByRole('button', { name: 'Click again to delete “qwen-max”' }));
    await waitFor(() => expect(onDeleteModel).toHaveBeenCalledWith('qwen-max'));
    expect(await screen.findByRole('status')).toBeTruthy();
  });
});
