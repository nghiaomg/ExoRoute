

import { formatCount, formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { providerLogo } from '../../lib/provider-logo';
import type { Provider, ProviderUsageAccount, ProviderUsageQuota } from '../../lib/types';
import type { AccountQuotaView, ProviderQuotaView } from './quota.store.svelte';

export function createQuotaPresenter(translate: Translate, locale: Locale) {
  function hasFreshQuotaData(view: ProviderQuotaView): boolean {
    return view.hasData
      && !view.usageIncomplete
      && view.accounts.length > 0
      && view.accounts.every((account) => account.status === 'fresh');
  }

  function isLocal(provider: Provider): boolean {
    const id = `${provider.adapter_id} ${provider.name} ${provider.base_url}`.toLowerCase();
    return id.includes('ollama') || id.includes('lmstudio') || id.includes('lm studio') || id.includes('local')
      || /^https?:\/\/(127\.|localhost|0\.0\.0\.0|\[::1\])/.test(provider.base_url);
  }

  
  function exposesUsage(provider: Provider): boolean {
    const caps = provider.capabilities;
    return !!caps && (caps.usage_limits || caps.api_key_usage || caps.local_usage_meter === true);
  }

  function providerIcon(provider: Provider): string {
    const id = `${provider.adapter_id} ${provider.name}`.toLowerCase();
    if (id.includes('anthropic') || id.includes('claude')) return 'i-link';
    if (id.includes('google') || id.includes('gemini')) return 'i-zap';
    if (id.includes('openrouter')) return 'i-layers';
    if (isLocal(provider)) return 'i-cpu';
    return 'i-zap';
  }

  function providerCardLogo(provider: Provider): string | null {
    return providerLogo(provider.logo_url, provider.adapter_id, provider.id, provider.name);
  }

  function displayAccountName(name: string): string {
    const trimmed = name.trim();
    if (trimmed.length <= 28) return trimmed;
    const at = trimmed.lastIndexOf('@');
    if (at > 0) return `${trimmed.slice(0, 12)}…${trimmed.slice(at)}`;
    return `${trimmed.slice(0, 28)}…`;
  }

  function remainingRingStyle(remaining: number): string {
    const safe = Math.round(Math.min(100, Math.max(0, remaining)));
    const color = safe <= 20 ? 'var(--fail)' : safe <= 50 ? 'var(--warn)' : 'var(--ok)';
    return `--quota-remaining: ${safe}%; --quota-ring: ${color}`;
  }

  function remainingPercent(usedPercent: number): number {
    return Math.round(Math.min(100, Math.max(0, 100 - usedPercent)));
  }

  function quotaTone(usedPercent: number): 'ok' | 'warn' | 'bad' {
    const remaining = 100 - usedPercent;
    if (remaining < 20) return 'bad';
    if (remaining <= 50) return 'warn';
    return 'ok';
  }

  function quotaBarStyle(usedPercent: number): string {
    const remaining = Math.min(100, Math.max(0, 100 - usedPercent));
    const tone = quotaTone(usedPercent);
    const [from, to] = tone === 'ok'
      ? ['var(--mint)', 'var(--db-success)']
      : tone === 'warn'
        ? ['var(--accent)', 'var(--db-accent-glow, var(--accent))']
        : ['var(--db-danger)', 'var(--db-danger)'];
    const track = tone === 'bad'
      ? 'color-mix(in srgb, var(--db-danger) 14%, var(--surface-sunken))'
      : 'var(--surface-sunken)';
    return `background: linear-gradient(to right, ${from} 0, ${to} ${remaining}%, ${track} ${remaining}% 100%)`;
  }

  function quotaValue(quota: ProviderUsageQuota): string {
    if (quota.uncapped) return quota.used_amount != null ? `${formatAmount(quota.used_amount, quota.unit)} ${translate('used')}` : translate('uncapped');
    if (quota.used_amount != null && quota.limit_amount != null) {
      const remaining = Math.max(0, quota.limit_amount - quota.used_amount);
      return `${formatAmount(remaining, quota.unit)} / ${formatAmount(quota.limit_amount, quota.unit)} ${translate('remaining')}`;
    }
    return translate('{percent}% remaining', { percent: remainingPercent(quota.used_percent) });
  }

  function formatAmount(value: number, unit?: string | null): string {
    const formatted = value >= 1000 ? formatCount(Math.round(value), locale) : value.toLocaleString(locale, { maximumFractionDigits: 1 });
    return `${formatted} ${unit?.trim() || translate('credits')}`;
  }

  function resetLabel(quota: ProviderUsageQuota): string | null {
    if (!quota.reset_at) return null;
    const diffSec = quota.reset_at - Date.now() / 1000;
    if (diffSec <= 0) return translate('reset due');
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    if (h > 24) return translate('resets in {days}d', { days: Math.floor(h / 24) });
    if (h > 0) return translate('resets in {h}h {m}m', { h, m });
    return translate('resets in {m}m', { m });
  }

  function statusClass(view: ProviderQuotaView): string {
    if (!view.hasData || !hasFreshQuotaData(view)) return 'pending';
    return { ok: 'progress', warn: 'complete', bad: 'error' }[quotaTone(view.maxUsed ?? 0)];
  }

  function accountQuotas(account: ProviderUsageAccount): ProviderUsageQuota[] {
    return account.snapshot?.quotas ?? account.provider_quota?.snapshot?.quotas ?? [];
  }

  function accountNeedsAttention(account: ProviderUsageAccount, maxUsed: number | null): boolean {
    return account.status === 'reauth_required'
      || account.status === 'unavailable'
      || account.status === 'unknown'
      || account.status === 'stale'
      || (maxUsed !== null && maxUsed >= 80);
  }

  function toAccountViews(accounts: ProviderUsageAccount[]): AccountQuotaView[] {
    const mapped = accounts.map((account) => {
      const quotas = accountQuotas(account);
      const maxUsed = quotas.length ? Math.max(...quotas.map((q) => q.used_percent)) : null;
      return { account, quotas, maxUsed, needsAttention: accountNeedsAttention(account, maxUsed) };
    });

    return mapped.sort((a, b) => {
      if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1;
      if ((b.maxUsed ?? -1) !== (a.maxUsed ?? -1)) return (b.maxUsed ?? -1) - (a.maxUsed ?? -1);
      return a.account.name.localeCompare(b.account.name);
    });
  }

  function accountStatusLabel(status: ProviderUsageAccount['status']): string {
    switch (status) {
      case 'fresh': return translate('Fresh');
      case 'stale': return translate('Stale');
      case 'partial': return translate('Partial');
      case 'unavailable': return translate('Unavailable');
      case 'reauth_required': return translate('Reauth required');
      case 'disabled': return translate('Disabled');
      default: return translate('Unknown');
    }
  }

  function accountStatusTone(status: ProviderUsageAccount['status']): 'ok' | 'warn' | 'bad' | 'muted' {
    if (status === 'fresh') return 'ok';
    if (status === 'stale' || status === 'partial') return 'warn';
    if (status === 'reauth_required' || status === 'unavailable') return 'bad';
    return 'muted';
  }

  function checkedLabel(account: ProviderUsageAccount): string | null {
    if (!account.fetched_at_ms) return null;
    return translate('Last checked {time}', { time: formatDate(new Date(account.fetched_at_ms).toISOString(), locale) });
  }

  function accountSummary(view: AccountQuotaView): string {
    if (view.quotas.length) {
      const worst = view.quotas.reduce((best, q) => (q.used_percent > best.used_percent ? q : best), view.quotas[0]);
      return `${worst.label} · ${remainingPercent(worst.used_percent)}% ${translate('remaining')}`;
    }
    if (view.account.status === 'reauth_required') return translate('Reauth required');
    if (view.account.message) return view.account.message;
    return translate('No quota data for this key');
  }
  return { hasFreshQuotaData, isLocal, exposesUsage, providerIcon, providerCardLogo, displayAccountName, remainingRingStyle, remainingPercent, quotaTone, quotaBarStyle, quotaValue, formatAmount, resetLabel, statusClass, accountQuotas, accountNeedsAttention, toAccountViews, accountStatusLabel, accountStatusTone, checkedLabel, accountSummary };
}
