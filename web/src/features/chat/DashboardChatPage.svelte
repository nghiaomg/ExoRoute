<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import Input from '../../components/ui/Input.svelte';
  import type { Translate } from '../../lib/format';
  import { createChatStore, type ConnectionState } from './chat.store.svelte';
  import './chat-v2.css';

  interface Props {
    tr: Translate;
    onConnectionChange: (state: ConnectionState) => void;
  }
  let { tr, onConnectionChange }: Props = $props();
  const store = createChatStore(() => tr, (next) => onConnectionChange(next));
  onMount(() => { store.loadChatParameters(); void store.loadModels(); });
  onDestroy(() => { store.dispose(); });
</script>

<div class="page-head">
  <div>
    <h1>{tr('Chat')}</h1>
    <p class="lede">{tr('Test models through the gateway before wiring them into production.')}</p>
  </div>
  <div class="actions">
    <Button class="action-button chat-parameters-button" type="button" onclick={() => (store.paramsOpen = true)}>
      <span class="button-icon"><svg class="icon"><use href="#i-sliders" /></svg></span>
      <span class="button-label">{tr('Parameters')}</span>
    </Button>
  </div>
</div>

<div class="content--tight">
  <div class="chat-shell workspace">
    <aside class="chat-history convos" aria-label={tr('Conversations')}>
      <div class="convos-head">
      <button class="chat-new-button btn-new" type="button" onclick={store.newChat}>
        <svg class="icon"><use href="#i-plus" /></svg>
        <span>{tr('Cuộc trò chuyện mới')}</span>
      </button>
      <label class="chat-history-search search">
        <svg class="icon" aria-hidden="true"><use href="#i-search" /></svg>
        <input type="search" bind:value={store.conversationSearch} placeholder={tr('Search conversations')} aria-label={tr('Search conversations')} />
      </label>
      </div>
      <div class="chat-history-list convo-list">
        {#each store.filteredSessions as session (session.id)}
          <button
            type="button"
            onclick={() => store.selectSession(session.id)}
            class="chat-history-item convo-item"
            class:active={session.id === store.activeSessionId}
            aria-current={session.id === store.activeSessionId ? 'true' : undefined}
          >
            <span class="convo-main">
              <strong class="convo-title">{session.title}</strong>
              <span class="convo-snippet">{tr('{label} · {count} messages', { label: session.modelLabel || tr('no model'), count: session.messages.length })}</span>
            </span>
          </button>
        {:else}
          <div class="chat-history-empty empty">
            <svg class="icon" aria-hidden="true"><use href="#i-chat" /></svg>
            <p>{tr('No conversations yet.')}</p>
            <small>{tr('Conversations you start appear here.')}</small>
          </div>
        {/each}
      </div>
    </aside>

    <section class="chat-workspace chat">
      <div class="chat-toolbar chat-head">
        <div class="chat-title"><h1 class="sr-only">{tr('Cuộc trò chuyện mới')}</h1></div>
        <div class="chat-tools">
        <span class="chat-toolbar-label sr-only">{tr('Model')}</span>
        <div class="chat-model-selector select min-w-0 max-w-[520px] flex-1">
          <SelectSearch
            items={store.modelItems}
            value={store.selectedModel}
           
           
           
           
           
           
           
            onValueChange={(next) => (store.selectedModel = next)}
          display={{ placeholder: tr('Select a model'), disabled: store.streaming, pill: true, ariaLabel: tr('Select a model'), clearable: false, openOnClick: true, noOptionsText: tr('No models found yet') }} />
        </div>
        </div>
        {#if store.pendingAttachments.length}
          <span class="ms-auto text-muted text-caption tabular-nums">{tr('{count} attachments queued', { count: store.pendingAttachments.length })}</span>
        {/if}
      </div>

      <div class="chat-messages messages" bind:this={store.messagesEl} aria-live="polite">
        {#if store.messages.length === 0}
          <div class="chat-empty intro">
            <span class="chat-empty-icon"><svg class="icon"><use href="#i-chat" /></svg></span>
            <h2>{tr('Start chatting with AI')}</h2>
            <p>{tr('Experiment with AI models through the ExoRoute Gateway.')}</p>
            <div class="chat-suggestions suggest">
              {#each [
                { label: tr('Summarize text into 3 bullet points'), text: 'Summarize this text in 3 bullet points: ExoRoute is a protocol gateway that normalizes client and provider formats, adds retries, combos, quota tracking, and per-key scoping.' },
                { label: tr('Write a Python retry decorator'), text: 'Write a Python retry decorator with exponential backoff' },
                { label: tr('Explain SSE vs WebSocket'), text: 'Explain SSE vs WebSocket for LLM streaming' },
              ] as suggestion (suggestion.label)}
                <button type="button" class="chat-suggestion" onclick={() => void store.send(suggestion.text)}>{suggestion.label}</button>
              {/each}
            </div>
          </div>
        {/if}
        {#each store.messages as message (message.id)}
          <div class="chat-message-row" class:msg-user={message.role === 'user'} class:msg-ai={message.role !== 'user'} class:user={message.role === 'user'}>
            <div class="chat-bubble msg-text" class:error={message.error}>{message.text}{#if message.streaming}<span class="chat-caret caret" aria-hidden="true"></span>{/if}</div>
          </div>
        {/each}
      </div>

      <div class="chat-composer-dock composer-wrap">
        <div class="composer-inner">
        <form class="chat-composer composer" onsubmit={(e) => { e.preventDefault(); void store.send(); }}>
          <Button class="chat-attach" type="button" title={tr('Attach image')} onclick={() => store.fileInput?.click()}>
            <svg class="icon"><use href="#i-paperclip" /></svg>
          </Button>
          <Input bind:element={store.fileInput} type="file" accept="image/*" hidden onchange={store.onAttach} />
          <textarea class="chat-textarea"
            bind:this={store.inputEl}
            bind:value={store.composerText}
            rows="1"
            placeholder={tr('Message the model… (Enter to send, Shift+Enter for newline)')}
            aria-label={tr('Message input')}
            onkeydown={store.onKeydown}
            oninput={store.autoGrow}
            disabled={store.streaming}
          ></textarea>
          {#if store.streaming}
            <Button class="chat-send stop btn-stop" type="button" title={tr('Stop generating')} onclick={store.stop}>
              <svg class="icon"><use href="#i-stop" /></svg>
            </Button>
          {:else}
            <Button class="chat-send btn-send" type="submit" title={tr('Send')} disabled={!store.composerText.trim() || !store.selectedModel}>
              <svg class="icon"><use href="#i-send" /></svg>
            </Button>
          {/if}
        </form>
        <div class="composer-meta"><span><kbd>Enter</kbd> · <kbd>Shift</kbd>+<kbd>Enter</kbd></span></div>
        </div>
      </div>
    </section>
  </div>
</div>

<Dialog copy={{ title: tr('Chat parameters'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.paramsOpen} variant='drawer'>
  <form onsubmit={(e) => { e.preventDefault(); store.saveChatParameters(); store.paramsOpen = false; showDashboardToast(tr('Parameters applied to the next request')); }}>
    <p class="modal-description">{tr('Applied to the next request through the gateway.')}</p>
    <div class="modal-body"><div class="modal-fields param-grid grid-cols-2! max-nav:grid-cols-1!">
      <div class="field range-row">
        <span>{tr('Temperature')}</span>
        <Input class="w-full! accent-accent!" type="range" min="0" max="2" step="0.1" bind:value={store.temperature} />
        <span class="text-muted text-meta tabular-nums">{store.temperature.toFixed(1)}</span>
      </div>
      <label class="field">
        {tr('Max tokens')}
        <Input class="tabular-nums" type="number" min="64" max="128000" step="64" bind:value={store.maxTokens} />
      </label>
      <label class="field prov-field-wide">
        {tr('System prompt')}
        <textarea rows="3" placeholder={tr('You are a helpful routing assistant…')} bind:value={store.systemPrompt}></textarea>
      </label>
      <label class="field check flex! flex-row! items-center gap-2 text-muted text-dash-body!">
        
        <Input class="w-4! h-4! shrink-0 accent-accent!" type="checkbox" bind:checked={store.streamEnabled} />
        <span class="flex-1">{tr('Stream response (SSE)')}</span>
      </label>
    </div></div>
    <div class="modal-actions">
      <Button class="page-action" type="button" onclick={store.resetChatParameters}>{tr('Reset to defaults')}</Button>
      <Button class="page-action" type="button" data-close-modal onclick={() => (store.paramsOpen = false)}>{tr('Cancel')}</Button>
      <Button class="page-action primary" type="submit">{tr('Apply')}</Button>
    </div>
  </form>
</Dialog>

