<script lang="ts">
  import { tick } from 'svelte';
  import type { Translate } from '../../../lib/format';
  import { modalLayer } from '../../../lib/modal-layer';

  interface NavItem { id: string; label: string; icon: string }
  interface Props {
    id: string;
    open?: boolean;
    items: NavItem[];
    activePage?: string;
    tr: Translate;
    onNavigate: (id: string) => void;
    onSignOut?: () => void;
  }
  let { id, open = $bindable(false), items, activePage, tr, onNavigate, onSignOut }: Props = $props();

  function close(): void {
    open = false;
  }

  async function choose(nextPage: string): Promise<void> {
    close();
    await tick();
    onNavigate(nextPage);
  }

  function handleBackdrop(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    event.stopPropagation();
    close();
  }

  function handleCancel(event: Event): void {
    event.preventDefault();
    close();
  }
</script>

<dialog
  {id}
  class="mobile-more-sheet"
  use:modalLayer={{ open, appendToBody: false }}
  onclick={handleBackdrop}
  onclose={close}
  oncancel={handleCancel}
  aria-labelledby={`${id}-title`}
>
  <div class="mobile-more-content">
    <header class="mobile-more-header">
      <h2 id={`${id}-title`}>{tr('Menu')}</h2>
      <button type="button" class="mobile-more-close" aria-label={tr('Close menu')} onclick={close}>
        <svg class="icon" aria-hidden="true"><use href="#i-close" /></svg>
      </button>
    </header>
    <div class="mobile-more-body">
      <nav aria-label={tr('Main navigation')}>
        <ul class="mobile-more-list">
          {#each items as item (item.id)}
            <li>
              <button
                type="button"
                class="mobile-more-item"
                aria-current={activePage === item.id ? 'page' : undefined}
                onclick={() => choose(item.id)}
              >
                <svg class="icon" aria-hidden="true"><use href={'#' + item.icon} /></svg>
                <span>{item.label}</span>
              </button>
            </li>
          {/each}
        </ul>
      </nav>
      {#if onSignOut}
        <button type="button" class="mobile-more-item mobile-more-signout" onclick={() => { close(); onSignOut?.(); }}>
          <svg class="icon" aria-hidden="true"><use href="#i-logout" /></svg>
          <span>{tr('Log Out')}</span>
        </button>
      {/if}
    </div>
  </div>
</dialog>
