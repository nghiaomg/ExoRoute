import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { ArrowUpRight, Copy, Info, KeyRound, PlugZap, Settings, Trash2, Users } from 'lucide-solid';
import { modelTestApi, providerApi } from '../../lib/api';
import { copyText } from '../../lib/clipboard';
import { localizedError } from '../../lib/errors';
import { formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { labelAuthType, labelProtocol } from '../../lib/labels';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../lib/types';
import ProviderAvatarSolid from './ProviderAvatarSolid';

export interface ProviderDetailHeaderSolidProps {
  provider: Provider;
  tr: Translate;
  locale: Locale;
  combos: GatewayCombo[];
  stats: ProviderBreakdown | null;
  onBack: () => void;
  onToggle: (enabled: boolean) => Promise<void>;
  onEdit: () => void;
  onManageKeys: () => void;
  onManageAccounts?: () => void;
  onDelete: () => void;
  onNavigateToCombo: (id: string) => void;
}

const actionClass = 'inline-flex min-h-[30px] items-center justify-center gap-1 rounded-lg border border-[var(--rule)] bg-surface px-2 text-xs leading-tight text-ink transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50';

function protocolTone(value?: string | null): string {
  const protocol = (value ?? '').toLowerCase();
  if (protocol.includes('messages') || protocol.includes('anthropic')) return 'border-fail/30 bg-fail/10 text-fail';
  if (protocol.includes('responses')) return 'border-ok/30 bg-ok/10 text-ok';
  return 'border-accent/25 bg-accent-tint text-accent';
}

export default function ProviderDetailHeaderSolid(props: ProviderDetailHeaderSolidProps) {
  const [testing, setTesting] = createSignal(false);
  const [toggling, setToggling] = createSignal(false);
  const [copiedUrl, setCopiedUrl] = createSignal(false);
  const [testResult, setTestResult] = createSignal<'ok' | 'fail' | null>(null);
  const [testDetail, setTestDetail] = createSignal('');
  const isOAuth = createMemo(() => props.provider.capabilities?.oauth_accounts === true);
  const authLabel = createMemo(() => isOAuth()
    ? props.tr(props.provider.capabilities?.api_keys ? 'OAuth + API key' : 'OAuth 2.0')
    : labelAuthType(props.provider.auth_type || 'none', props.tr));
  const prefix = createMemo(() => props.provider.model_prefix || props.provider.id);
  const dependentCombos = createMemo(() => props.combos.filter((combo) => combo.targets.some((target) => target.provider_id === props.provider.id)));
  const successRate = createMemo(() => props.stats ? `${Math.round(props.stats.success_rate * 10) / 10}%` : '—');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => { if (copyTimer) clearTimeout(copyTimer); });

  async function copyBaseUrl(): Promise<void> {
    if (!(await copyText(props.provider.base_url))) return;
    setCopiedUrl(true);
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setCopiedUrl(false), 2000);
  }

  async function testConnection(): Promise<void> {
    if (testing() || toggling()) return;
    setTesting(true);
    setTestResult(null);
    setTestDetail('');
    try {
      const catalog = await providerApi.providerModels(props.provider.id, { limit: 1 });
      const model = catalog.models[0];
      if (!model) {
        setTestResult('fail');
        setTestDetail(props.tr('No saved models for this provider. Import a list or add a model ID manually.'));
        return;
      }
      const response = await modelTestApi.testModels([{ provider_id: props.provider.id, model }]);
      const result = response.results[0];
      setTestResult(result?.test_passed ? 'ok' : 'fail');
      setTestDetail(result
        ? `${props.tr(result.test_passed ? 'Test passed' : 'Test failed')} · ${result.latency_ms} ms${result.message ? ` · ${result.message}` : ''}`
        : props.tr('No test result was returned for this model.'));
    } catch (error) {
      setTestResult('fail');
      setTestDetail(localizedError(error, 'Connection failed', props.tr));
    } finally {
      setTesting(false);
    }
  }

  async function toggleEnabled(): Promise<void> {
    if (toggling() || testing()) return;
    setToggling(true);
    try { await props.onToggle(!props.provider.enabled); } finally { setToggling(false); }
  }

  return (
    <>
      <nav class="mb-2 flex items-center gap-[7px] text-xs text-muted" aria-label={props.tr('Providers')}>
        <button class="cursor-pointer border-0 bg-transparent p-0 text-xs text-inherit underline-offset-[3px] hover:underline" type="button" onClick={props.onBack}>{props.tr('Providers')}</button>
        <span aria-hidden="true">/</span><strong class="font-medium text-ink" aria-current="page">{props.provider.name}</strong>
      </nav>
      <header class="grid min-w-0 gap-3 rounded-[14px] border border-[var(--rule)] bg-surface p-4 sm:p-5">
        <div class="flex min-w-0 items-start gap-3 max-[560px]:flex-col">
          <ProviderAvatarSolid name={props.provider.name} logoUrl={props.provider.logo_url} adapterId={props.provider.adapter_id} providerId={props.provider.id} size="header" />
          <div class="grid min-w-0 flex-1 gap-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="m-0 text-[22px] font-bold text-ink">{props.provider.name}</h1>
              <code class="rounded-md bg-accent/10 px-1.5 py-[3px] font-mono text-xs text-accent">{props.provider.id}</code>
              <span class="inline-flex cursor-pointer items-center gap-1 text-xs text-muted" role="switch" aria-checked={props.provider.enabled} aria-label={props.tr(props.provider.enabled ? 'Enabled' : 'Disabled')}>
                <input class="pointer-events-none absolute h-0 w-0 opacity-0" type="checkbox" checked={props.provider.enabled} disabled={toggling()} aria-label={props.tr(props.provider.enabled ? 'Enabled' : 'Disabled')} onChange={() => void toggleEnabled()} />
                <span class={`inline-flex h-[17px] w-[30px] items-center rounded-full border p-0.5 transition-colors ${props.provider.enabled ? 'border-ok bg-ok/20' : 'border-[var(--rule)] bg-surface'}`} aria-hidden="true"><i class={`h-[11px] w-[11px] rounded-full transition-transform ${props.provider.enabled ? 'translate-x-[13px] bg-ok' : 'bg-muted'}`}></i></span>
                <span>{props.tr(props.provider.enabled ? 'Enabled' : 'Disabled')}</span>
              </span>
            </div>
            <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted">
              <span class="max-w-[min(520px,100%)] flex-[1_1_240px] truncate" title={props.provider.base_url}>{props.provider.base_url}</span>
              <button class="inline-grid size-[28px] place-items-center rounded-md border border-[var(--rule-strong)] bg-surface text-accent hover:bg-accent-tint" type="button" aria-label={copiedUrl() ? props.tr('URL copied') : props.tr('Copy URL')} title={copiedUrl() ? props.tr('URL copied') : props.tr('Copy URL')} onClick={() => void copyBaseUrl()}><Copy size={13} aria-hidden="true" /></button>
            </div>
            <div class="mt-2 flex flex-wrap gap-1.5">
              <span class={`rounded-md border px-2 py-[3px] text-xs ${protocolTone(props.provider.preferred_protocol)}`}>{labelProtocol(props.provider.preferred_protocol, props.tr)}</span>
              <span class="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-surface-sunken px-2 py-[3px] text-xs text-muted">{authLabel()}</span>
              <span class="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-surface-sunken px-2 py-[3px] text-xs text-muted">{props.tr('Model prefix')}: <code class="font-mono">{prefix()}</code></span>
              <Show when={props.provider.invalid_api_key_count}><span class="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-surface-sunken px-2 py-[3px] text-xs text-accent">{props.provider.invalid_api_key_count} {props.tr(isOAuth() ? 'Invalid' : 'Invalid keys')}</span></Show>
            </div>
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5 max-[720px]:[&_button]:min-h-11 max-[720px]:[&_button]:flex-1">
          <button class={actionClass} type="button" aria-label={testing() ? props.tr('Testing connection') : props.tr('Test connection')} title={testing() ? props.tr('Testing connection') : props.tr('Test connection')} disabled={testing() || toggling()} onClick={() => void testConnection()}><PlugZap size={14} aria-hidden="true" /></button>
          <button class={actionClass} type="button" aria-label={props.tr('Provider Configurations')} title={props.tr('Provider Configurations')} onClick={props.onEdit}><Settings size={14} aria-hidden="true" /></button>
          <Show when={isOAuth() && props.onManageAccounts} fallback={<Show when={props.provider.capabilities?.api_keys === true}><button class={actionClass} type="button" aria-label={props.tr('Manage keys')} title={props.tr('Manage keys')} onClick={props.onManageKeys}><KeyRound size={14} aria-hidden="true" /></button></Show>}>
            <button class={actionClass} type="button" aria-label={props.tr('Manage accounts')} title={props.tr('Manage accounts')} onClick={props.onManageAccounts}><Users size={14} aria-hidden="true" /></button>
          </Show>
          <Show when={props.provider.adapter_id === 'generic'}>
            <span class="mx-0.5 hidden w-px self-stretch bg-line min-[561px]:block" aria-hidden="true"></span>
            <button class={`${actionClass} hover:border-fail/35 hover:bg-fail/10 hover:text-fail`} type="button" aria-label={props.tr('Delete {name}', { name: props.provider.name })} title={props.tr('Delete {name}', { name: props.provider.name })} onClick={props.onDelete}><Trash2 size={14} aria-hidden="true" /></button>
          </Show>
        </div>
        <Show when={testResult()}>{(result) => <p class={`m-0 text-xs ${result() === 'ok' ? 'text-ok' : 'text-accent'}`} role="status">{result() === 'ok' ? '✓' : '✕'} {testDetail()}</p>}</Show>
        <div class="grid grid-cols-3 gap-2 border-t border-[var(--rule)] pt-2.5 max-[900px]:grid-cols-2 max-[560px]:grid-cols-1 min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)]" aria-label={props.tr('Provider telemetry')}>
          <div class="grid min-w-0 gap-[3px]"><span class="text-[11px] text-muted">{props.tr('Requests')}</span><strong class="text-[13px] tabular-nums text-ink">{props.stats ? formatCount(props.stats.requests, props.locale) : '—'}</strong></div>
          <div class="grid min-w-0 gap-[3px]"><span class="text-[11px] text-muted">{props.tr('Success rate')}</span><strong class="text-[13px] tabular-nums text-ink">{successRate()}</strong></div>
          <div class="grid min-w-0 gap-[3px]"><span class="inline-flex items-center gap-1 text-[11px] text-muted">{props.tr('Average latency')}<span class="inline-flex cursor-help text-text-dim hover:text-accent" role="img" aria-label={props.tr('Latency covers the full upstream response, including streaming time.')} title={props.tr('Latency covers the full upstream response, including streaming time.')}><Info size={12} aria-hidden="true" /></span></span><strong class="text-[13px] tabular-nums text-ink">{props.stats ? `${formatCount(Math.round(props.stats.average_latency_ms), props.locale)} ms` : '—'}</strong></div>
          <div class="grid min-w-0 gap-[3px]"><span class="text-[11px] text-muted">{props.tr('Dependent combos')}</span>
            <Show when={dependentCombos().length} fallback={<strong class="text-[11px] font-medium text-muted">{props.tr('No dependent combos')}</strong>}>
              <div class="flex flex-wrap gap-1"><For each={dependentCombos()}>{(combo) => <button class="inline-flex cursor-pointer items-center gap-[3px] rounded-full border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-accent transition-colors hover:border-accent hover:bg-accent-tint focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" type="button" aria-label={props.tr('Open dependent combo {name}', { name: combo.name })} title={props.tr('Open dependent combo {name}', { name: combo.name })} onClick={() => props.onNavigateToCombo(combo.id)}>{combo.name}<ArrowUpRight size={11} aria-hidden="true" /></button>}</For></div>
            </Show>
          </div>
        </div>
      </header>
    </>
  );
}
