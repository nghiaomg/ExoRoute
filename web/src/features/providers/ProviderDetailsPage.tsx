import { createMemo, createSignal, For, Show } from 'solid-js';
import { providerApi } from '../../lib/api';
import { formatCompactTokenTotal, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../lib/types';
import ProviderDetailHeaderSolid from './ProviderDetailHeader';
import ProviderHealthCardSolid, { type ProviderHealthStateSolid } from './ProviderHealthCard';
import ProviderKeyManagerDialogSolid from './ProviderKeyManagerDialog';
import ProviderDeleteConfirmDialogSolid from './ProviderDeleteConfirmDialog';
import CodexOAuthPanelSolid from './CodexOAuthPanel';
import CommandCodeAuthAssistPanelSolid from './CommandCodeAuthAssistPanel';
import ProviderConfigDialogSolid from './ProviderConfigDialog';
import ProviderKeysCardSolid from './ProviderKeysCard';
import ProviderModelCatalogSolid from './ProviderModelCatalog';
import ProviderModelRoutingSolid from './ProviderModelRouting';
import DeviceCodeOAuthPanelSolid from './DeviceCodeOAuthPanel';
import '../../styles/dialog.css';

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
  overview: 'Overview', accounts: 'Account', keys: 'API keys', models: 'Models', routing: 'Routing', test: 'Test model', settings: 'Settings',
} as const;
type DetailTab = keyof typeof tabLabels;
const panelClass = 'min-w-0 rounded-[10px] border border-[var(--rule)] bg-surface p-5';
const kvRow = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-b border-[var(--rule)] py-2 last:border-b-0';

export default function ProviderDetailsPageSolid(props: ProviderDetailsPageSolidProps) {
  const [activeTab, setActiveTab] = createSignal<DetailTab>('overview');
  const [keysDialogOpen, setKeysDialogOpen] = createSignal(false);
  const [configDialogOpen, setConfigDialogOpen] = createSignal(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = createSignal(false);
  const [keysRefresh, setKeysRefresh] = createSignal(0);
  const provider = () => props.provider;
  const isOAuthProvider = createMemo(() => provider().capabilities?.oauth_accounts === true);
  const supportsKeys = createMemo(() => provider().capabilities?.api_keys ?? !isOAuthProvider());
  const isFreebuff = createMemo(() => provider().id === 'freebuff' || provider().adapter_id === 'freebuff');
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
  const tabClass = (tab: DetailTab) => 'h-9 cursor-pointer border-0 border-b-2 bg-transparent px-3 text-[13px] transition-colors ' +
    (activeTab() === tab ? 'border-b-[3px] border-accent bg-accent-tint font-semibold text-ink' : 'border-transparent text-muted hover:text-ink');
  const providerKeysProps = (credentialType?: 'oauth' | 'api_key') => ({
    provider: provider(), tr: props.tr, locale: props.locale, credentialType, refreshToken: keysRefresh(),
    onProviderChanged: refreshProvider,
    ...(credentialType === 'oauth' ? {} : { onAddKey: () => setKeysDialogOpen(true) }),
  });

  return (
    <div class="grid min-w-0 max-w-full gap-[18px]">
      <Show when={isFreebuff()}><div class="rounded-xl border border-warn/35 bg-warn/10 p-4" role="alert"><strong class="text-sm font-semibold">{props.tr('Account Ban Risk Warning')}</strong><p class="mt-1 text-[13px] leading-normal text-muted">{props.tr('Using Freebuff with a CodeBuff auth token carries a high risk of upstream account suspension or ban. Session rejections (such as HTTP 409) often indicate provider restrictions. We strongly recommend using secondary or disposable accounts.')}</p></div></Show>

      <dl class="grid gap-px overflow-hidden rounded-[10px] border border-[var(--rule)] bg-line sm:grid-cols-2 xl:grid-cols-4">
        <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{props.tr('Requests')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats() ? formatCount(stats()!.requests, props.locale) : '—'}</dd><p class="mt-1.5 text-[13px] text-muted">{formatCount(provider().api_key_count ?? 0, props.locale)} {props.tr(credentialLabel())}</p></div>
        <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{props.tr('Token volume')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats() ? formatCompactTokenTotal(stats()!.input_tokens + stats()!.output_tokens, props.locale) : '—'}</dd><p class="mt-1.5 text-[13px] text-muted">{provider().model_count ?? 0} {props.tr('Models')}</p></div>
        <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{props.tr('Average latency')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats() ? formatCount(Math.round(stats()!.average_latency_ms), props.locale) : '—'}<small class="ml-0.5 text-[15px] font-medium text-muted">ms</small></dd><p class="mt-1.5 text-[13px] text-muted">{provider().model_prefix ?? '—'}</p></div>
        <div class="min-w-0 bg-surface px-5 py-[18px]"><dt class="text-[13px] text-muted">{props.tr('Error rate')}</dt><dd class="mt-1.5 text-[26px] font-semibold tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]">{stats() ? `${Math.max(0, Math.round((100 - stats()!.success_rate) * 10) / 10)}%` : '—'}</dd><p class="mt-1.5 text-[13px] text-muted">{stats() ? formatCount(stats()!.requests - stats()!.successes, props.locale) : '—'} {props.tr('Failed')}</p></div>
      </dl>

      <div class="flex max-w-full flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)]"><div class="flex flex-wrap gap-1" role="tablist" aria-label={props.tr('Provider details')}>
        <For each={tabs()}>{(tab) => <button class={tabClass(tab)} type="button" role="tab" id={`tab-${tab}`} aria-selected={activeTab() === tab} onClick={() => setActiveTab(tab)}>{props.tr(tabLabels[tab])}</button>}</For>
      </div></div>

      <div class="min-w-0 max-w-full pt-5" role="tabpanel" aria-labelledby={`tab-${activeTab()}`}>
        <Show when={activeTab() === 'overview'}>
          <div class="grid items-start gap-4 xl:grid-cols-2">
            <section class={panelClass} aria-label={props.tr('Connection info')}>
              <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{props.tr('Connection info')}</h2><p class="mt-0.5 text-[13px] text-muted">{props.tr('Base URL')}</p></div></div>
              <dl class="grid">
                <div class={kvRow}><dt class="text-xs text-muted">{props.tr('Base URL')}</dt><dd class="m-0 text-right font-mono text-[13px] [overflow-wrap:anywhere]">{provider().base_url}</dd></div>
                <div class={kvRow}><dt class="text-xs text-muted">{props.tr('Protocol')}</dt><dd class="m-0 text-right text-[13px]">{provider().preferred_protocol}</dd></div>
                <div class={kvRow}><dt class="text-xs text-muted">{props.tr('Model prefix')}</dt><dd class="m-0 text-right font-mono text-[13px]">{provider().model_prefix ?? '—'}</dd></div>
                <div class={kvRow}><dt class="text-xs text-muted">{props.tr('Auth')}</dt><dd class="m-0 text-right text-[13px]">{props.tr(isOAuthProvider() ? (supportsKeys() ? 'OAuth + API key' : 'OAuth 2.0') : provider().auth_type)}</dd></div>
                <div class={kvRow}><dt class="text-xs text-muted">{props.tr('Created')}</dt><dd class="m-0 text-right text-[13px]">{(provider() as Provider & { created_at?: string }).created_at ?? '—'}</dd></div>
              </dl>
              <Show when={!isOAuthProvider()}><div class="mt-4 overflow-auto rounded-[9px] border border-[var(--rule)] bg-surface-sunken p-3"><pre class="m-0 whitespace-pre-wrap font-mono text-[11.5px] leading-[1.55] text-muted">{`curl ${provider().base_url}/chat/completions
  -H "Authorization: Bearer <key>"
  -H "Content-Type: application/json"`}</pre></div></Show>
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
        <Show when={activeTab() === 'models'}><div class={panelClass}><ProviderModelCatalogSolid provider={provider()} open={true} tr={props.tr} onProviderChanged={refreshProvider} /></div></Show>
        <Show when={activeTab() === 'routing'}><div class={panelClass}><ProviderModelRoutingSolid provider={provider()} tr={props.tr} /></div></Show>
        <Show when={activeTab() === 'test'}><div class={panelClass}><h2 class="text-base font-semibold">{props.tr('Test model')}</h2><p class="mt-2 text-xs leading-normal text-muted">{props.tr('No requests recorded yet')}</p></div></Show>
        <Show when={activeTab() === 'settings'}>
          <section class={panelClass}>
            <div class="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 class="text-base font-semibold">{props.tr('Provider settings')}</h2></div></div>
            <dl class="grid"><div class={kvRow}><dt class="text-xs text-muted">{props.tr('Base URL')}</dt><dd class="m-0 text-right font-mono text-[13px] [overflow-wrap:anywhere]">{provider().base_url}</dd></div><div class={kvRow}><dt class="text-xs text-muted">{props.tr('Model prefix')}</dt><dd class="m-0 text-right font-mono text-[13px]">{provider().model_prefix ?? '—'}</dd></div></dl>
            <button class="btn btn--solid mt-4" type="button" onClick={() => setConfigDialogOpen(true)}>{props.tr('Provider settings')}</button>
          </section>
        </Show>
      </div>

      <ProviderDetailHeaderSolid provider={provider()} tr={props.tr} locale={props.locale} combos={props.combos} stats={stats()} onBack={props.onBack} onToggle={async (enabled) => { await providerApi.updateProvider(provider().id, { enabled }); props.onProviderUpdated({ ...provider(), enabled }); props.onProviderChanged(); }} onEdit={() => setConfigDialogOpen(true)} onManageKeys={() => setKeysDialogOpen(true)} onManageAccounts={() => setActiveTab('accounts')} onDelete={() => setDeleteDialogOpen(true)} onNavigateToCombo={props.onNavigateToCombo} />
      <ProviderConfigDialogSolid getOpen={() => configDialogOpen()} getProvider={provider} tr={props.tr} onClose={() => setConfigDialogOpen(false)} onProviderUpdated={props.onProviderUpdated} />
      <ProviderKeyManagerDialogSolid getOpen={() => keysDialogOpen()} getProvider={provider} tr={props.tr} onClose={() => setKeysDialogOpen(false)} onProviderChanged={refreshProvider} />
      <ProviderDeleteConfirmDialogSolid getOpen={() => deleteDialogOpen()} getProvider={provider} tr={props.tr} onClose={() => setDeleteDialogOpen(false)} onDeleted={props.onBack} />
    </div>
  );
}
