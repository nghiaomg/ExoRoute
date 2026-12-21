<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { ArrowDown, ArrowUp, Check, GripVertical, KeyRound, Pencil, Power, PowerOff, Trash2, UserRound, X } from '@lucide/svelte';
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

  let { keys, tr, locale, paging = {}, showPositions = true, actions }: {
    keys: ProviderKey[];
    tr: Translate;
    locale: Locale;
    paging?: ProviderKeyListPaging;
    showPositions?: boolean;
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
    if (key.credential_type === 'oauth') return !key.enabled ? 'Account disabled' : key.invalid ? 'Reconnect required' : 'Ready';
    if (key.invalid) return 'Invalid';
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

  const iconButton = 'inline-grid size-[26px] shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface p-0 text-muted transition-colors hover:border-[var(--rule-strong)] hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
</script>

<div class="grid gap-2">
  {#each keys as key, index (key.id)}
    {@const account = key.credential_type === 'oauth'}
    {@const status = keyStatus(key)}
    {@const isInvalid = key.invalid || (key.last_test_passed === false && !isDeferredClineApiKeyTest(key))}
    <article
      class={'grid gap-2 rounded-lg border bg-surface p-3 transition-opacity sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ' + (dragId === key.id ? 'border-accent opacity-60' : 'border-[var(--rule)]')}
      draggable={Boolean(onMove)}
      ondragstart={(event) => {
        dragStartIndex = index;
        handleDragStart(event, key.id);
      }}
      ondragover={(event) => handleDragOver(event, index)}
      ondrop={(event) => event.preventDefault()}
      ondragend={handleDragEnd}
    >
      <div class="flex min-w-0 items-center gap-2">
        {#if onMove}
          <button
            type="button"
            class="inline-grid size-[22px] shrink-0 cursor-grab place-items-center rounded border-0 bg-transparent p-0 text-text-dim hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            aria-label={tr(account ? 'Reorder accounts' : 'Reorder keys')}
            title={tr(account ? 'Reorder accounts' : 'Drag to reorder keys')}
            disabled={busyId === key.id}
            onmousedown={() => (dragArmedId = key.id)}
            onkeydown={(event) => handleDragKeydown(event, key, index)}
          >
            <GripVertical size={14} />
          </button>
          {#if showPositions}<span class="inline-grid size-5 shrink-0 place-items-center rounded-full bg-surface-sunken font-mono text-[10px] text-muted" title={tr('Fallback position {position}', { position: positionOffset + index + 1 })}>{positionOffset + index + 1}</span>{/if}
        {/if}
        <span class="inline-grid size-7 shrink-0 place-items-center rounded-md border border-[var(--rule)] bg-surface-sunken text-muted">{#if account}<UserRound size={14} />{:else}<KeyRound size={14} />{/if}</span>
        {#if renamingId === key.id}
          <form
            class="flex min-w-0 flex-1 items-center gap-1.5"
            onsubmit={(event) => {
              event.preventDefault();
              commitRename(key);
            }}
          >
            <Input bind:value={renameDraft} maxlength={256} aria-label={tr(account ? 'Account name' : 'Key name')} />
            <Button type="submit" class={iconButton} aria-label={tr(account ? 'Save account name' : 'Save key name')} title={tr(account ? 'Save account name' : 'Save key name')}><Check size={14} /></Button>
            <Button type="button" class={iconButton} aria-label={tr('Cancel')} title={tr('Cancel')} onclick={() => (renamingId = '')}><X size={14} /></Button>
          </form>
        {:else}
          <div class="grid min-w-0 gap-0.5">
            <strong class="truncate text-[13px] font-semibold text-ink">{key.name}</strong>
            {#if key.credential_type}<small class="text-[11px] text-muted">{tr(key.credential_type === 'oauth' ? 'OAuth account' : 'API key')}</small>{/if}
            <small class="text-[11px] text-muted">{tr('Created')} {formatDate(key.created_at, locale)}{key.last_used_at ? ` · ${tr('Last used')} ${formatDate(key.last_used_at, locale)}` : ''}</small>
            {#if (key.invalid || key.last_test_passed === false) && key.last_error}<small class="text-[11px] text-fail [overflow-wrap:anywhere]">{keyErrorMessage(key.last_error)}</small>{/if}
          </div>
        {/if}
      </div>
      <div class="flex flex-wrap items-center justify-end gap-1">
        <span class={'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ' + (isInvalid ? 'border-fail/30 bg-fail/10 text-fail' : 'border-[var(--rule)] bg-surface-sunken text-muted')}>
            {#if status === 'Ready'}<Check size={11} aria-hidden="true" />{:else if isInvalid}<X size={11} aria-hidden="true" />{:else}<PowerOff size={11} aria-hidden="true" />{/if}
            {tr(status)}
        </span>
        {#if onMove}
          <Button class={iconButton} aria-label={tr('Move “{name}” up in the fallback order', { name: key.name })} title={tr('Move up')} disabled={busyId === key.id || !canMove(index, -1)} onclick={() => onMove(key, -1)}><ArrowUp size={14} /></Button>
          <Button class={iconButton} aria-label={tr('Move “{name}” down in the fallback order', { name: key.name })} title={tr('Move down')} disabled={busyId === key.id || !canMove(index, 1)} onclick={() => onMove(key, 1)}><ArrowDown size={14} /></Button>
        {/if}
        {#if onToggle}
          <Button class={iconButton} aria-label={tr(account ? (key.enabled ? 'Disable account “{name}”' : 'Enable account “{name}”') : (key.enabled ? 'Disable key “{name}”' : 'Enable key “{name}”'), { name: key.name })} title={tr(key.enabled ? 'Disable' : 'Enable')} disabled={busyId === key.id} onclick={() => onToggle(key, !key.enabled)}>
            {#if key.enabled}<PowerOff size={14} />{:else}<Power size={14} />{/if}
          </Button>
        {/if}
        {#if onRename}
          <Button class={iconButton} aria-label={tr(account ? 'Rename account “{name}”' : 'Rename key “{name}”', { name: key.name })} title={tr('Rename')} disabled={busyId === key.id} onclick={() => startRename(key)}><Pencil size={14} /></Button>
        {/if}
        <Button class={iconButton + ' hover:border-fail/35 hover:bg-fail/10 hover:text-fail'} aria-label={tr(account ? 'Disconnect account “{name}”' : 'Remove provider key “{name}”', { name: key.name })} title={tr(account ? 'Disconnect account “{name}”' : 'Remove provider key “{name}”', { name: key.name })} disabled={deletingId === key.id || busyId === key.id} onclick={() => onRemove(key)}><Trash2 size={14} /></Button>
      </div>
    </article>
  {/each}
</div>
