<script lang="ts">
  import type { Translate } from '../../../lib/format';

  interface NavItem { id: string; label: string }
  interface Props { open?: boolean; items: NavItem[]; activePage?: string; tr: Translate; onNavigate: (id: string) => void; onSignOut?: () => void }
  let { open = $bindable(false), items, activePage, tr, onNavigate, onSignOut }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);

  $effect(() => {
    const dialog = dialogEl;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  });

  function close(): void {
    open = false;
  }

  function choose(id: string): void {
    close();
    onNavigate(id);
  }

  function handleCancel(event: Event): void {
    event.preventDefault();
    close();
  }

  function handleClick(event: MouseEvent): void {
    if (event.target === dialogEl) close();
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={close}
  oncancel={handleCancel}
  onclick={handleClick}
  class="fixed inset-x-0 bottom-0 m-0 max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-[22px] border-0 border-t border-[var(--rule)] bg-surface p-0 text-ink shadow-[0_-18px_50px_rgba(0,0,0,0.24)] backdrop:bg-black/45 backdrop:backdrop-blur-[2px]"
  aria-label={tr('Main navigation')}
>
  <div class="flex justify-center pt-2 pb-1">
    <span class="h-1 w-10 rounded-full bg-line-strong" aria-hidden="true"></span>
  </div>
  <div class="flex items-center justify-between px-5 pb-3 pt-1">
    <strong class="text-[15px] font-semibold">{tr('Menu')}</strong>
    <button type="button" class="grid size-11 place-items-center rounded-full text-muted active:bg-[var(--hover)]" aria-label={tr('Close menu')} onclick={close}>
      <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
    </button>
  </div>
  <nav class="grid max-h-[calc(85dvh-96px)] grid-cols-2 gap-2 overflow-y-auto px-4 pb-[max(20px,env(safe-area-inset-bottom))]" aria-label={tr('Main navigation')}>
    {#each items as item (item.id)}
      <button
        type="button"
        class="flex min-h-12 items-center rounded-xl border border-[var(--rule)] bg-surface px-3 text-start text-[13px] font-medium text-ink transition-colors active:bg-[var(--hover)] aria-[current=page]:border-accent aria-[current=page]:bg-[var(--accent-tint)] aria-[current=page]:text-accent"
        aria-current={activePage === item.id ? 'page' : undefined}
        onclick={() => choose(item.id)}
      >{item.label}</button>
    {/each}
    {#if onSignOut}
      <button type="button" class="col-span-2 mt-1 flex min-h-12 items-center justify-center rounded-xl border border-[var(--rule)] bg-surface px-3 text-[13px] font-medium text-fail transition-colors active:bg-[var(--hover)]" onclick={() => { close(); onSignOut?.(); }}>{tr('Log Out')}</button>
    {/if}
  </nav>
</dialog>
