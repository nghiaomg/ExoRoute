<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from './Button.svelte';
  import { noteDialogClosed, noteDialogOpened } from '../../lib/dashboard-ui';

  /** Presentation variant: standard centered card, wide card, or right-anchored drawer. */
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
    /** Block close gestures (Escape/backdrop) while a save is in flight. */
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

  /* The dialog is mounted only while `open` (lazyMount/unmountOnExit parity),
     so the effect only has to open it after the element exists. Closing in
     the other direction happens through the native `close` event below, which
     keeps `open` two-way synced; unmounting covers the parent-driven path. */
  $effect(() => {
    if (open && dialogEl && !dialogEl.open) {
      dialogEl.showModal();
      noteDialogOpened();
    }
  });

  function handleCancel(event: Event): void {
    // Escape key: the native path is blocked for preventClose dialogs; the
    // shell's window-level Escape handler skips [data-prevent-close] dialogs.
    // When not preventClose the parent's onClose arbitrates: returning
    // false vetoes the close so Escape matches Cancel/backdrop exactly.
    if (preventClose || !handleCloseRequest()) {
      event.preventDefault();
    }
  }

  // Every close path (Escape, backdrop, [data-close-modal] from the shell,
  // the close button) funnels through `onClose` first. A dirty form can
  // veto the close there (`return false`) so Cancel, X, Escape and backdrop
  // all behave identically instead of the shell closing unconditionally.
  function handleCloseRequest(): boolean {
    const verdict = onClose() as unknown;
    return verdict !== false;
  }

  function handleClose(): void {
    noteDialogClosed();
    // Fires for Escape (when allowed), the [data-close-modal] button handled
    // by the shell's delegated click handler, and backdrop clicks below.
    // Parent-driven closes unmount the dialog instead and skip this handler.
    // The native dialog already closed here; `onClose` above is consulted
    // synchronously by the click/cancel guards below so a vetoed close
    // never reaches this point.
    open = false;
    onClose();
  }

  function handleDialogClick(event: MouseEvent): void {
    // Backdrop clicks target the <dialog> element itself. stopPropagation
    // keeps the shell's delegated dialog click (which closes unconditionally)
    // from bypassing preventClose.
    if (event.target !== dialogEl) return;
    event.stopPropagation();
    if (!preventClose && handleCloseRequest()) {
      dialogEl?.close();
    }
  }

  function handleCloseButtonClick(event: MouseEvent): void {
    // The shell closes [data-close-modal] clicks unconditionally; intercept
    // here so a dirty veto applies to Cancel/X exactly as to Escape.
    if (!handleCloseRequest()) {
      event.stopPropagation();
      event.preventDefault();
    }
  }
</script>

{#if open}
  <dialog
    class="modal {wide ? 'modal-wide' : ''} {drawer ? 'modal-drawer' : ''}"
    data-drawer={drawer || undefined}
    {role}
    aria-labelledby={ariaLabelledBy}
    bind:this={dialogEl}
    data-prevent-close={preventClose || undefined}
    onclick={handleDialogClick}
    oncancel={handleCancel}
    onkeydowncapture={(event) => { if (event.key === 'Escape' && !handleCloseRequest()) event.preventDefault(); }}
    onclose={handleClose}
  >
    <div class="modal-card {wide ? 'wide-modal' : ''} {drawer ? 'drawer-card' : ''} {className}">
      <div class="modal-heading">
        <div>
          {#if kicker}
            <span class="modal-kicker">{kicker}</span>
          {/if}
          <h2 class="modal-title" id={ariaLabelledBy}>{title}</h2>
        </div>
        {#if !preventClose}
          <Button class="modal-close" type="button" data-close-modal aria-label={closeLabel} onclick={handleCloseButtonClick}>×</Button>
        {/if}
      </div>
      {@render children?.()}
    </div>
  </dialog>
{/if}
