<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from '../../components/ui/Dialog.svelte';
  import type { Translate } from '../../lib/format';
  import type { ConfigHelp } from './operational-settings.config';

  let {
    tr,
    help = null,
    onClose = () => {},
  }: {
    tr: Translate;
    help?: ConfigHelp | null;
    onClose?: () => void;
  } = $props();
</script>

<Dialog copy={{ title: help ? tr(help.titleKey) : '', kicker: tr('Operational configuration guide'), closeLabel: tr('Close dialog') }} 
  open={help !== null} variant='drawer'
 
 
 
  actions={{ onClose: onClose }}
>
  {#if help}
    <div class="grid gap-3">
      <div class="rounded-[9px] border border-[var(--rule)] bg-surface-sunken px-3 py-2.5 text-[12.5px] leading-normal text-ink">
        <p>{tr(help.descKey)}</p>
      </div>

      <div class="grid gap-2 rounded-[9px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-surface-sunken px-3 py-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="rounded-full bg-[var(--fail-bg)] px-1.5 py-0.5 text-[10px] text-fail">{help.httpStatus}</span>
          <code class="overflow-auto rounded-[7px] bg-surface-sunken px-2.5 py-2 font-mono text-[11.5px] leading-normal text-ink">{help.errorCode}</code>
        </div>
        <div class="flex flex-wrap gap-2 text-xs leading-normal text-muted">
          <strong class="font-semibold text-fail">{tr('Violation:')}</strong>
          <span>{tr(help.violationKey)}</span>
        </div>
      </div>

      <div class="flex flex-wrap gap-2">
        <div class="grid min-w-0 gap-0.5">
          <span class="text-[11px] uppercase tracking-[0.04em] text-muted">{tr('Default:')}</span>
          <strong class="wrap-anywhere text-[12.5px] text-ink">{help.defaultVal}</strong>
        </div>
        <div class="grid min-w-0 gap-0.5">
          <span class="text-[11px] uppercase tracking-[0.04em] text-muted">{tr('Allowed range:')}</span>
          <strong class="wrap-anywhere text-[12.5px] text-ink">{help.safeRange}</strong>
        </div>
      </div>

      <div class="modal-actions">
        <Button type="button" class="primary-button" onclick={onClose}>
          {tr('Understood')}
        </Button>
      </div>
    </div>
  {/if}
</Dialog>

