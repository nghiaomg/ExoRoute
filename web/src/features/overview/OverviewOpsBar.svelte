<script lang="ts">
  import { copyText } from '../../lib/clipboard';
  import Button from '../../components/ui/Button.svelte';
  import Checkbox from '../../components/ui/Checkbox.svelte';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import type { Translate } from '../../lib/format';
  import { RANGES, type RangeKey } from './overview.data';
  import RangeDropdown from './RangeDropdown.svelte';

  export interface OverviewOpsState {
    endpoint: string;
    range: RangeKey;
    live: boolean;
    loading: boolean;
    updatedAt: Date | null;
  }

  export interface OverviewOpsActions {
    onRangeChange: (range: RangeKey) => void;
    onRefresh: () => void;
    onLiveChange: (live: boolean) => void;
  }

  interface Props {
    tr: Translate;
    locale: string;
    opsState: OverviewOpsState;
    actions: OverviewOpsActions;
  }
  let { tr, locale, opsState, actions }: Props = $props();

  const endpoint = $derived(opsState.endpoint);
  const range = $derived(opsState.range);
  const live = $derived(opsState.live);
  const loading = $derived(opsState.loading);
  const updatedAt = $derived(opsState.updatedAt);
  const onRangeChange = $derived(actions.onRangeChange);
  const onRefresh = $derived(actions.onRefresh);
  const onLiveChange = $derived(actions.onLiveChange);

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyEndpoint(): Promise<void> {
    try {
      if (!(await copyText(endpoint))) throw new Error('clipboard unavailable');
      copied = true;
      showDashboardToast(tr('Endpoint copied'));
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1800);
    } catch {
      showDashboardToast(tr('Clipboard unavailable'));
    }
  }
</script>

<section class="overview-ops overview-card" data-accent="blue" aria-label={tr('Gateway operations')}>
  <button type="button" class="ops-endpoint" onclick={copyEndpoint} title={endpoint} aria-label={tr('Copy endpoint')}>
    <span class="ops-endpoint-label"><i class="ops-endpoint-state" class:busy={loading} aria-hidden="true"></i>{tr('Gateway endpoint')}</span>
    <code>{endpoint}</code>
    <svg class="icon" aria-hidden="true"><use href="#i-copy" /></svg>
    <span class="ops-copied" class:show={copied}>{copied ? tr('Copied to clipboard') : ''}</span>
  </button>
  <RangeDropdown
    {tr}
    value={range}
    label={tr('Time range')}
    options={RANGES.map((o) => ({
      value: o.key,
      label: o.key === 'CUSTOM' ? tr('Custom') : o.key,
      disabled: o.apiRange === null,
      hint: o.apiRange === null ? tr('Unavailable') : undefined,
    }))}
    onChange={(value: string) => onRangeChange(value as RangeKey)}
  />
  <div class="ops-refresh">
    <Button class="icon-button" type="button" onclick={onRefresh} disabled={loading} aria-label={tr('Refresh')} title={tr('Refresh')}>
      <svg class="icon" class:animate-spin={loading} aria-hidden="true"><use href="#i-refresh" /></svg>
    </Button>
    <span class="ops-updated">
      {#if updatedAt}{tr('Last updated {time}', { time: new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(updatedAt) })}{:else}—{/if}
    </span>
  </div>
  <div class="ops-live" role="switch" aria-checked={live} aria-label={tr('Auto-refresh')}>
    <Checkbox class="ops-switch-input" checked={live} ariaLabel={tr('Auto-refresh')} onCheckedChange={(checked) => onLiveChange(checked === true)} />
    <span class="ops-switch" class:on={live} aria-hidden="true"><i></i></span>
    <span>{tr('Auto-refresh')}</span>
  </div>
</section>
