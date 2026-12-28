<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from './Button.svelte';
  import { noteDialogClosed, noteDialogOpened } from '../../lib/dashboard-ui';
  import '../../styles/dialog.css';
  import { modalLayer } from '../../lib/modal-layer';

  export type DialogVariant = 'standard' | 'wide' | 'drawer';

  export interface DialogActions {
    onClose?: () => void;
  }

  export interface DialogCopy {
    title: string;
    kicker?: string;
    closeLabel: string;
  }

  interface Props {
    open: boolean;
    copy: DialogCopy;
    variant?: DialogVariant;
    preventClose?: boolean;
    class?: string;
    role?: 'dialog' | 'alertdialog';
    ariaLabelledBy?: string;
    actions?: DialogActions;
    children?: Snippet;
  }

  let {
    open = $bindable(false),
    copy,
    variant = 'standard',
    preventClose = false,
    class: className = '',
    role = 'dialog',
    ariaLabelledBy = 'modal-title',
    actions = {},
    children,
  }: Props = $props();

  const title = $derived(copy.title);
  const kicker = $derived(copy.kicker ?? '');
  const closeLabel = $derived(copy.closeLabel);

  const onClose = $derived(actions.onClose ?? (() => {}));

  const wide = $derived(variant === 'wide');
  const drawer = $derived(variant === 'drawer');

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let dialogVisible = $state(open);

  $effect(() => {
    dialogVisible = open;
  });

  $effect(() => {
    if (!dialogVisible) return;
    noteDialogOpened();
    return () => noteDialogClosed();
  });

  function handleCancel(event: Event): void {
    event.preventDefault();
    requestClose();
  }

  function closeDialogElement(): void {
    const dialog = dialogEl;
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      dialog.close();
      return;
    }
    handleClose();
  }

  function requestClose(): boolean {
    if (preventClose) return false;
    const verdict = onClose() as unknown;
    if (verdict === false) return false;
    if (dialogEl?.open) closeDialogElement();
    dialogVisible = false;
    open = false;
    return true;
  }

  function handleClose(): void {
    dialogVisible = false;
    open = false;
  }

  function handleDialogClick(event: MouseEvent): void {
    if (event.target === dialogEl) {
      event.stopPropagation();
      requestClose();
      return;
    }
    const target = event.target as HTMLElement | null;
    const closer = target?.closest('[data-close-modal]');
    if (closer && dialogEl?.contains(closer)) {
      event.stopPropagation();
      requestClose();
    }
  }
</script>

{#snippet heading()}
  <div class="modal-heading {drawer ? 'drawer-header' : ''}">
    <div>
      {#if kicker}
        <span class="modal-kicker">{kicker}</span>
      {/if}
      <h2 class="modal-title" id={ariaLabelledBy}>{title}</h2>
    </div>
    {#if !preventClose}
      <Button class="modal-close" type="button" data-close-modal aria-label={closeLabel}>×</Button>
    {/if}
  </div>
{/snippet}

{#if dialogVisible}
  <dialog
    class="modal {wide ? 'modal-wide' : ''} {drawer ? 'modal--drawer' : ''} {drawer ? 'modal--drawer-overlay' : ''} max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!"
    data-drawer={drawer || undefined}
    {role}
    aria-labelledby={ariaLabelledBy}
    bind:this={dialogEl}
    data-prevent-close={preventClose || undefined}
    use:modalLayer={{ open: dialogVisible, handleDismiss: false, appendToBody: false }}
    onclick={handleDialogClick}
    oncancel={handleCancel}
    onclose={handleClose}
  >
    {#if drawer}
      <div class="modal-card drawer-card {className}">
        {@render heading()}
        <div class="drawer-body">
          {@render children?.()}
        </div>
      </div>
    {:else}
      <div class="modal-card {wide ? 'wide-modal' : ''} {className} max-[720px]:h-full max-[720px]:max-h-none max-[720px]:max-w-none max-[720px]:rounded-none">
        {@render heading()}
        {@render children?.()}
      </div>
    {/if}
  </dialog>
{/if}
