<script lang="ts">
  import Dialog from '../../components/ui/Dialog.svelte';
  import { formatCount, formatDate } from '../../lib/format';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { GatewayCombo } from '../../lib/types';
  import type { CombosStore } from './combos.store.svelte';

  let { combo, store, tr, locale, onClose, onEdit }: { combo: GatewayCombo | null; store: CombosStore; tr: Translate; locale: Locale; onClose: () => void; onEdit: (combo: GatewayCombo) => void } = $props();
  let open = $derived(combo !== null);
</script>

<Dialog bind:open copy={{ title: combo?.name ?? tr('Details'), closeLabel: tr('Close dialog') }} variant="drawer" actions={{ onClose }}>
  {#if combo}
    {@const usage = store.comboUsage(combo)}
    <div class="modal-body">
      <div class="row gap-6"><span class="badge">{tr(combo.enabled === false ? 'Disabled' : 'Enabled')}</span><span class="badge">{store.strategyLabel(combo.strategy)}</span><span class="badge">{combo.targets.length} {tr('targets')}</span></div>
      <dl class="metrics">
        <div class="metric"><dt>{tr('Requests')}</dt><dd>{usage ? formatCount(usage.requests, locale) : '—'}</dd></div>
        <div class="metric"><dt>{tr('Success rate')}</dt><dd>{usage && usage.requests ? `${Math.round(usage.success_rate)}%` : '—'}</dd></div>
        <div class="metric"><dt>{tr('Failures')}</dt><dd>{usage ? formatCount(usage.failures, locale) : '—'}</dd></div>
      </dl>
      <h3>{tr('Targets')}</h3>
      <div class="chain">{#each combo.targets as target, i (i)}<div class="chain-item"><span class="chain-index">{i + 1}</span><span class="chain-main">{store.targetLabel(target)}</span><span>P{target.priority}</span></div>{/each}</div>
      {#if combo.updated_at}<p>{tr('Updated at')}: {formatDate(combo.updated_at, locale)}</p>{/if}
    </div>
    <div class="modal-actions"><button class="btn" type="button" onclick={onClose}>{tr('Close')}</button><button class="btn btn--solid" type="button" onclick={() => onEdit(combo)}>{tr('Edit combo')}</button></div>
  {/if}
</Dialog>
