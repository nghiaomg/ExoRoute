<script lang="ts">
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';
  import { confirmRequest, resolveConfirm } from '../../lib/dashboard-ui';
  import { type Translate } from '../../lib/format';

  interface Props { tr: Translate }
  let { tr }: Props = $props();
</script>

{#if $confirmRequest}
  <Dialog copy={{ title: tr('Are you absolutely sure?'), closeLabel: tr('Close dialog') }} 
    open={$confirmRequest !== null}
    role="alertdialog"
   
   
    actions={{ onClose: () => resolveConfirm(false) }}
  >
    <div class="modal-form">
      <p class="modal-description">{$confirmRequest.message}</p>
      <div class="modal-actions">
        <Button type="button" class="secondary-button" onclick={() => resolveConfirm(false)}>{$confirmRequest.cancelLabel}</Button>
        <Button type="button" class="primary-button danger" onclick={() => resolveConfirm(true)}>{$confirmRequest.confirmLabel}</Button>
      </div>
    </div>
  </Dialog>
{/if}
