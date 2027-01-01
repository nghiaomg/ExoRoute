import { createMemo, createSignal, For, Show } from 'solid-js';
import { Info } from 'lucide-solid';
import { providerApi } from '../../../lib/api';
import { buttonClass } from '../../../components/ui/button-classes';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../../lib/types';
import ProviderDetailHeaderSolid from './ProviderDetailHeader';
import ProviderHealthCardSolid, { type ProviderHealthStateSolid } from './ProviderHealthCard';
import ProviderKeyManagerDialogSolid from '../keys/ProviderKeyManagerDialog';
import ProviderDeleteConfirmDialogSolid from '../dialogs/ProviderDeleteConfirmDialog';
import CodexOAuthPanelSolid from '../oauth/CodexOAuthPanel';
import CommandCodeAuthAssistPanelSolid from '../oauth/CommandCodeAuthAssistPanel';
import ProviderConfigDialogSolid from '../dialogs/ProviderConfigDialog';
import ProviderKeysCardSolid from '../keys/ProviderKeysCard';
import ProviderModelCatalogSolid from '../models/ProviderModelCatalog';
import ProviderModelRoutingSolid from '../models/ProviderModelRouting';
import ProviderOpenRouterRoutingSolid from '../models/ProviderOpenRouterRouting';
import DeviceCodeOAuthPanelSolid from '../oauth/DeviceCodeOAuthPanel';
import '../../../styles/dialog.css';
import { errorRateTone } from '../../../lib/failure-rate';

export interface ProviderDetailsPageSolidProps {
  provider: Provider;
  health: ProviderHealthStateSolid;
  combos: GatewayCombo[];
  tr: Translate;
  locale: Locale;
  onBack: () => void;
  onProviderChanged: () => void;
  onProviderUpdated: (provider: Provider) => void;
  onNavigateToCombo: (id: string) => void;
}

const tabLabels = {
  overview: 'Overview', accounts: 'Account', keys: 'API keys', models: 'Models', settings: 'Settings',
} as const;
type DetailTab = keyof typeof tabLabels;
const panelClass = 'min-w-0 rounded-[var(--radius)] border border-rule bg-surface p-5';
const sectionTitle = 'mb-2 text-base font-semibold';
const kvRow = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-rule py-2 last:border-b-0';
const kvLabel = 'text-xs text-muted';
const kvValue = 'm-0 text-right text-body';
const kpiTile = 'min-w-0 bg-surface px-5 py-4.5';
const kpiLabel = 'text-body text-muted';
const kpiValue = 'metric-value mt-1.5 tracking-[-0.02em] [overflow-wrap:anywhere]';
const kpiNote = 'mt-1.5 text-body text-muted';

export default function ProviderDetailsPageSolid(props: ProviderDetailsPageSolidProps) {
  const [activeTab, setActiveTab] = createSignal<DetailTab>('overview');
  const [keysDialogOpen, setKeysDialogOpen] = createSignal(false);
  const [configDialogOpen, setConfigDialogOpen] = createSignal(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = createSignal(false);
  const [keysRefresh, setKeysRefresh] = createSignal(0);
  const provider = () => props.provider;
  const isOAuthProvider = createMemo(() => provider().capabilities?.oauth_accounts === true);
  const supportsKeys = createMemo(() => provider().capabilities?.api_keys ?? !isOAuthProvider());
  const stats = createMemo<ProviderBreakdown | null>(() => props.health.status === 'ready' ? props.health.stats : null);
  const isDeviceCodeAuthPanel = createMemo(() => ['kilocode', 'muse', 'qoder', 'kiro'].includes(provider().capabilities?.auth_panel ?? ''));
  const isCodexAuthPanel = createMemo(() => ['openai_codex', 'cline'].includes(provider().capabilities?.auth_panel ?? ''));
  const isCommandCodeAuthAssist = createMemo(() => provider().capabilities?.auth_panel === 'command_code');
  const credentialLabel = createMemo(() => isOAuthProvider() ? (supportsKeys() ? 'Credentials' : 'Accounts') : 'API keys');
  const refreshProvider = (): void => {
    setKeysRefresh((current) => current + 1);
    props.onProviderChanged();
  };
  const tabs = createMemo(() => (Object.keys(tabLabels) as DetailTab[]).filter((tab) =>
    (tab !== 'accounts' || isOAuthProvider()) && (tab !== 'keys' || supportsKeys())));
  const tabClass = (tab: DetailTab) => 'h-9 cursor-pointer border-0 border-b-2 bg-transparent px-3 text-body transition-colors ' +
    (activeTab() === tab ? 'border-b-3 border-accent bg-accent-tint font-semibold text-ink' : 'border-transparent text-muted hover:text-ink');
  const providerKeysProps = (credentialType?: 'oauth' | 'api_key') => ({
    provider: provider(), tr: props.tr, locale: props.locale, credentialType, refreshToken: keysRefresh(),
    onProviderChanged: refreshProvider,
    ...(credentialType === 'oauth' ? {} : { onAddKey: () => setKeysDialogOpen(true) }),
  });

  return (
    <div class="grid min-w-0 max-w-full gap-4.5">

      <ProviderDetailHeaderSolid provider={provider()} tr={props.tr} locale={props.locale} combos={props.combos} stats={stats()} onBack={props.onBack} onToggle={async (enabled) => { await providerApi.updateProvider(provider().id, { enabled }); props.onProviderUpdated({ ...provider(), enabled }); props.onProviderChanged(); }} onEdit={() => setConfigDialogOpen(true)} onManageKeys={() => setKeysDialogOpen(true)} onManageAccounts={() => setActiveTab('accounts')} onDelete={() => setDeleteDialogOpen(true)} onNavigateToCombo={props.onNavigateToCombo} />

      <dl class="grid gap-px overflow-hidden rounded-[var(--radius)] border border-rule bg-line sm:grid-cols-2 xl:grid-cols-4">
        <div class={kpiTile}><dt class={kpiLabel}>{props.tr('Requests')}</dt><dd class={kpiValue}>{stats() ? formatCount(stats()!.requests, props.locale) : '—'}</dd><p class={kpiNote}>{formatCount(provider().api_key_count ?? 0, props.locale)} {props.tr(credentialLabel())}</p></div>
        <div class={kpiTile}><dt class={kpiLabel}>{props.tr('Token volume')}</dt><dd class={kpiValue}>{stats() ? formatCompactTokenTotal(stats()!.input_tokens + stats()!.output_tokens, props.locale) : '—'}</dd><p class={kpiNote}>{provider().model_count ?? 0} {props.tr('Models')}</p></div>
        <div class={kpiTile}><dt class={kpiLabel}>{props.tr('Average latency')}<span class="ml-1 inline-flex cursor-help align-middle text-text-dim hover:text-accent" role="img" aria-label={props.tr('Latency covers the full upstream response, including streaming time.')} title={props.tr('Latency covers the full upstream response, including streaming time.')}><Info size={12} aria-hidden="true" /></span></dt><dd class={kpiValue}>{stats() ? formatCount(Math.round(stats()!.average_latency_ms), props.locale) : '—'}<small class="ml-0.5 text-base font-medium text-muted">ms</small></dd><p class={kpiNote}>{stats() ? formatCount(stats()!.successes, props.locale) : '—'} {props.tr('Successful')}</p></div>
        <div class={kpiTile}><dt class={kpiLabel}>{props.tr('Error rate')}</dt><dd class={`${kpiValue} ${stats() ? ({ ok: '', warn: 'text-warn', fail: 'text-fail' })[errorRateTone(stats()!.requests - stats()!.successes, stats()!.requests)] : ''}`}>{stats() ? `${Math.max(0, Math.round((100 - stats()!.success_rate) * 10) / 10)}%` : '—'}</dd><p class={kpiNote}>{stats() ? formatCount(stats()!.requests - stats()!.successes, props.locale) : '—'} {props.tr('Failed')}</p></div>
      </dl>

      <div class="flex max-w-full flex-wrap items-center justify-between gap-3 border-b border-rule"><div class="flex flex-wrap gap-1" role="tablist" aria-label={props.tr('Provider details')}>
        <For each={tabs()}>{(tab) => <button class={tabClass(tab)} type="button" role="tab" id={`tab-${tab}`} aria-selected={activeTab() === tab} onClick={() => setActiveTab(tab)}>{props.tr(tabLabels[tab])}</button>}</For>
      </div></div>

      <div class="min-w-0 max-w-full pt-5" role="tabpanel" aria-labelledby={`tab-${activeTab()}`}>
        <Show when={activeTab() === 'overview'}>
          <div class="grid items-start gap-4 xl:grid-cols-2">
            <section class={panelClass} aria-label={props.tr('Connection info')}>
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{props.tr('Connection info')}</h2><p class="mt-0.5 text-body text-muted">{props.tr('Base URL')}</p></div></div>
              <dl class="grid">
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Base URL')}</dt><dd class={`${kvValue} font-mono [overflow-wrap:anywhere]`}>{provider().base_url}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Protocol')}</dt><dd class={kvValue}>{provider().preferred_protocol}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Model prefix')}</dt><dd class={`${kvValue} font-mono`}>{provider().model_prefix ?? '—'}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Auth')}</dt><dd class={kvValue}>{props.tr(isOAuthProvider() ? (supportsKeys() ? 'OAuth + API key' : 'OAuth 2.0') : provider().auth_type)}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Created')}</dt><dd class={kvValue}>{(provider() as Provider & { created_at?: string }).created_at ?? '—'}</dd></div>
              </dl>
              <Show when={!isOAuthProvider()}><div class="mt-4 overflow-auto rounded-[var(--radius)] border border-rule bg-surface-sunken p-3"><pre class="m-0 whitespace-pre-wrap font-mono text-caption leading-[1.55] text-muted">{`curl ${window.location.origin}/v1/chat/completions \\
  -H "Authorization: Bearer <ExoRoute API key>" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${provider().model_prefix ?? provider().id}/<model>","messages":[{"role":"user","content":"Hello"}]}'`}</pre></div></Show>
            </section>
            <ProviderHealthCardSolid health={props.health} tr={props.tr} locale={props.locale} onRetry={props.onProviderChanged} />
          </div>
        </Show>
        <Show when={activeTab() === 'accounts' && isOAuthProvider()}>
          <section class={`${panelClass} grid gap-5`}>
            <Show when={isDeviceCodeAuthPanel()} fallback={<Show when={isCodexAuthPanel()} fallback={<p class="text-sm text-muted" role="status">{props.tr('OAuth sign-in is unavailable for this adapter.')}</p>}>
              <CodexOAuthPanelSolid getProviderId={() => provider().id} getProviderAdapterId={() => provider().adapter_id} getProviderName={() => provider().name} getOpen={() => activeTab() === 'accounts'} tr={props.tr} onConnected={refreshProvider} />
            </Show>}>
              <DeviceCodeOAuthPanelSolid getProviderId={() => provider().id} getProviderAdapterId={() => provider().adapter_id} getProviderName={() => provider().name} getOpen={() => activeTab() === 'accounts'} tr={props.tr} onConnected={refreshProvider} />
            </Show>
            <ProviderKeysCardSolid {...providerKeysProps('oauth')} />
          </section>
        </Show>
        <Show when={activeTab() === 'keys' && supportsKeys()}>
          <section class={`${panelClass} grid gap-5`}>
            <Show when={isCommandCodeAuthAssist()}><CommandCodeAuthAssistPanelSolid getProviderId={() => provider().id} tr={props.tr} onConnected={props.onProviderChanged} /></Show>
            <ProviderKeysCardSolid {...providerKeysProps(isOAuthProvider() ? 'api_key' : undefined)} />
          </section>
        </Show>
        <Show when={activeTab() === 'models'}>
          <div class={`${panelClass} grid gap-5`}>
            <ProviderModelCatalogSolid provider={provider()} open={true} tr={props.tr} onProviderChanged={refreshProvider} />
            <details class="group border-t border-rule pt-4">
              <summary class="cursor-pointer text-base font-semibold">{props.tr('Per-model routing')}</summary>
              <div class="mt-4 grid gap-6"><ProviderModelRoutingSolid provider={provider()} tr={props.tr} /><ProviderOpenRouterRoutingSolid provider={provider()} tr={props.tr} /></div>
            </details>
          </div>
        </Show>
        <Show when={activeTab() === 'settings'}>
          <div class="grid gap-4">
            <section class={panelClass} aria-labelledby="settings-basic">
              <div class="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 id="settings-basic" class={sectionTitle}>{props.tr('Basic settings')}</h2><button class={buttonClass('solid', 'sm')} type="button" onClick={() => setConfigDialogOpen(true)}>{props.tr('Provider settings')}</button></div>
              <dl class="grid">
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Base URL')}</dt><dd class={`${kvValue} font-mono [overflow-wrap:anywhere]`}>{provider().base_url}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Protocol')}</dt><dd class={kvValue}>{provider().preferred_protocol}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Model prefix')}</dt><dd class={`${kvValue} font-mono`}>{provider().model_prefix ?? '—'}</dd></div>
              </dl>
            </section>
            <section class={panelClass} aria-labelledby="settings-advanced">
              <h2 id="settings-advanced" class={`${sectionTitle} mb-3`}>{props.tr('Advanced settings')}</h2>
              <dl class="grid">
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Key rotation strategy')}</dt><dd class={kvValue}>{provider().key_strategy ?? '—'}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Thinking block handling')}</dt><dd class={kvValue}>{provider().thinking_mode ?? '—'}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Egress proxy')}</dt><dd class={kvValue}>{provider().proxy_id ?? props.tr('None')}</dd></div>
                <div class={kvRow}><dt class={kvLabel}>{props.tr('Custom headers')}</dt><dd class={kvValue}>{provider().custom_headers?.length ?? 0}</dd></div>
              </dl>
            </section>
            <Show when={provider().adapter_id === 'generic'}>
              <section class="rounded-[var(--radius)] border border-fail/35 bg-surface p-5" aria-labelledby="settings-danger">
                <h2 id="settings-danger" class={`${sectionTitle} text-fail`}>{props.tr('Danger zone')}</h2>
                <p class="mt-1 text-body text-muted">{props.tr('Deleting a provider removes its keys and model routing. This cannot be undone.')}</p>
                <button class={`${buttonClass('danger', 'sm')} mt-3`} type="button" onClick={() => setDeleteDialogOpen(true)}>{props.tr('Delete {name}', { name: provider().name })}</button>
              </section>
            </Show>
          </div>
        </Show>
      </div>

      <ProviderConfigDialogSolid getOpen={() => configDialogOpen()} getProvider={provider} tr={props.tr} onClose={() => setConfigDialogOpen(false)} onProviderUpdated={props.onProviderUpdated} />
      <ProviderKeyManagerDialogSolid getOpen={() => keysDialogOpen()} getProvider={provider} tr={props.tr} onClose={() => setKeysDialogOpen(false)} onProviderChanged={refreshProvider} />
      <ProviderDeleteConfirmDialogSolid getOpen={() => deleteDialogOpen()} getProvider={provider} tr={props.tr} onClose={() => setDeleteDialogOpen(false)} onDeleted={props.onBack} />
    </div>
  );
}
