<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { GatewayApiKey } from '../../lib/types';

  interface Props {
    tr: Translate;
    apiKey: GatewayApiKey;
    open: boolean;
    onToggle: () => void;
    onToggleMenu: () => void;
    onClose: () => void;
    onRegenerate: () => void;
    onCopyPrefix: () => void;
    onRevoke: () => void;
    onDelete: () => void;
  }
  let { tr, apiKey, open, onToggle, onToggleMenu, onClose, onRegenerate, onCopyPrefix, onRevoke, onDelete }: Props = $props();
  let container = $state<HTMLDivElement | null>(null);

  function handleDocumentClick(event: MouseEvent): void {
    if (open && container && !container.contains(event.target as Node)) onClose();
  }
  function handleDocumentKeydown(event: KeyboardEvent): void {
    if (open && event.key === 'Escape') onClose();
  }
</script>

<svelte:window onclickcapture={handleDocumentClick} onkeydown={handleDocumentKeydown} />
<div class="menu-wrap" bind:this={container}>
  <button class="btn btn--sm btn--icon" type="button" aria-haspopup="menu" aria-expanded={open} aria-label={tr('More actions for {name}', { name: apiKey.name })}
    title={tr('Rotate secret')} onclick={(event) => { event.stopPropagation(); onToggleMenu(); }}>⋯</button>
  {#if open}
    <div class="menu row-menu" role="menu">
      <button type="button" role="menuitem" onclick={(event) => { event.stopPropagation(); onToggle(); }}>{tr(apiKey.enabled ? 'Disable key' : 'Enable key')}</button>
      <button type="button" role="menuitem" onclick={(event) => { event.stopPropagation(); onRegenerate(); }}>{tr('Regenerate key')}</button>
      <button type="button" role="menuitem" onclick={(event) => { event.stopPropagation(); onCopyPrefix(); }}>{tr('Copy prefix')}</button>
      <hr />
      <button type="button" role="menuitem" class="danger-item" onclick={(event) => { event.stopPropagation(); onRevoke(); }}>{tr('Revoke key')}</button>
      <button type="button" role="menuitem" class="danger-item" onclick={(event) => { event.stopPropagation(); onDelete(); }}>{tr('Delete permanently')}</button>
    </div>
  {/if}
</div>
