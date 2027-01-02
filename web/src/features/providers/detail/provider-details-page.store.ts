import { createMemo, createSignal } from 'solid-js';
import { providerApi } from '../../../lib/api';
import { type Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../../lib/types';
import { type ProviderHealthStateSolid } from './ProviderHealthCard';
import '../../../styles/dialog.css';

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

export const tabLabels = {
  overview: 'Overview', accounts: 'Account', keys: 'API keys', models: 'Models', settings: 'Settings',
} as const;

type DetailTab = keyof typeof tabLabels;

export function createProviderDetailsPageStore(props: ProviderDetailsPageSolidProps) {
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
  const toggleEnabled = async (enabled: boolean): Promise<void> => {
    await providerApi.updateProvider(provider().id, { enabled });
    props.onProviderUpdated({ ...provider(), enabled });
    props.onProviderChanged();
  };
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

  return {
    activeTab,
    setActiveTab,
    keysDialogOpen,
    setKeysDialogOpen,
    configDialogOpen,
    setConfigDialogOpen,
    deleteDialogOpen,
    setDeleteDialogOpen,
    provider,
    isOAuthProvider,
    supportsKeys,
    stats,
    isDeviceCodeAuthPanel,
    isCodexAuthPanel,
    isCommandCodeAuthAssist,
    credentialLabel,
    toggleEnabled,
    refreshProvider,
    tabs,
    tabClass,
    providerKeysProps,
  };
}
