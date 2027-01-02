import { createEffect, createSignal, For } from 'solid-js';
import { buttonClass } from '../../components/ui/button-classes';
import { formatCostMicroUsd, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { ProviderUsageAccount } from '../../lib/types';
import { BUDGET_WINDOWS, type BudgetWindow } from './quota-budgets.store';

interface Props {
  meter: NonNullable<ProviderUsageAccount['local_meter']>;
  saving: boolean;
  tr: Translate;
  locale: Locale;
  onSave: (values: Record<BudgetWindow, string>) => void;
}

const INPUT = 'h-[34px] w-full min-w-0 rounded-[8px] border border-rule bg-surface px-2.5 text-ink';

export default function ProviderBudgetForm(props: Props) {
  const [values, setValues] = createSignal<Record<BudgetWindow, string>>({ '5h': '', '7d': '', '30d': '' });
  createEffect(() => {
    const budgets = props.meter.budget_usd;
    setValues({ '5h': String(budgets?.['5h'] ?? ''), '7d': String(budgets?.['7d'] ?? ''), '30d': String(budgets?.['30d'] ?? '') });
  });

  function submit(event: Event): void {
    event.preventDefault();
    props.onSave(values());
  }

  return (
    <form class="grid gap-2" onSubmit={submit}>
      <h3 class="field-label m-0">{props.tr('Spending budgets (USD)')}</h3>
      <div class="grid gap-2 sm:grid-cols-3">
        <For each={BUDGET_WINDOWS}>{(window) => {
          const spent = () => props.meter.windows[window]?.cost_micro_usd;
          return (
            <label class="grid min-w-0 gap-1 text-[12px] text-muted">
              <span>{window}</span>
              <input class={INPUT} type="number" min="0" step="any" inputmode="decimal" placeholder={props.tr('No limit')} value={values()[window]} onInput={(event) => setValues({ ...values(), [window]: event.currentTarget.value })} />
              <span class="tabular-nums">{spent() == null ? '—' : props.tr('Spent: {amount}', { amount: formatCostMicroUsd(spent() as number, props.locale) })}</span>
            </label>
          );
        }}</For>
      </div>
      <div><button class={buttonClass('default', 'sm')} type="submit" disabled={props.saving}>{props.tr('Save budgets')}</button></div>
    </form>
  );
}
