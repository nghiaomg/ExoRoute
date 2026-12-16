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
    // Escape: never let the native default close bypass onClose/veto rules.
    event.preventDefault();
    requestClose();
  }

  // Every close path (Escape, backdrop, [data-close-modal], the close button)
  // funnels through requestClose() so onClose is called exactly once and a
  // dirty form can veto the close uniformly.
  function closeDialogElement(): void {
    const dialog = dialogEl;
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      dialog.close();
      return;
    }
    // Test/jsdom fallback: keep the same close event contract without
    // pretending the native dialog removed its own [open] attribute.
    handleClose();
  }

  function requestClose(): boolean {
    if (preventClose) return false;
    const verdict = onClose() as unknown;
    if (verdict === false) return false;
    if (dialogEl?.open) closeDialogElement();
    return true;
  }

  function handleClose(): void {
    noteDialogClosed();
    open = false;
  }

  function handleDialogClick(event: MouseEvent): void {
    if (event.target === dialogEl) {
      // Backdrop clicks target the <dialog> element itself.
      event.stopPropagation();
      requestClose();
      return;
    }
    const target = event.target as HTMLElement | null;
    const closer = target?.closest('[data-close-modal]');
    if (closer && dialogEl?.contains(closer)) {
      // Own the delegated close here so standalone dialogs and the shell both
      // run the same veto path and never close the dialog twice.
      event.stopPropagation();
      requestClose();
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
          <Button class="modal-close" type="button" data-close-modal aria-label={closeLabel}>×</Button>
        {/if}
      </div>
      {@render children?.()}
    </div>
  </dialog>
{/if}
