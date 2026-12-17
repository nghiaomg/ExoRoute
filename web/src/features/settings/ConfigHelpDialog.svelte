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
    <div class="config-help-modal">
      <div class="config-help-desc-box">
        <p>{tr(help.descKey)}</p>
      </div>

      <div class="config-help-violation-box">
        <div class="violation-header">
          <span class="violation-badge">{help.httpStatus}</span>
          <code class="violation-code">{help.errorCode}</code>
        </div>
        <div class="violation-body">
          <strong class="violation-label">{tr('Violation:')}</strong>
          <span class="violation-text">{tr(help.violationKey)}</span>
        </div>
      </div>

      <div class="config-help-meta-row">
        <div class="meta-item">
          <span class="meta-label">{tr('Default:')}</span>
          <strong class="meta-val">{help.defaultVal}</strong>
        </div>
        <div class="meta-item">
          <span class="meta-label">{tr('Allowed range:')}</span>
          <strong class="meta-val">{help.safeRange}</strong>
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

