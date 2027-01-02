import { fireEvent, render, screen, waitFor, within } from '../support/ui-testing-library';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DashboardProvidersPage from '../../../src/features/providers/DashboardProvidersPage';
import ProviderPresetSetupDialog from '../../../src/features/providers/dialogs/ProviderPresetSetupDialog';
import { providerApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { Provider, ProviderPreset } from '../../../src/lib/types';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
const capabilities = {
  api_keys: true, oauth_accounts: false, local_usage_meter: false, local_quota_tracking: false,
  model_discovery: true, usage_limits: false, api_key_usage: false, api_key_usage_status: 'unsupported' as const,
  api_key_auth_assist: false, model_catalog_authoritative: false, event_stream_response: false, auth_panel: null,
};
const openAiPreset: ProviderPreset = {
  id: 'openai', adapter_id: 'openai', name: 'OpenAI', description: '', category: 'cloud_api', labels: [],
  default_base_url: 'https://api.openai.com/v1', default_logo_url: null, default_model_prefix: 'openai',
  default_auth_type: 'bearer', supported_auth_types: ['bearer'], default_preferred_protocol: 'chat_completions',
  default_supported_protocols: ['chat_completions', 'responses'], protocol_selectable: true, capabilities,
};
const vertexPreset: ProviderPreset = {
  ...openAiPreset, id: 'vertex_ai', adapter_id: 'vertex_ai', name: 'Google Vertex AI', default_base_url: null,
  default_model_prefix: 'vtx', default_auth_type: 'vertex_service_account', supported_auth_types: ['vertex_service_account'],
  default_preferred_protocol: 'google_generate_content', default_supported_protocols: ['google_generate_content'], protocol_selectable: false,
};
function provider(preset: ProviderPreset, id: string, baseUrl: string): Provider {
  return { id, adapter_id: preset.adapter_id, capabilities: preset.capabilities, name: preset.name, base_url: baseUrl,
    enabled: true, auth_type: preset.default_auth_type, api_key_count: 0, model_count: 0,
    preferred_protocol: preset.default_preferred_protocol, supported_protocols: preset.default_supported_protocols };
}
function renderPage(onNavigate = vi.fn()): void {
  render(DashboardProvidersPage, { props: { tr, locale: 'en', onConnectionChange: () => {}, onProviderCountChange: () => {}, onNavigate } });
}
afterEach(() => {
  vi.restoreAllMocks();
  window.history.pushState(null, '', '/providers');
});
describe('provider preset onboarding', () => {
  test('default-endpoint preset creates then opens detail', async () => {
    const createdProvider = provider(openAiPreset, 'openai', 'https://api.openai.com/v1');
    let providersCall = 0;
    vi.spyOn(providerApi, 'providers').mockImplementation(async () => (++providersCall === 1 ? [] : [createdProvider]));
    vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([openAiPreset]);
    const createProvider = vi.spyOn(providerApi, 'createProvider').mockResolvedValue({ ok: true, id: 'openai', key_tests: [] });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const onNavigate = vi.fn();
    renderPage(onNavigate);
    await fireEvent.click((await screen.findAllByRole('button', { name: 'Details' }))[0]);
    expect(screen.queryByRole('button', { name: 'Add provider' })).toBeNull();
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('provider-detail:openai'));
    expect(createProvider).toHaveBeenCalledWith(expect.objectContaining({ adapter_id: 'openai', base_url: 'https://api.openai.com/v1', api_keys: [] }));
  });
  test('pausing a preset first saves it in a disabled state', async () => {
    const pausedProvider = { ...provider(openAiPreset, 'openai', 'https://api.openai.com/v1'), enabled: false };
    const providers = vi.spyOn(providerApi, 'providers').mockResolvedValueOnce([]).mockResolvedValue([pausedProvider]);
    vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([openAiPreset]);
    const createProvider = vi.spyOn(providerApi, 'createProvider').mockResolvedValue({ ok: true, id: 'openai', key_tests: [] });
    const onNavigate = vi.fn();
    renderPage(onNavigate);
    await fireEvent.click((await screen.findAllByRole('button', { name: 'Pause' }))[0]);
    await screen.findAllByRole('button', { name: 'Enable' });
    expect(providers).toHaveBeenCalledTimes(2);
    expect(createProvider).toHaveBeenCalledWith(expect.objectContaining({ adapter_id: 'openai', enabled: false }));
    expect(onNavigate).not.toHaveBeenCalled();
  });
  test('endpoint-less preset opens the setup dialog without creating a provider', async () => {
    const existingProvider = provider(openAiPreset, 'openai', 'https://api.openai.com/v1');
    vi.spyOn(providerApi, 'providers').mockResolvedValue([existingProvider]);
    vi.spyOn(providerApi, 'providerPresets').mockResolvedValue([openAiPreset, vertexPreset]);
    const createProvider = vi.spyOn(providerApi, 'createProvider');
    renderPage();
    await fireEvent.click(await screen.findByRole('button', { name: 'Browse catalog' }));
    const presetName = (await screen.findAllByText('Google Vertex AI')).find((element) => element.closest('article'));
    const card = presetName?.closest('article') as HTMLElement;
    expect(card).toBeTruthy();
    expect((within(card).getByRole('button', { name: 'Test' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(within(card).getByRole('button', { name: 'Details' }));
    const dialog = document.querySelector('dialog[open]') as HTMLDialogElement;
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Google Vertex AI' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save provider' })).toBeTruthy();
    expect(createProvider).not.toHaveBeenCalled();
  });
  test('Vertex setup requires a service-account key and preserves auth protocol', async () => {
    const endpoint = 'https://us-central1-aiplatform.googleapis.com/v1/projects/demo';
    const createProvider = vi.spyOn(providerApi, 'createProvider').mockResolvedValue({ ok: true, id: 'vertex_ai', key_tests: [] });
    const onCreated = vi.fn();
    render(ProviderPresetSetupDialog, { props: { getOpen: () => true, getPreset: () => vertexPreset, tr, onClose: vi.fn(), onCreated } });
    expect(screen.getByRole('heading', { name: 'Google Vertex AI' })).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save provider' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const serviceAccountKey = screen.getByLabelText(/Service account key/) as HTMLInputElement;
    expect(serviceAccountKey.required).toBe(true);

    await fireEvent.input(screen.getByLabelText('Base URL'), { target: { value: endpoint } });
    expect(save.disabled).toBe(true);
    await fireEvent.click(save);
    expect(createProvider).not.toHaveBeenCalled();

    await fireEvent.input(serviceAccountKey, { target: { value: 'test-service-account' } });
    expect(save.disabled).toBe(false);
    await fireEvent.click(save);
    await waitFor(() => expect(createProvider).toHaveBeenCalledOnce());
    expect(createProvider).toHaveBeenCalledWith(expect.objectContaining({ adapter_id: 'vertex_ai', base_url: endpoint, auth_type: 'vertex_service_account', api_keys: ['test-service-account'], preferred_protocol: 'google_generate_content' }));
    expect(onCreated).toHaveBeenCalledWith('vertex_ai');
  });
});
