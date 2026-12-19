<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import Dialog from '../../components/ui/Dialog.svelte';
  import SelectSearch from '../../components/ui/SelectSearch.svelte';
  import type { Translate } from '../../lib/format';
  import { createChatStore, type ConnectionState } from './chat.store.svelte';
  import './chat-v2.css';

  interface Props {
    tr: Translate;
    onConnectionChange: (state: ConnectionState) => void;
  }
  let { tr, onConnectionChange }: Props = $props();
  const store = createChatStore(() => tr, (next) => onConnectionChange(next));
  const viaLabel = $derived(store.selectedOption()?.provider_id ?? '');
  onMount(() => { store.loadChatParameters(); void store.loadModels(); });
  onDestroy(() => { store.dispose(); });
</script>

<div class="chat-page">
  <div class="page-heading">
    <div class="heading-copy">
      <h1>{tr('Chat')}</h1>
      <p>{tr('Test models through the gateway before wiring them into production.')}</p>
    </div>
    <div class="heading-actions">
      <button class="action-button chat-parameters-button" type="button" onclick={() => (store.paramsOpen = true)}>
        <span class="button-icon"><svg class="icon"><use href="#i-sliders" /></svg></span>
        <span class="button-label">{tr('Parameters')}</span>
      </button>
      <button class="action-button primary" type="button" onclick={store.newChat}>
        <span class="button-icon"><svg class="icon"><use href="#i-plus" /></svg></span>
        <span class="button-label">{tr('Cuộc trò chuyện mới')}</span>
      </button>
    </div>
  </div>

  <div class="page-surface chat-surface">
    <div class="chat-layout surface">
      <aside class="chat-side" aria-label={tr('Conversations')}>
        <button class="chat-new-btn" type="button" onclick={store.newChat}>
          <svg class="icon"><use href="#i-plus" /></svg>
          <span>{tr('Cuộc trò chuyện mới')}</span>
        </button>
        <div class="chat-sessions">
          {#each store.sessions as session (session.id)}
            <button
              type="button"
              class="chat-session"
              class:active={session.id === store.activeSessionId}
              onclick={() => store.selectSession(session.id)}
            >
              <strong>{session.title}</strong>
              <span>{tr('{label} · {count} messages', { label: session.modelLabel || tr('no model'), count: session.messages.length })}</span>
            </button>
          {:else}
            <div class="chat-empty">
              <p>{tr('No conversations yet.')}</p>
              <small>{tr('Conversations you start appear here.')}</small>
            </div>
          {/each}
        </div>
      </aside>

      <section class="chat-main">
        <div class="chat-model-bar">
          <span class="chat-model-label">{tr('Model')}</span>
          <div class="chat-model-select">
            <SelectSearch
              items={store.modelItems}
              value={store.selectedModel}
              onValueChange={(next) => (store.selectedModel = next)}
              display={{ placeholder: tr('Select a model'), disabled: store.streaming, pill: true, ariaLabel: tr('Select a model'), clearable: false, openOnClick: true, noOptionsText: tr('No models found yet') }}
            />
          </div>
          <span class="chat-via">{viaLabel}</span>
        </div>

        <div class="chat-messages" bind:this={store.messagesEl} aria-live="polite">
          {#if store.messages.length === 0}
            <div class="chat-empty">
              <svg class="icon chat-empty-icon"><use href="#i-video" /></svg>
              <strong>{tr('Start chatting with AI')}</strong>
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
            <div class="chat-msg" class:user={message.role === 'user'} class:assistant={message.role !== 'user'}>
              <div class="chat-bubble" class:error={message.error}>{message.text}{#if message.streaming}<span class="chat-cursor" aria-hidden="true"></span>{/if}</div>
            </div>
          {/each}
        </div>

        <form class="chat-composer" onsubmit={(event) => { event.preventDefault(); void store.send(); }}>
          <button class="icon-action" type="button" title={tr('Attach image')} onclick={() => store.fileInput?.click()}>
            <svg class="icon"><use href="#i-paperclip" /></svg>
          </button>
          <input bind:this={store.fileInput} type="file" accept="image/*" hidden onchange={store.onAttach} />
          <textarea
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
            <button class="chat-stop" type="button" title={tr('Stop generating')} onclick={store.stop}>
              <svg class="icon"><use href="#i-stop" /></svg>
            </button>
          {:else}
            <button class="chat-send" type="submit" title={tr('Send')} disabled={!store.composerText.trim() || !store.selectedModel}>
              <svg class="icon"><use href="#i-send" /></svg>
            </button>
          {/if}
        </form>
      </section>
    </div>
  </div>

  <Dialog copy={{ title: tr('Chat parameters'), kicker: '', closeLabel: tr('Close dialog') }} bind:open={store.paramsOpen}>
    <form onsubmit={(event) => { event.preventDefault(); store.saveChatParameters(); store.paramsOpen = false; showDashboardToast(tr('Parameters applied to the next request')); }}>
      <p class="modal-description">{tr('Applied to the next request through the gateway.')}</p>
      <div class="modal-fields chat-settings-fields">
        <label class="field">
          {tr('Temperature')}
          <input type="range" min="0" max="2" step="0.1" bind:value={store.temperature} />
          <span class="range-value">{store.temperature.toFixed(1)}</span>
        </label>
        <label class="field">
          {tr('Max tokens')}
          <input type="number" min="64" max="128000" step="64" bind:value={store.maxTokens} />
        </label>
        <label class="field prov-field-wide">
          {tr('System prompt')}
          <textarea rows="3" placeholder={tr('You are a helpful routing assistant…')} bind:value={store.systemPrompt}></textarea>
        </label>
        <label class="field chat-check">
          <input type="checkbox" bind:checked={store.streamEnabled} />
          <span>{tr('Stream response (SSE)')}</span>
        </label>
      </div>
      <div class="modal-actions">
        <button class="page-action" type="button" onclick={store.resetChatParameters}>{tr('Reset to defaults')}</button>
        <button class="page-action" type="button" onclick={() => (store.paramsOpen = false)}>{tr('Cancel')}</button>
        <button class="page-action primary" type="submit">{tr('Apply')}</button>
      </div>
    </form>
  </Dialog>
</div>
