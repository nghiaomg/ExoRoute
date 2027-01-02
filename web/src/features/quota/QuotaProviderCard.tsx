import { For, Show, createSignal, onCleanup } from 'solid-js';
import { AlertTriangle, Check, ChevronDown, Copy } from 'lucide-solid';
import { buttonClass } from '../../components/ui/button-classes';
import { copyText } from '../../lib/browser/clipboard';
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

const CARD = 'grid min-w-0 grid-cols-[minmax(0,1fr)] rounded-[var(--radius)] border border-rule bg-surface p-0';
const ICON_TILE = 'grid size-8 flex-[0_0_32px] place-items-center overflow-hidden rounded-[8px] border border-rule bg-surface-2 text-[12px] font-bold text-ink';
const PROVIDER_TITLE = 'm-0 text-[14px] font-[650] leading-[1.25] text-ink [overflow-wrap:anywhere]';
const PROVIDER_URL = 'mt-[3px] overflow-hidden text-ellipsis whitespace-nowrap text-micro text-muted';
const SUMMARY = 'flex flex-wrap items-center gap-x-2 gap-y-[5px] px-3 pb-3 text-micro text-muted [overflow-wrap:anywhere] [&_strong]:font-semibold [&_strong]:text-ink';
const TOGGLE = 'flex min-h-[38px] cursor-pointer items-center justify-between gap-2 rounded-b-[var(--radius)] border-x-0 border-t border-b-0 border-rule bg-surface-2 px-3 py-1.5 text-start text-[12px] font-semibold text-ink hover:bg-hover aria-expanded:rounded-none aria-expanded:[&_svg]:rotate-180 focus-visible:-outline-offset-[3px]';
const ACCOUNT_HEAD = 'grid min-w-0 gap-[5px]';
const ACCOUNT_NAME_ROW = 'flex min-w-0 items-center justify-between gap-1.5';
const ACCOUNT_NAME = 'min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[12px] font-[650]';
const ROW_ICON = 'inline-grid size-[30px] flex-none cursor-pointer place-items-center rounded-control border border-rule bg-surface p-0 text-muted hover:bg-hover hover:text-ink';
const ACCOUNT_SUMMARY = 'm-0 text-micro text-muted [overflow-wrap:anywhere]';
const ERROR_BOX = 'mx-3 mb-3 grid justify-items-start gap-1.5 rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg p-2.5 text-[12px] leading-[1.45] text-fail';
const NO_DATA = 'mx-3 mb-3 text-micro text-muted';
const DETAIL_BUTTON = `${buttonClass('default', 'sm')} justify-self-start whitespace-normal`;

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
    <article class={CARD} id={`quota-card-${props.view.provider.id}`}>
      <div class="quota-card-head">
        <div class="quota-provider flex min-w-0 flex-1 items-center gap-2">
          <span class={ICON_TILE} aria-hidden="true">
            <Show when={logo()} fallback={props.view.provider.name.slice(0, 2).toUpperCase()}>
              {(source) => <img class="size-full object-contain" src={source()} alt="" loading="lazy" referrerpolicy="no-referrer" />}
            </Show>
          </span>
          <div class="min-w-0">
            <h3 class={PROVIDER_TITLE} title={props.view.provider.name}>{props.view.provider.name}</h3>
            <div class={PROVIDER_URL} title={props.view.provider.base_url}>{props.view.provider.base_url}</div>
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

      <Show when={props.view.error}>
        <div class={ERROR_BOX} role="alert">
          <p class="m-0 font-semibold">{props.tr('Could not load usage for this provider.')}</p>
          <p class="m-0 break-words opacity-90">{props.view.error}</p>
          <button class={buttonClass('default', 'sm')} type="button" onClick={() => void props.store.load()}>{props.tr('Retry')}</button>
        </div>
      </Show>
      <Show when={!props.view.error && !props.view.hasData}>
        <p class={NO_DATA}>{props.tr('No quota data reported yet')}</p>
      </Show>

      <div class={SUMMARY}>
        <Show when={worst()}>{(quota) => <strong>{quota().label}</strong>}</Show>
        <Show when={props.view.plan}>
          <span>{props.tr('{plan} plan', { plan: props.view.plan })}</span>
        </Show>
        <Show when={props.view.attentionCount > 0}>
          <div class="quota-attention-banner ms-auto" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{props.view.attentionCount} {props.tr('Needs attention')}</span>
          </div>
        </Show>
      </div>

      <Show when={props.view.accounts.length > 1 && !searchMatchedAccount()}>
        <button
          class={TOGGLE}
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
                <div class={ACCOUNT_HEAD}>
                  <div class={ACCOUNT_NAME_ROW}>
                    <strong class={ACCOUNT_NAME} title={account().name}>
                      {props.store.displayAccountName(account().name || props.tr('key'))}
                    </strong>
                    <Show when={account().name}>
                      <button
                        class={ROW_ICON}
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
                  <p class={ACCOUNT_SUMMARY}>{props.store.accountSummary(accountView)}</p>
                </Show>
                <For each={Object.entries(account().local_meter?.windows ?? {})}>{([windowName, data]) => (
                  <p class={ACCOUNT_SUMMARY}>
                    {windowName} · {props.tr('{count} requests', { count: data.requests })} · {props.tr('{count} tokens', { count: formatCount(data.input_tokens + data.output_tokens, props.locale) })}
                  </p>
                )}</For>
                <button class={DETAIL_BUTTON} type="button" onClick={() => props.store.openDetail(props.view, accountView)}>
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
