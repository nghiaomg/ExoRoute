<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { ArrowDown, ArrowUp, Check, GripVertical, KeyRound, Pencil, Power, PowerOff, Trash2, X } from '@lucide/svelte';
  import Input from '../../components/ui/Input.svelte';
  import { type Locale } from '../../lib/i18n';
  import { formatDate, type Translate } from '../../lib/format';
  import type { ProviderKey } from '../../lib/types';

  export interface ProviderKeyListPaging {
    busyId?: string;
    deletingId?: string;
    positionOffset?: number;
    hasPreviousPage?: boolean;
    hasNextPage?: boolean;
  }

  export interface ProviderKeyListActions {
    onRemove: (key: ProviderKey) => void;
    onRename?: ((key: ProviderKey, name: string) => void) | undefined;
    onToggle?: ((key: ProviderKey, enabled: boolean) => void) | undefined;
    onMove?: ((key: ProviderKey, delta: number) => void) | undefined;
  }

  let { keys, tr, locale, paging = {}, actions }: {
    keys: ProviderKey[];
    tr: Translate;
    locale: Locale;
    paging?: ProviderKeyListPaging;
    actions: ProviderKeyListActions;
  } = $props();

  const onRemove = $derived(actions.onRemove);
  const onRename = $derived(actions.onRename);
  const onToggle = $derived(actions.onToggle);
  const onMove = $derived(actions.onMove);
  const busyId = $derived(paging.busyId ?? '');
  const deletingId = $derived(paging.deletingId ?? '');
  const positionOffset = $derived(paging.positionOffset ?? 0);
  const hasPreviousPage = $derived(paging.hasPreviousPage ?? false);
  const hasNextPage = $derived(paging.hasNextPage ?? false);

  let renamingId = $state('');
  let renameDraft = $state('');

  const deferredClineApiKeyTest = 'Cline API keys are saved without an automatic inference test; use Test model explicitly.';

  function isDeferredClineApiKeyTest(key: ProviderKey): boolean {
    return key.credential_type === 'api_key'
      && key.last_test_passed === false
      && key.last_error === deferredClineApiKeyTest;
  }

  function keyStatus(key: ProviderKey): string {
    if (key.invalid) return 'Invalid';
    if (key.credential_type === 'oauth') return 'Disabled';
    if (isDeferredClineApiKeyTest(key)) return 'Not tested';
    if (key.last_test_passed === false) return 'Test failed';
    return key.enabled ? 'Ready' : 'Disabled';
  }

  function keyErrorMessage(message: string): string {
    const openRouterStatus = message.match(/^OpenRouter API key could not be verified (HTTP (d+))$/);
    if (openRouterStatus) return tr('OpenRouter API key could not be verified (HTTP {status}).', { status: openRouterStatus[1] });
    const commandCodeStatus = message.match(/^Command Code API key could not be verified (HTTP (d+))$/);
    if (commandCodeStatus) return tr('Command Code API key could not be verified (HTTP {status}).', { status: commandCodeStatus[1] });
    return message;
  }

  function startRename(key: ProviderKey): void {
    renamingId = key.id;
    renameDraft = key.name;
  }

  function commitRename(key: ProviderKey): void {
    const name = renameDraft.trim();
    renamingId = '';
    if (!name || name === key.name || !onRename) return;
    onRename(key, name);
  }

  function canMove(index: number, direction: -1 | 1): boolean {
    return direction === -1 ? index > 0 || hasPreviousPage : index < keys.length - 1 || hasNextPage;
  }

  let dragId = $state('');
  let dragArmedId = $state('');
  let dragStartIndex = -1;

  function handleDragStart(event: DragEvent, keyId: string): void {
    if (dragArmedId !== keyId || busyId) {
      event.preventDefault();
      return;
    }
    dragArmedId = '';
    dragId = keyId;
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', keyId);
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  function handleDragOver(event: DragEvent, index: number): void {
    if (!dragId || !onMove) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const from = keys.findIndex((item) => item.id === dragId);
    if (from < 0 || from === index) return;
    const moved = keys[from];
    const next = [...keys];
    next.splice(from, 1);
    next.splice(index, 0, moved);
    keys = next;
  }

  function handleDragEnd(): void {
    const movedId = dragId;
    dragId = '';
    dragArmedId = '';
    if (!movedId || !onMove || busyId) return;
    const toIndex = keys.findIndex((item) => item.id === movedId);
    if (dragStartIndex < 0 || toIndex < 0 || dragStartIndex === toIndex) return;
    onMove(keys[toIndex], toIndex - dragStartIndex);
  }

  function handleDragKeydown(event: KeyboardEvent, key: ProviderKey, index: number): void {
    if (!onMove) return;
    if (event.key === 'ArrowUp' && canMove(index, -1)) {
      event.preventDefault();
      onMove(key, -1);
    } else if (event.key === 'ArrowDown' && canMove(index, 1)) {
      event.preventDefault();
      onMove(key, 1);
    }
  }
</script>

<div class="provider-key-list">
  {#each keys as key, index (key.id)}
    <article
      class="provider-key-item"
      class:is-dragging={dragId === key.id}
      draggable={Boolean(onMove)}
      ondragstart={(event) => {
        dragStartIndex = index;
        handleDragStart(event, key.id);
      }}
      ondragover={(event) => handleDragOver(event, index)}
      ondrop={(event) => event.preventDefault()}
      ondragend={handleDragEnd}
    >
      <div class="provider-key-info">
        {#if onMove}
          <button
            type="button"
            class="provider-key-drag-handle"
            aria-label={tr('Reorder keys')}
            title={tr('Drag to reorder keys')}
            disabled={busyId === key.id}
            onmousedown={() => (dragArmedId = key.id)}
            onkeydown={(event) => handleDragKeydown(event, key, index)}
          >
            <GripVertical size={14} />
          </button>
          <span class="provider-key-position" title={tr('Fallback position {position}', { position: positionOffset + index + 1 })}>{positionOffset + index + 1}</span>
        {/if}
        <span class="provider-key-icon"><KeyRound size={14} /></span>
        {#if renamingId === key.id}
          <form
            class="provider-key-rename"
            onsubmit={(event) => {
              event.preventDefault();
              commitRename(key);
            }}
          >
            <Input bind:value={renameDraft} maxlength={256} aria-label={tr('Key name')} />
            <Button type="submit" class="row-icon" aria-label={tr('Save key name')} title={tr('Save key name')}><Check size={14} /></Button>
            <Button type="button" class="row-icon" aria-label={tr('Cancel')} title={tr('Cancel')} onclick={() => (renamingId = '')}><X size={14} /></Button>
          </form>
        {:else}
          <div>
            <strong>{key.name}</strong>
            {#if key.credential_type}<small class="provider-key-credential-type">{tr(key.credential_type === 'oauth' ? 'OAuth account' : 'API key')}</small>{/if}
            <small>{tr('Created')} {formatDate(key.created_at, locale)}{key.last_used_at ? ` · ${tr('Last used')} ${formatDate(key.last_used_at, locale)}` : ''}</small>
            {#if (key.invalid || key.last_test_passed === false) && key.last_error}<small class="provider-key-error">{keyErrorMessage(key.last_error)}</small>{/if}
          </div>
        {/if}
      </div>
      <div class="provider-key-controls">
        {#if key.credential_type !== 'oauth' || !key.enabled || key.invalid}
          {@const status = keyStatus(key)}
          {@const isInvalid = key.invalid || (key.last_test_passed === false && !isDeferredClineApiKeyTest(key))}
          <span class="provider-key-status" class:invalid={isInvalid}>
            {#if status === 'Ready'}<Check size={11} aria-hidden="true" />{:else if isInvalid}<X size={11} aria-hidden="true" />{:else}<PowerOff size={11} aria-hidden="true" />{/if}
            {tr(status)}
          </span>
        {/if}
        {#if onMove}
          <Button class="row-icon" aria-label={tr('Move “{name}” up in the fallback order', { name: key.name })} title={tr('Move up')} disabled={busyId === key.id || !canMove(index, -1)} onclick={() => onMove(key, -1)}><ArrowUp size={14} /></Button>
          <Button class="row-icon" aria-label={tr('Move “{name}” down in the fallback order', { name: key.name })} title={tr('Move down')} disabled={busyId === key.id || !canMove(index, 1)} onclick={() => onMove(key, 1)}><ArrowDown size={14} /></Button>
        {/if}
        {#if onToggle}
          <Button class="row-icon" aria-label={tr(key.enabled ? 'Disable key “{name}”' : 'Enable key “{name}”', { name: key.name })} title={tr(key.enabled ? 'Disable' : 'Enable')} disabled={busyId === key.id} onclick={() => onToggle(key, !key.enabled)}>
            {#if key.enabled}<PowerOff size={14} />{:else}<Power size={14} />{/if}
          </Button>
        {/if}
        {#if onRename}
          <Button class="row-icon" aria-label={tr('Rename key “{name}”', { name: key.name })} title={tr('Rename')} disabled={busyId === key.id} onclick={() => startRename(key)}><Pencil size={14} /></Button>
        {/if}
        <Button class="row-icon danger-hover" aria-label={tr('Remove provider key “{name}”', { name: key.name })} title={tr('Remove provider key “{name}”', { name: key.name })} disabled={deletingId === key.id || busyId === key.id} onclick={() => onRemove(key)}><Trash2 size={14} /></Button>
      </div>
    </article>
  {/each}
</div>

<style>
  .provider-key-status { display: inline-flex; align-items: center; gap: 4px; }
  .provider-key-controls :global(.row-icon) { transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease; }
  .provider-key-controls :global(.row-icon:hover:not(:disabled)) { background: var(--hover); color: var(--accent); border-color: var(--rule-strong); }
  .provider-key-controls :global(.row-icon:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  .provider-key-controls :global(.row-icon.danger-hover:hover:not(:disabled)) { color: var(--fail); border-color: color-mix(in srgb, var(--fail) 35%, var(--rule)); background: var(--fail-bg); }
</style>
