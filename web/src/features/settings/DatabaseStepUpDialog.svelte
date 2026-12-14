<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { Check, LoaderCircle } from '@lucide/svelte';
  import Dialog from '../../components/ui/Dialog.svelte';
  import PasswordInput from '../../components/ui/PasswordInput.svelte';
  import { type Translate } from '../../lib/format';
  import { createStepUpStore, type AuthorizedOperation, type StepUpOperation } from './database-stepup.store.svelte';

  let {
    open,
    operation,
    tr,
    onClose,
    onAuthorized,
  }: {
    open: boolean;
    operation: StepUpOperation;
    tr: Translate;
    onClose: () => void;
    onAuthorized: (operation: AuthorizedOperation, proof: string) => Promise<void>;
  } = $props();

  const store = createStepUpStore(() => tr, { getOperation: () => operation, onClose: () => onClose(), onAuthorized: (op, proof) => onAuthorized(op, proof) });
</script>

<Dialog copy={{ title: tr('Confirm admin password'), kicker: tr(operation === 'export' ? 'Database export' : operation === 'delete-logs' ? 'Delete request logs' : 'Database import'), closeLabel: tr('Close dialog') }} 
  {open}
 
 
 
  actions={{ onClose: store.close }}
>
  <form class="modal-form" onsubmit={store.verifyPassword}>
    <p class="modal-description">{tr(operation === 'export' ? 'Enter your admin password to authorize one database export.' : operation === 'delete-logs' ? 'Enter your admin password to authorize deleting all request logs.' : 'Enter your admin password to authorize this database import.')}</p>
    <PasswordInput label={tr('Admin password')} bind:value={store.password} visibilityToggleLabel={tr('Toggle password visibility')} input={{ required: true, disabled: store.busy, autocomplete: 'current-password' }} />
    {#if store.errorMessage}<div class="form-error" role="alert">{store.errorMessage}</div>{/if}
    <div class="modal-actions">
      <Button type="button" class="secondary-button" disabled={store.busy} onclick={store.close}>{tr('Cancel')}</Button>
      <Button type="submit" class="primary-button" disabled={store.busy || !store.password}>{#if store.busy}<LoaderCircle size={14} class="spin" />{tr('Verifying password…')}{:else}<Check size={14} />{tr('Continue')}{/if}</Button>
    </div>
  </form>
</Dialog>
