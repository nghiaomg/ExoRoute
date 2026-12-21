<script lang="ts">
  import type { Translate } from '../../../lib/format';

  interface TabItem { id: string; label: string; shortLabel?: string; icon: string }
  interface Props { items: TabItem[]; activePage: string; tr: Translate; onSelect: (id: string) => void }
  let { items, activePage, tr, onSelect }: Props = $props();
</script>

<nav
  class="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--rule)] bg-surface/95 px-2 pb-[max(6px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md min-[901px]:hidden"
  aria-label={tr('Main navigation')}
>
  <ul class="grid grid-cols-5 gap-0.5">
    {#each items as item (item.id)}
      <li class="min-w-0">
        <button
          type="button"
          class="flex min-h-14 w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-medium leading-none transition-colors active:bg-[var(--hover)] aria-[current=page]:bg-[var(--accent-tint)] aria-[current=page]:text-accent"
          aria-current={activePage === item.id ? 'page' : undefined}
          aria-label={item.label}
          onclick={() => onSelect(item.id)}
        >
          <svg class="size-5 shrink-0" aria-hidden="true"><use href={'#' + item.icon} /></svg>
          <span class="w-full truncate text-center">{item.shortLabel ?? item.label}</span>
        </button>
      </li>
    {/each}
  </ul>
</nav>
