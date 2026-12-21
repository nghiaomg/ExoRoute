import type { Component } from 'svelte';
import type { Translate } from '../../lib/format';
import CodexAccountsPanel from './CodexAccountsPanel.svelte';
import CodexOAuthPanel from './CodexOAuthPanel.svelte';
import CommandCodeAuthAssistPanel from './CommandCodeAuthAssistPanel.svelte';
import DeviceCodeOAuthPanel from './DeviceCodeOAuthPanel.svelte';

export interface OAuthPanelProps { providerId: string; providerAdapterId?: string; providerName?: string; open?: boolean; tr: Translate; onConnected: () => void }
export type OAuthPanelComponent = Component<OAuthPanelProps>;

export interface ProviderAuthPanels {
  oauth: OAuthPanelComponent | null;
  accounts: typeof CodexAccountsPanel | null;
  apiKey: typeof CommandCodeAuthAssistPanel | null;
}

export const KNOWN_AUTH_PANELS = [
  'openai_codex',
  'command_code',
  'cline',
  'kilocode',
  'muse',
  'qoder',
  'kiro',
] as const;
export type KnownAuthPanel = (typeof KNOWN_AUTH_PANELS)[number];

export function resolveAuthPanel(panel: string | null | undefined): ProviderAuthPanels | null {
  if (!panel) return null;
  if (!(KNOWN_AUTH_PANELS as readonly string[]).includes(panel)) return null;
  const key = panel as KnownAuthPanel;
  return Object.hasOwn(providerAuthPanelRegistry, key) ? providerAuthPanelRegistry[key] : null;
}

export const providerAuthPanelRegistry: Record<KnownAuthPanel, ProviderAuthPanels> = {
  openai_codex: {
    oauth: CodexOAuthPanel as OAuthPanelComponent,
    accounts: CodexAccountsPanel,
    apiKey: null,
  },
  command_code: {
    oauth: null,
    accounts: null,
    apiKey: CommandCodeAuthAssistPanel,
  },
  cline: {
    oauth: CodexOAuthPanel as OAuthPanelComponent,
    accounts: CodexAccountsPanel,
    apiKey: null,
  },
  kilocode: {
    oauth: DeviceCodeOAuthPanel,
    accounts: CodexAccountsPanel,
    apiKey: null,
  },
  muse: {
    oauth: DeviceCodeOAuthPanel,
    accounts: CodexAccountsPanel,
    apiKey: null,
  },
  qoder: {
    oauth: DeviceCodeOAuthPanel,
    accounts: CodexAccountsPanel,
    apiKey: null,
  },
  kiro: {
    oauth: DeviceCodeOAuthPanel,
    accounts: CodexAccountsPanel,
    apiKey: null,
  },
};
