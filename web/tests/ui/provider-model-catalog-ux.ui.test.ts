import { fireEvent, render, screen } from './ui-testing-library';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import claudeLogo from '../../../assets/models/claude.svg?url';
import metaLogo from '../../../assets/models/meta.svg?url';
import ProviderModelTests from '../../src/features/providers/models/ProviderModelTests';
import { modelTestApi, providerApi } from '../../src/lib/api';
import type { Translate } from '../../src/lib/format';
import type { ModelTestTarget, Provider } from '../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const provider: Provider = {
  id: 'example', adapter_id: 'generic', name: 'Example', base_url: 'https://example.com',
  enabled: true, auth_type: 'bearer', preferred_protocol: 'chat_completions',
  supported_protocols: ['chat_completions'],
};
const models: ModelTestTarget[] = Array.from({ length: 66 }, (_, index) => ({
  provider_id: 'example',
  model: index < 5 ? `subq-savant-1.4-free-${index}` : `paid-model-${index}`,
}));

afterEach(() => vi.restoreAllMocks());

describe('saved models catalog UX', () => {
  test('the import control is a compact button in a flex heading', () => {
    const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
    const catalog = source('src/features/providers/models/ProviderModelCatalog.tsx');
    expect(catalog).toContain('const compactPrimary =');
    expect(catalog).toContain('class={compactPrimary}');
    expect(catalog).toContain('flex flex-wrap items-center justify-between gap-2');
  });

  test('cards use model family logos and fall back to model initials', () => {
    const targets = ['nvidia/llama-4', 'claude-sonnet-5', 'custom-preview'].map((model) => ({
      provider_id: provider.id, model,
    }));
    render(ProviderModelTests, { props: { provider, models: targets, tr, onDeleteModel: async () => {} } });
    expect(screen.getByText('nvidia/llama-4').closest('article')?.querySelector('img')?.getAttribute('src')).toBe(metaLogo);
    expect(screen.getByText('claude-sonnet-5').closest('article')?.querySelector('img')?.getAttribute('src')).toBe(claudeLogo);
    const custom = screen.getByText('custom-preview').closest('article');
    expect(custom?.querySelector('img')).toBeNull();
    expect(custom?.textContent).toContain('CU');
  });

  test('active filtering highlights the term, counts matches and offers clear', { timeout: 15_000 }, async () => {
    render(ProviderModelTests, { props: { provider, models, tr, onDeleteModel: async () => {} } });
    await fireEvent.input(screen.getByLabelText('Search saved models'), { target: { value: '  FREE  ' } });
    expect(screen.getByText('5 / 66 saved models')).toBeTruthy();
    expect(document.querySelectorAll('mark').length).toBeGreaterThan(0);
    const clear = screen.getByRole('button', { name: 'Clear filters' });
    await fireEvent.click(clear);
    const search = screen.getByLabelText('Search saved models') as HTMLInputElement;
    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
  });

  test('latency uses a timer icon instead of a success check', async () => {
    vi.spyOn(modelTestApi, 'testModels').mockResolvedValue({ results: [{ provider_id: 'example', model: 'subq-savant-1.4-free', test_passed: true, latency_ms: 1143, status: 200 }] });
    vi.spyOn(providerApi, 'providerModels').mockResolvedValue({ models: [], manual_models: [] });
    render(ProviderModelTests, { props: { provider, models: [{ provider_id: 'example', model: 'subq-savant-1.4-free' }], tr, onDeleteModel: async () => {} } });
    await fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    const chip = await screen.findByText('1143ms');
    const icon = chip.parentElement?.querySelector('svg');
    expect(icon).toBeTruthy();
    expect(icon?.getAttribute('class')).toContain('latency-icon');
    expect(icon?.querySelector('circle')).toBeTruthy();
    expect(icon?.querySelector('line')).toBeTruthy();
  });
});
