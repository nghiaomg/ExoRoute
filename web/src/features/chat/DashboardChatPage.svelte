<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import Dialog from "../../components/ui/Dialog.svelte";
  import { onDestroy, onMount } from 'svelte';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import Input from '../../components/ui/Input.svelte';
  import type { Translate } from '../../lib/format';
  import { createChatStore, type ConnectionState } from './chat.store.svelte';

  interface Props {
    tr: Translate;
    onConnectionChange: (state: ConnectionState) => void;
  }
  let { tr, onConnectionChange }: Props = $props();
  const store = createChatStore(() => tr, (next) => onConnectionChange(next));
  onMount(() => { store.loadChatParameters(); void store.loadModels(); });
  onDestroy(() => { store.dispose(); });
</script>

<div class="page-heading">
  <div class="heading-copy">
    <h1>{tr('Chat')}</h1>
    <p>{tr('Test models through the gateway before wiring them into production.')}</p>
  </div>
  <div class="heading-actions">
    <Button class="action-button chat-parameters-button" type="button" onclick={() => (store.paramsOpen = true)}>
      <span class="button-icon"><svg class="icon"><use href="#i-sliders" /></svg></span>
      <span class="button-label">{tr('Parameters')}</span>
    </Button>
  </div>
</div>

<div class="page-surface chat-page flex flex-col min-h-0">
  <div class="chat-shell">
    <aside class="chat-history" aria-label={tr('Conversations')}>
      <button class="chat-new-button" type="button" onclick={store.newChat}>
        <svg class="icon"><use href="#i-plus" /></svg>
        <span>{tr('Cuộc trò chuyện mới')}</span>
      </button>
      <label class="chat-history-search">
        <svg class="icon" aria-hidden="true"><use href="#i-search" /></svg>
        <input type="search" bind:value={store.conversationSearch} placeholder={tr('Search conversations')} aria-label={tr('Search conversations')} />
      </label>
      <div class="chat-history-list">
        {#each store.filteredSessions as session (session.id)}
          <button
            type="button"
            onclick={() => store.selectSession(session.id)}
            disabled={store.streaming && session.id !== store.activeSessionId}
            class="chat-history-item"
            class:active={session.id === store.activeSessionId}
            aria-current={session.id === store.activeSessionId ? 'true' : undefined}
          >
            <strong>{session.title}</strong>
            <span>{tr('{label} · {count} messages', { label: session.modelLabel || tr('no model'), count: session.messages.length })}</span>
          </button>
        {:else}
          <div class="chat-history-empty">
            <svg class="icon" aria-hidden="true"><use href="#i-chat" /></svg>
            <p>{tr('No conversations yet.')}</p>
            <small>{tr('Conversations you start appear here.')}</small>
          </div>
        {/each}
      </div>
    </aside>

    <section class="chat-workspace">
      <div class="chat-toolbar">
        <span class="chat-toolbar-label">{tr('Model')}</span>
        <div class="min-w-0 max-w-[520px] flex-1">
          <SelectSearch
            items={store.modelItems}
            value={store.selectedModel}
           
           
           
           
           
           
           
            onValueChange={(next) => store.chooseModel(next)}
          display={{ placeholder: tr('Select a model'), disabled: store.streaming, pill: true, ariaLabel: tr('Select a model'), clearable: false, openOnClick: true, noOptionsText: tr('No models found yet') }} />
        </div>
        {#if store.pendingAttachments.length}
          <span class="ms-auto text-muted text-caption tabular-nums">{tr('{count} attachments queued', { count: store.pendingAttachments.length })}</span>
        {/if}
      </div>

      <div class="chat-messages" bind:this={store.messagesEl} aria-live="polite">
        {#if store.messages.length === 0}
          <div class="chat-empty">
            <span class="chat-empty-icon"><svg class="icon"><use href="#i-chat" /></svg></span>
            <h2>{tr('Start chatting with AI')}</h2>
            <p>{tr('Experiment with AI models through the ExoRoute Gateway.')}</p>
            <div class="chat-suggestions">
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
          <div class="chat-message-row" class:user={message.role === 'user'}>
            <div class="chat-bubble" class:error={message.error}>{message.text}{#if message.streaming}<span class="chat-caret" aria-hidden="true"></span>{/if}{#if message.reasoning}<details class="chat-reasoning"><summary>{tr('Reasoning')}</summary><p>{message.reasoning}</p></details>{/if}{#if message.usage}<span class="chat-meta">{tr('{input} input · {output} output', { input: message.usage.input_tokens, output: message.usage.output_tokens })}</span>{/if}</div>
          </div>
        {/each}
      </div>

      <div class="chat-composer-dock">
        <form class="chat-composer" onsubmit={(e) => { e.preventDefault(); void store.send(); }}>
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
            <Button class="chat-send stop" type="button" title={tr('Stop generating')} onclick={store.stop}>
              <svg class="icon"><use href="#i-stop" /></svg>
            </Button>
          {:else}
            <Button class="chat-send" type="submit" title={tr('Send')} disabled={!store.composerText.trim() || !store.selectedModel}>
              <svg class="icon"><use href="#i-send" /></svg>
            </Button>
          {/if}
        </form>
      </div>
    </section>
  </div>
</div>

<!-- Chat parameters dialog; the Parameters button opens it through page state. -->
<Dialog copy={{ title: tr('Chat parameters'), kicker: '', closeLabel: tr('Close dialog') }}  bind:open={store.paramsOpen}>
  <form onsubmit={(e) => { e.preventDefault(); store.saveChatParameters(); store.paramsOpen = false; showDashboardToast(tr('Parameters applied to the next request')); }}>
    <p class="modal-description">{tr('Applied to the next request through the gateway.')}</p>
    <div class="modal-fields grid-cols-2! max-nav:grid-cols-1!">
      <label class="field">
        {tr('Temperature')}
        <Input class="w-full! accent-accent!" type="range" min="0" max="2" step="0.1" bind:value={store.temperature} />
        <span class="text-muted text-meta tabular-nums">{store.temperature.toFixed(1)}</span>
      </label>
      <label class="field">
        {tr('Max tokens')}
        <Input class="tabular-nums" type="number" min="64" max="128000" step="64" bind:value={store.maxTokens} />
      </label>
      <label class="field prov-field-wide">
        {tr('System prompt')}
        <textarea rows="3" placeholder={tr('You are a helpful routing assistant…')} bind:value={store.systemPrompt}></textarea>
      </label>
      <label class="field flex! flex-row! items-center gap-2 text-muted text-dash-body!">
        <!-- w/h overrides: the legacy `.modal-form input` rule would otherwise
            stretch this checkbox to a 100%-wide 37px control. -->
        <Input class="w-4! h-4! shrink-0 accent-accent!" type="checkbox" bind:checked={store.streamEnabled} />
        <span class="flex-1">{tr('Stream response (SSE)')}</span>
      </label>
    </div>
    <div class="modal-actions">
      <Button class="page-action" type="button" onclick={store.resetChatParameters}>{tr('Reset to defaults')}</Button>
      <Button class="page-action" type="button" data-close-modal onclick={() => (store.paramsOpen = false)}>{tr('Cancel')}</Button>
      <Button class="page-action primary" type="submit">{tr('Apply')}</Button>
    </div>
  </form>
</Dialog>

<style>
  /* Scoped ExoRoute Chat workspace: clean SaaS surfaces, minimal borders. */
  .chat-page { min-height: 0; }
  .chat-shell {
    display: grid;
    grid-template-columns: 268px minmax(0, 1fr);
    min-height: 480px;
    height: calc(100svh - 320px);
    overflow: hidden;
    background: transparent;
  }

  .chat-history {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    min-height: 0;
    padding: 14px 12px;
    border-right: 1px solid var(--border-subtle, var(--line));
    background: var(--surface-hover, var(--surface-raised));
  }
  :global(.chat-new-button) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    box-sizing: border-box;
    height: 40px;
    flex: 0 0 40px;
    border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
    border-radius: 10px;
    background: color-mix(in srgb, var(--accent) 8%, var(--surface));
    color: var(--accent-strong);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color .15s ease, border-color .15s ease;
  }
  :global(.chat-new-button:hover) { background: color-mix(in srgb, var(--accent) 14%, var(--surface)); border-color: var(--accent); }
  .chat-history-search {
    display: flex;
    box-sizing: border-box;
    height: 36px;
    flex: 0 0 36px;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface-sunken);
    color: var(--muted);
  }
  .chat-history-search:focus-within { border-color: var(--accent); outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: -1px; }
  .chat-history-search input { width: 100%; min-width: 0; border: 0; background: transparent; color: var(--ink); font-size: 12px; outline: none; }
  .chat-history-list { display: grid; align-content: start; gap: 4px; flex: 1; min-height: 0; overflow-y: auto; }
  .chat-history-item {
    display: grid;
    gap: 3px;
    width: 100%;
    padding: 10px 11px;
    border: 1px solid transparent;
    border-radius: 9px;
    background: transparent;
    text-align: left;
    cursor: pointer;
    transition: background-color .15s ease;
  }
  .chat-history-item:hover { background: var(--surface-sunken); }
  .chat-history-item.active { border-color: color-mix(in srgb, var(--accent) 24%, var(--line)); background: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
  .chat-history-item strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); font-size: 13px; font-weight: 600; }
  .chat-history-item.active strong { color: var(--accent-strong); }
  .chat-history-item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
  .chat-history-empty { display: grid; justify-items: center; gap: 6px; padding: 32px 12px; text-align: center; color: var(--muted); }
  .chat-history-empty p { margin: 0; font-size: 12px; font-weight: 600; color: var(--ink); }
  .chat-history-empty small { font-size: 11px; line-height: 1.45; }

  .chat-workspace { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--canvas); }
  .chat-toolbar { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; min-height: 48px; padding: 8px 16px; border-bottom: 1px solid var(--line); background: var(--surface); }
  .chat-toolbar-label { flex: 0 0 auto; color: var(--muted); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
  .chat-messages { display: flex; flex-direction: column; gap: 14px; flex: 1; min-height: 0; overflow-y: auto; padding: 20px 18px; }
  .chat-message-row { display: flex; justify-content: flex-start; }
  .chat-message-row.user { justify-content: flex-end; }
  .chat-bubble { max-width: min(78%, 680px); padding: 11px 14px; border: 1px solid var(--line); border-radius: 12px; border-bottom-left-radius: 4px; background: var(--surface); color: var(--ink); font-size: 13px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; }
  .chat-message-row.user .chat-bubble { border-color: transparent; border-radius: 12px; border-bottom-right-radius: 4px; background: var(--brand-gradient); color: var(--brand-on-gradient, #fff); }
  .chat-bubble.error { border-color: color-mix(in srgb, var(--chart-critical) 45%, var(--line)); }
  .chat-reasoning { margin-top: 8px; font-size: 12px; opacity: .85; }
  .chat-reasoning summary { cursor: pointer; font-weight: 600; }
  .chat-reasoning p { margin: 4px 0 0; white-space: pre-wrap; }
  .chat-meta { display: block; margin-top: 6px; font-size: 11px; opacity: .7; font-variant-numeric: tabular-nums; }
  .chat-history-item:disabled { opacity: .5; cursor: not-allowed; }
  .chat-caret { display: inline-block; width: 6px; height: 13px; margin-left: 3px; border-radius: 2px; background: var(--accent); vertical-align: -2px; animation: chat-blink 1s step-end infinite; }
  @keyframes chat-blink { 50% { opacity: 0; } }

  .chat-empty { display: grid; justify-items: center; align-content: center; gap: 10px; flex: 1; padding: 24px 16px; text-align: center; }
  .chat-empty-icon { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 15px; background: var(--surface-sunken); color: var(--accent); }
  .chat-empty-icon .icon { width: 24px; height: 24px; }
  .chat-empty h2 { margin: 4px 0 0; color: var(--ink); font-size: 19px; font-weight: 650; }
  .chat-empty p { margin: 0; color: var(--muted); font-size: 13px; }
  .chat-suggestions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; width: min(100%, 640px); margin-top: 12px; }
  .chat-suggestion { padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--ink); font-size: 12px; text-align: left; cursor: pointer; transition: border-color .15s ease, color .15s ease, background-color .15s ease; }
  .chat-suggestion:hover { border-color: var(--accent); color: var(--accent-strong); background: color-mix(in srgb, var(--accent) 6%, var(--surface)); }

  .chat-composer-dock { flex: 0 0 auto; padding: 10px 16px 14px; border-top: 1px solid var(--line); background: var(--surface); }
  .chat-composer { display: flex; align-items: flex-end; gap: 8px; width: 100%; padding: 8px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); transition: border-color .15s ease; }
  .chat-composer:focus-within { border-color: var(--accent); outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: -1px; }
  :global(.chat-attach) { display: grid; place-items: center; flex: 0 0 auto; width: 34px; height: 34px; border: 0; border-radius: 9px; background: transparent; color: var(--muted); cursor: pointer; }
  :global(.chat-attach:hover) { background: var(--surface-sunken); color: var(--ink); }
  .chat-textarea { flex: 1; min-width: 0; min-height: 34px; max-height: 140px; padding: 7px 4px; border: 0; background: transparent; color: var(--ink); font-size: 13px; line-height: 1.5; resize: none; outline: none; }
  .chat-textarea::placeholder { color: var(--muted); }
  .chat-textarea:disabled { opacity: .6; }
  :global(.chat-send) { display: grid; place-items: center; flex: 0 0 auto; width: 36px; height: 36px; border: 0; border-radius: 10px; background: var(--brand-gradient); color: var(--brand-on-gradient, #fff); cursor: pointer; transition: background-color .15s ease, opacity .15s ease; }
  :global(.chat-send:hover:not(:disabled)) { background: var(--brand-gradient); }
  :global(.chat-send:disabled) { opacity: .45; cursor: not-allowed; }
  :global(.chat-send.stop) { background: color-mix(in srgb, var(--chart-critical) 85%, var(--ink)); }

  @media (max-width: 920px) {
    .chat-shell { grid-template-columns: 1fr; height: auto; min-height: 70svh; }
    .chat-history { border-right: 0; border-bottom: 1px solid var(--line); max-height: 180px; }
    .chat-history-list { max-height: 90px; }
    .chat-suggestions { grid-template-columns: 1fr; }
  }
  @media (max-width: 640px) {
    .chat-shell { border-radius: 10px; }
    .chat-toolbar, .chat-messages, .chat-composer-dock { padding-left: 12px; padding-right: 12px; }
    .chat-bubble { max-width: 90%; }
  }
</style>
