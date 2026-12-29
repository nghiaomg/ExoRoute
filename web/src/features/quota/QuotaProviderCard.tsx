import { For, Show, createSignal, onCleanup } from 'solid-js';
import { AlertTriangle, Check, ChevronDown, Copy } from 'lucide-solid';
import { copyText } from '../../lib/clipboard';
import { formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { AccountQuotaView, ProviderQuotaView, QuotaStore } from './quota.store';
import QuotaMeterSolid from './QuotaMeter';

interface Props {
  view: ProviderQuotaView;
  store: QuotaStore;
  tr: Translate;
  locale: Locale;
}

export default function QuotaProviderCardSolid(props: Props) {
  const logo = () => props.store.providerCardLogo(props.view.provider);
  const worst = () => props.store.worstQuota(props.view);
  const remaining = () => props.view.maxUsed === null ? null : props.store.remainingPercent(props.view.maxUsed);
  const remainingValue = () => remaining() ?? 0;
  const accountsId = () => `quota-accounts-${props.view.provider.id}`;
  const accounts = () => props.store.accountsForSearch(props.view);
  const searchMatchedAccount = () => accounts() !== props.view.accountViews;
  const expanded = () => searchMatchedAccount() || props.view.expanded || props.view.accounts.length <= 1;
  const [copiedId, setCopiedId] = createSignal('');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => { if (copyTimer) clearTimeout(copyTimer); });

  async function copyAccountName(name: string, keyId: string): Promise<void> {
    if (!(await copyText(name))) return;
    setCopiedId(keyId);
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setCopiedId(''), 2000);
  }

  function accountTone(account: AccountQuotaView): string {
    const tone = props.store.accountStatusTone(account.account.status);
    return tone === 'ok' ? 'badge--ok' : tone === 'warn' ? 'badge--warn' : tone === 'bad' ? 'badge--fail' : 'badge--off';
  }

  return (
    <article class="card quota-card" id={`quota-card-${props.view.provider.id}`}>
      <div class="quota-card-head">
        <div class="quota-provider">
          <span class="icon-tile" aria-hidden="true">
            <Show when={logo()} fallback={props.view.provider.name.slice(0, 2).toUpperCase()}>
              {(source) => <img src={source()} alt="" loading="lazy" referrerpolicy="no-referrer" />}
            </Show>
          </span>
          <div class="quota-provider-copy">
            <h3 title={props.view.provider.name}>{props.view.provider.name}</h3>
            <div class="quota-provider-url" title={props.view.provider.base_url}>{props.view.provider.base_url}</div>
          </div>
        </div>
        <Show when={remaining() !== null}>
          <span
            class="quota-ring"
            role="progressbar"
            aria-label={props.tr('{percent}% remaining', { percent: remainingValue() })}
            aria-valuenow={remainingValue()}
            aria-valuemin="0"
            aria-valuemax="100"
            style={props.store.remainingRingStyle(remainingValue())}
          >
            <span>{remainingValue()}%</span>
          </span>
        </Show>
      </div>

      <div class="quota-card-summary">
        <Show when={worst()}>{(quota) => <strong>{quota().label}</strong>}</Show>
        <Show when={props.view.plan}>
          <span>{props.tr('{plan} plan', { plan: props.view.plan })}</span>
        </Show>
        <Show when={props.view.attentionCount > 0}>
          <div class="quota-attention-banner" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{props.view.attentionCount} {props.tr('Needs attention')}</span>
          </div>
        </Show>
      </div>

      <Show when={props.view.accounts.length > 1 && !searchMatchedAccount()}>
        <button
          class="quota-accounts-toggle"
          type="button"
          aria-expanded={expanded()}
          aria-controls={accountsId()}
          onClick={() => props.store.toggleExpanded(props.view)}
        >
          <span>{props.tr('{count} accounts', { count: props.view.accounts.length })}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </Show>

      <div class="quota-accounts" id={accountsId()} hidden={!expanded()}>
        <Show when={expanded()}>
          <For each={accounts()}>{(accountView) => {
            const account = () => accountView.account;
            const tone = () => accountTone(accountView);
            return (
              <div class="account-row" data-account-key-id={account().key_id}>
                <div class="account-head">
                  <div class="account-name-row">
                    <strong class="account-name" title={account().name}>
                      {props.store.displayAccountName(account().name || props.tr('key'))}
                    </strong>
                    <Show when={account().name}>
                      <button
                        class="row-icon"
                        type="button"
                        aria-label={`${props.tr('Copy')}: ${account().name}`}
                        title={`${props.tr('Copy')}: ${account().name}`}
                        onClick={() => void copyAccountName(account().name, account().key_id)}
                      >
                        <Show when={copiedId() === account().key_id} fallback={<Copy size={14} aria-hidden="true" />}>
                          <Check size={14} aria-hidden="true" />
                        </Show>
                      </button>
                    </Show>
                  </div>
                  <div class="account-badges">
                    <span
                      class={`badge ${tone()}`}
                      title={props.store.checkedLabel(account()) ?? props.store.accountStatusLabel(account().status)}
                    >
                      {props.store.accountStatusLabel(account().status)}
                    </span>
                    <Show when={accountView.needsAttention}>
                      <span class="quota-attention-banner">
                        <AlertTriangle size={13} aria-hidden="true" />
                        {props.tr('Needs attention')}
                      </span>
                    </Show>
                  </div>
                </div>
                <For each={accountView.quotas.slice(0, 3)}>{(quota) => (
                  <QuotaMeterSolid quota={quota} store={props.store} tr={props.tr} />
                )}</For>
                <Show when={!accountView.quotas.length}>
                  <p class="quota-account-summary">{props.store.accountSummary(accountView)}</p>
                </Show>
                <For each={Object.entries(account().local_meter?.windows ?? {})}>{([windowName, data]) => (
                  <p class="quota-account-summary">
                    {windowName} · {props.tr('{count} requests', { count: data.requests })} · {props.tr('{count} tokens', { count: formatCount(data.input_tokens + data.output_tokens, props.locale) })}
                  </p>
                )}</For>
                <button class="btn btn--sm quota-detail-button" type="button" onClick={() => props.store.openDetail(props.view, accountView)}>
                  {props.tr('View details')}
                </button>
              </div>
            );
          }}</For>
        </Show>
      </div>
    </article>
  );
}
