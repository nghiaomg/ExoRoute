import { createSignal, For, Show } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { formatCostMicroUsd, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { GatewayApiKey } from '../../lib/types';

interface Props {
  keys: GatewayApiKey[];
  loading: boolean;
  loaded: boolean;
  errorMessage: string;
  hasMore: boolean;
  saving: boolean;
  tr: Translate;
  locale: Locale;
  toUsd: (micros: number | null | undefined) => string;
  onSave: (id: string, value: string) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

const INPUT = 'h-[34px] w-32 min-w-0 rounded-[8px] border border-rule bg-surface px-2.5 text-ink';

function usedPercent(key: GatewayApiKey): number | null {
  const cap = key.max_cost_micro_usd;
  return cap ? Math.min(100, Math.round(((key.spent_cost_micro_usd ?? 0) / cap) * 100)) : null;
}

export default function ApiKeyBudgetsPanel(props: Props) {
  return (
    <section class="grid min-w-0 gap-3" aria-busy={props.loading}>
      <p class="m-0 text-[12px] text-muted">{props.tr('Budgets of gateway API keys. A key is refused once its spending reaches the budget. Provider key budgets are set from a provider’s quota details.')}</p>
      <Show when={props.errorMessage}>
        <div role="alert" class="flex flex-wrap items-center gap-2 text-fail">
          <span>{props.errorMessage}</span>
          <button class={buttonClass('default', 'sm')} type="button" onClick={props.onRetry}>{props.tr('Retry')}</button>
        </div>
      </Show>
      <Show when={props.loaded && !props.keys.length}>
        <p class="m-0 text-[12px] text-muted" role="status">{props.tr('No API keys yet.')}</p>
      </Show>
      <ul class="m-0 grid list-none gap-2 p-0">
        <For each={props.keys}>{(key) => {
          const [draft, setDraft] = createSignal(props.toUsd(key.max_cost_micro_usd));
          const percent = () => usedPercent(key);
          return (
            <li class="rounded-[10px] border border-rule bg-surface p-3">
              <form class="flex flex-wrap items-center justify-between gap-3" onSubmit={(event) => { event.preventDefault(); props.onSave(key.id, draft()); }}>
                <div class="grid min-w-0 flex-1 gap-1">
                  <strong class="[overflow-wrap:anywhere]">{key.name}</strong>
                  <span class="text-[12px] tabular-nums text-muted">{props.tr('Spent: {amount}', { amount: formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, props.locale) })}{percent() === null ? '' : ` · ${percent()}%`}</span>
                  <Show when={percent() !== null}>
                    <progress class="h-1.5 w-full max-w-80" max="100" value={percent() as number} aria-label={key.name} />
                  </Show>
                </div>
                <label class="flex items-center gap-2 text-[12px] text-muted">
                  <span>USD</span>
                  <input class={INPUT} type="number" min="0" step="any" inputmode="decimal" placeholder={props.tr('No limit')} aria-label={props.tr('Budget for {name}', { name: key.name })} value={draft()} onInput={(event) => setDraft(event.currentTarget.value)} />
                </label>
                <button class={buttonClass('default', 'sm')} type="submit" disabled={props.saving}>{props.tr('Save')}</button>
              </form>
            </li>
          );
        }}</For>
      </ul>
      <Show when={props.hasMore}>
        <div><button class={buttonClass('default', 'sm')} type="button" disabled={props.loading} onClick={props.onLoadMore}>{props.tr('Load more')}</button></div>
      </Show>
    </section>
  );
}
