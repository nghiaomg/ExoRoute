<script lang="ts">
  import { FlaskConical, Pencil } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import { formatDate, type Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { GatewayCombo, RequestLog } from '../../lib/types';
  import type { CombosStore } from './combos.store.svelte';
  import ComboChain from './ComboChain.svelte';
  import ComboStats from './ComboStats.svelte';

  let { combo, store, tr, locale, onClose, onEdit, onTest }: { combo: GatewayCombo; store: CombosStore; tr: Translate; locale: Locale; onClose: () => void; onEdit: () => void; onTest: () => void } = $props();
  let open = $state(true);
  let requests = $state<RequestLog[] | null>(null);
  let error = $state('');
  const status = $derived(tr(combo.enabled === false ? 'Disabled' : 'Enabled'));

  $effect(() => {
    const controller = new AbortController();
    requests = null;
    error = '';
    void store.loadRecentRequests(combo, controller.signal).then((page) => {
      if (!controller.signal.aborted) requests = page.requests;
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) error = failure instanceof Error ? failure.message : tr('Could not load requests.');
    });
    return () => controller.abort();
  });
</script>

<Dialog bind:open copy={{ title: combo.name, closeLabel: tr('Close dialog') }} variant="drawer" ariaLabelledBy="combo-details-title" class="combo-detail-drawer" actions={{ onClose }}>
  <div class="combo-detail-content">
    <p class="small muted"><button class="combo-alias-copy mono" type="button" aria-label={tr('Copy combo ID {name}', { name: combo.name })} title={tr('Copy combo ID')} onclick={() => void store.copyComboId(combo)}>{combo.id}</button> · {store.strategyLabel(combo.strategy)} · {status}</p>
    <div class="row gap-6">
      <span class="badge" class:badge--ok={combo.enabled !== false}>{status}</span>
      <span class="chip chip--accent">{store.strategyLabel(combo.strategy)}</span>
      <span class="chip">{combo.targets.length} {tr('targets')}</span>
    </div>
    {#if combo.description}<p class="small muted whitespace-pre-wrap">{combo.description}</p>{/if}
    <ComboStats usage={store.comboUsage(combo)} complete={store.usageComplete} {tr} {locale} />
    <div><h3 class="field-label mb-8">{tr('Targets')}</h3><ComboChain {combo} {store} {tr} /></div>
    <div class="subtle-panel combo-dates">
      <div class="row row--between"><span>{tr('Created at')}</span><span>{combo.created_at ? formatDate(combo.created_at, locale) : '—'}</span></div>
      <div class="row row--between"><span>{tr('Updated at')}</span><span>{combo.updated_at ? formatDate(combo.updated_at, locale) : '—'}</span></div>
    </div>
    <div>
      <h3 class="field-label mb-8">{tr('Recent requests')}</h3>
      {#if error}<p class="form-error" role="alert">{error}</p>
      {:else if !requests}<p class="small muted" role="status">{tr('Loading')}</p>
      {:else if !requests.length}<p class="small muted">{tr('No requests yet')}</p>
      {:else}
        <div class="table-wrap">
          <table>
            <thead><tr><th scope="col">{tr('Time')}</th><th scope="col">{tr('Status')}</th><th scope="col">{tr('Model')}</th><th scope="col">{tr('Latency')}</th></tr></thead>
            <tbody>
              {#each requests as row, index (row.id ?? index)}
                <tr>
                  <td class="small muted">{formatDate(row.created_at, locale)}</td>
                  <td><span class="code" class:code--ok={row.status != null && row.status < 300} class:code--fail={row.status != null && row.status >= 400}>{row.status ?? '—'}</span></td>
                  <td class="mono">{row.model}</td>
                  <td>{row.duration_ms == null ? '—' : tr('{ms} ms', { ms: row.duration_ms })}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  </div>
  <div class="modal-actions combo-dialog-actions">
    <button class="btn btn--ghost btn--icon" type="button" aria-label={tr('Test')} title={tr('Test')} onclick={onTest}><FlaskConical size={16} aria-hidden="true" /></button>
    <span class="spacer"></span>
    <button class="btn" type="button" onclick={onClose}>{tr('Close')}</button>
    <button class="btn btn--solid btn--icon" type="button" aria-label={tr('Edit combo')} title={tr('Edit combo')} onclick={onEdit}><Pencil size={16} aria-hidden="true" /></button>
  </div>
</Dialog>
