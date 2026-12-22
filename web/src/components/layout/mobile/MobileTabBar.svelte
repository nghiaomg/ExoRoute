<script lang="ts">
  import type { Translate } from '../../../lib/format';

  interface TabItem { id: string; label: string; shortLabel?: string; icon: string }
  interface Props {
    items: TabItem[];
    activePage: string;
    moreOpen: boolean;
    moreSheetId: string;
    height?: number;
    tr: Translate;
    onSelect: (id: string) => void;
  }
  let { items, activePage, moreOpen, moreSheetId, height = $bindable(0), tr, onSelect }: Props = $props();
</script>

<nav class="mobile-tab-bar" aria-label={tr('Main navigation')} bind:offsetHeight={height}>
  <ul class="mobile-tab-list">
    {#each items as item (item.id)}
      {@const more = item.id === 'more'}
      <li>
        <button
          type="button"
          class="mobile-tab"
          data-active={activePage === item.id || undefined}
          aria-current={!more && activePage === item.id ? 'page' : undefined}
          aria-label={item.label}
          aria-haspopup={more ? 'dialog' : undefined}
          aria-expanded={more ? moreOpen : undefined}
          aria-controls={more ? moreSheetId : undefined}
          onclick={() => onSelect(item.id)}
        >
          <span class="mobile-tab-icon" aria-hidden="true">
            <svg class="icon"><use href={'#' + item.icon} /></svg>
          </span>
          <span class="mobile-tab-label">{item.shortLabel ?? item.label}</span>
        </button>
      </li>
    {/each}
  </ul>
</nav>
