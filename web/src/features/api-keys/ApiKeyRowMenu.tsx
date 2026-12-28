import { createEffect, For, onCleanup, Show } from 'solid-js';
import type { Translate } from '../../lib/format';
import type { GatewayApiKey } from '../../lib/types';

export interface ApiKeyRowMenuProps {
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

export default function ApiKeyRowMenu(props: ApiKeyRowMenuProps) {
  let container: HTMLDivElement | undefined;
  createEffect(() => {
    if (!props.open) return;
    const onClick = (event: MouseEvent) => {
      if (container && !container.contains(event.target as Node)) props.onClose();
    };
    const onKeydown = (event: KeyboardEvent) => { if (event.key === 'Escape') props.onClose(); };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
    onCleanup(() => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeydown, true);
    });
  });

  const items = () => [
    { label: props.tr(props.apiKey.enabled ? 'Disable key' : 'Enable key'), action: props.onToggle, danger: false },
    { label: props.tr('Regenerate key'), action: props.onRegenerate, danger: false },
    { label: props.tr('Copy prefix'), action: props.onCopyPrefix, danger: false },
    { label: props.tr('Revoke key'), action: props.onRevoke, danger: true },
    { label: props.tr('Delete permanently'), action: props.onDelete, danger: true },
  ];

  return <div class="relative" ref={container}>
    <button class="grid size-[30px] place-items-center rounded-lg border border-[var(--rule)] bg-surface text-sm text-muted hover:bg-surface-sunken" type="button" aria-haspopup="menu" aria-expanded={props.open} aria-label={props.tr('More actions for {name}', { name: props.apiKey.name })} title={props.tr('Rotate secret')} onClick={(event) => { event.stopPropagation(); props.onToggleMenu(); }}>⋯</button>
    <Show when={props.open}>
      <div class="absolute end-0 top-full z-30 mt-1 grid min-w-44 overflow-hidden rounded-xl border border-[var(--rule)] bg-surface p-1 shadow-lg" role="menu">
        <For each={items()}>{(item, index) => <>
          <Show when={index() === 3}><hr class="my-1 border-0 border-t border-[var(--rule)]" /></Show>
          <button class={`w-full rounded-lg border-0 bg-transparent px-3 py-2 text-left text-xs hover:bg-surface-sunken ${item.danger ? 'text-fail' : 'text-ink'}`} type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); item.action(); }}>{item.label}</button>
        </>}</For>
      </div>
    </Show>
  </div>;
}
