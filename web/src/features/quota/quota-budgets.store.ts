import { createMutable } from 'solid-js/store';
import { apiKeyApi, microsToUsd, usdToMicros } from '../../lib/api/endpoints/api-keys';
import { quotaApi } from '../../lib/api';
import type { Translate } from '../../lib/format';
import type { GatewayApiKey, ProviderUsageAccount } from '../../lib/types';
import { showDashboardErrorToast, showDashboardToast } from '../../lib/ui/dashboard-ui';

export type BudgetWindow = '5h' | '7d' | '30d';
export const BUDGET_WINDOWS: readonly BudgetWindow[] = ['5h', '7d', '30d'];

const WINDOW_FIELD = { '5h': 'five_hour_usd', '7d': 'seven_day_usd', '30d': 'thirty_day_usd' } as const;

/** Empty clears a budget; anything but a positive amount is rejected. */
export function parseBudget(value: string): number | null | undefined {
  if (!value.trim()) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : undefined;
}

export function createQuotaBudgetsStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    keys: [] as GatewayApiKey[],
    nextCursor: null as string | null,
    loading: false,
    loaded: false,
    errorMessage: '',
    saving: false,
  });

  async function load(cursor: string | null = null): Promise<void> {
    if (state.loading) return;
    state.loading = true;
    state.errorMessage = '';
    try {
      const page = await apiKeyApi.apiKeys({ cursor });
      state.keys = cursor ? [...state.keys, ...page.api_keys] : page.api_keys;
      state.nextCursor = page.next_cursor ?? null;
      state.loaded = true;
    } catch (error) {
      state.errorMessage = error instanceof Error ? error.message : translate('Could not load budgets.');
    } finally {
      state.loading = false;
    }
  }

  async function save(operation: () => Promise<void>): Promise<void> {
    if (state.saving) return;
    state.saving = true;
    try {
      await operation();
      showDashboardToast(translate('Budget saved'));
    } catch (error) {
      showDashboardErrorToast(error instanceof Error ? error.message : translate('Could not save the budget.'));
    } finally {
      state.saving = false;
    }
  }

  async function saveKeyBudget(id: string, value: string): Promise<void> {
    if (parseBudget(value) === undefined) {
      showDashboardErrorToast(translate('Enter a positive amount or leave it empty.'));
      return;
    }
    await save(async () => {
      const micros = usdToMicros(value);
      await apiKeyApi.updateApiKey(id, { max_cost_micro_usd: micros });
      state.keys = state.keys.map((key) => (key.id === id ? { ...key, max_cost_micro_usd: micros } : key));
    });
  }

  async function saveProviderBudget(providerId: string, account: ProviderUsageAccount, values: Record<BudgetWindow, string>): Promise<void> {
    const keyId = account.key_id;
    if (!keyId) return;
    const budget: Parameters<typeof quotaApi.updateProviderUsageBudget>[2] = {};
    for (const window of BUDGET_WINDOWS) {
      const parsed = parseBudget(values[window]);
      if (parsed === undefined) {
        showDashboardErrorToast(translate('Enter a positive amount or leave it empty.'));
        return;
      }
      budget[WINDOW_FIELD[window]] = parsed;
    }
    await save(async () => {
      const result = await quotaApi.updateProviderUsageBudget(providerId, keyId, budget);
      if (account.local_meter) account.local_meter.budget_usd = result.budget_usd;
    });
  }

  return { state, load, saveKeyBudget, saveProviderBudget, microsToUsd };
}
