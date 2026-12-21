<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { onDestroy, onMount } from 'svelte';
  import Input from '../../components/ui/Input.svelte';
  import type { DashboardPage } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { formatUptime } from '../../lib/format';
  import DiagnosticPreview from './DiagnosticPreview.svelte';
  import { createHelpStore } from './help.store.svelte';
  import { DASHBOARD_VERSION } from '../../lib/version';

  interface Props { tr: Translate; locale: Locale; onNavigate: (page: DashboardPage) => void }
  let { tr, locale, onNavigate }: Props = $props();
  const store = createHelpStore(() => tr, () => locale);
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); });

  const protocols = [
    { method: 'POST', path: '/v1/chat/completions', label: 'Chat Completions' },
    { method: 'POST', path: '/v1/responses', label: 'Responses' },
    { method: 'POST', path: '/v1/messages', label: 'Anthropic Messages' },
    { method: 'GET', path: '/v1/models', label: 'Models' },
  ];
  const cardRoot = "flex min-w-0 flex-col gap-[2px] rounded-[10px] border border-[var(--rule)] bg-surface";
  const cardHead = "flex min-w-0 items-start justify-between gap-[10px]";
  const searchInput = "text-[14px]! text-[var(--ink)]! placeholder:text-[var(--ink-2)]";
  const linkRow = "group/hlink flex min-w-0 items-center gap-2.5 rounded-xl border-0 bg-transparent p-2.5 text-left text-ink no-underline transition-colors duration-150 hover:bg-[var(--surface-2)] [&>span:nth-child(2)]:flex [&>span:nth-child(2)]:min-w-0 [&>span:nth-child(2)]:flex-1 [&>span:nth-child(2)]:flex-col [&>span:nth-child(2)]:gap-px [&_.help-arrow]:text-muted [&_.help-arrow]:transition-[color,transform] [&_.help-arrow]:duration-150 hover:[&_.help-arrow]:translate-x-1 hover:[&_.help-arrow]:text-accent";
</script>

<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
  <div>
    <h1 class="text-[26px] font-semibold leading-[1.2] tracking-[-0.02em]">{tr('Help Center')}</h1>
    <p class="mt-[6px]! max-w-[72ch] text-[15px] text-[var(--ink-2)]">{tr('Guides, troubleshooting, and system status for your ExoRoute gateway.')}</p>
  </div>
  <div class="flex flex-wrap gap-[8px]">
    <Button type="button" onclick={store.copyDiagnostics}>
      <span><svg class="icon"><use href="#i-clipboard" /></svg></span>
      <span>{tr('Copy diagnostics')}</span>
    </Button>
  </div>
</div>

{#if store.loadError}<p class="m-0 rounded-lg border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-[var(--fail-bg)] px-[11px] py-[9px] text-[12px] leading-[1.45] text-[var(--fail)]" role="alert">{store.loadError}</p>{/if}

<div class="grid [align-items:start] gap-[18px] min-[1001px]:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
  <section class="grid gap-[14px] rounded-[10px] border border-[var(--rule)] bg-surface p-5 max-[760px]:[grid-template-columns:minmax(0,1fr)]" aria-label={tr('Gateway endpoint')}>
    <div class="grid size-[42px] shrink-0 place-items-center rounded-[13px] bg-[var(--accent-tint)] text-[var(--accent)] [&_.icon]:size-5!"><svg class="icon" aria-hidden="true"><use href="#i-server" /></svg></div>
    <div class="flex min-w-0 flex-1 flex-col gap-1.5 [&>p]:m-0 [&>p]:text-[12.5px] [&>p]:leading-[1.5] [&>p]:text-[var(--ink-2)]">
      <div class="flex flex-wrap items-center gap-[10px]">
        <strong class="text-[13px] font-bold text-[var(--ink)]">{tr('Gateway endpoint')}</strong>
        <span class="inline-flex items-center gap-1.5 rounded-full ps-[6px] pe-[8px] py-0.5 text-[14px] font-semibold {store.gatewayStatus === 'unavailable' ? 'bg-[var(--fail-bg)] text-[var(--fail)]' : 'bg-[var(--ok-bg)] text-[var(--ok)]'}">
          <span class="size-[7px] shrink-0 rounded-full bg-current {store.gatewayStatus === 'unavailable' ? '' : 'animate-[help-pulse_2.2s_ease-in-out_infinite]'}" aria-hidden="true"></span>
          {store.gatewayStatus === 'running'
            ? tr('Running')
            : store.gatewayStatus === 'unavailable'
              ? tr('Gateway unavailable')
              : '—'}
        </span>
      </div>
      <p>{tr('Point any OpenAI- or Anthropic-compatible client at this base URL, then send the matching protocol path.')}</p>
      <div class="mt-0.5 flex flex-wrap items-center gap-[10px]">
        <code class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-[10px] border border-[var(--rule)] bg-[var(--surface-2)] px-[10px] py-[8px] font-mono text-[12.5px] text-[var(--ink)]">{store.endpointUrl}</code>
        <Button class="h-[38px]! rounded-[10px]! px-3.5! {store.endpointCopied ? 'bg-[var(--ok-bg)]! text-[var(--ok)]!' : ''}" type="button" onclick={store.copyEndpoint}>
          <svg class="icon" aria-hidden="true"><use href={store.endpointCopied ? '#i-check' : '#i-copy'} /></svg>{store.endpointCopied ? tr('Copied') : tr('Copy')}
        </Button>
        <Button class="h-[38px]!" type="button" disabled={store.pinging} onclick={store.pingGateway}>{store.pinging ? tr('Testing…') : tr('Check endpoint')}{store.pingMs != null ? ` · ${store.pingMs < 0 ? tr('Unavailable') : store.pingMs + ' ms'}` : ''}</Button>
      </div>
      <div class="mt-1.5 grid grid-cols-4 gap-[8px] [&>*]:min-w-0">
        {#each protocols as item (item.path)}
          <button
            type="button"
            class="group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-[10px] border border-[var(--rule)] bg-surface px-3 py-2.5 text-left transition-colors duration-150 hover:border-accent hover:bg-[var(--surface-2)]"
            aria-label={`${item.method} ${store.endpointBase}${item.path}`}
            onclick={() => (store.selectedProtocol = store.selectedProtocol === item.path ? null : item.path)}
          >
            <span class="flex min-w-0 items-center gap-2">
              <span class="shrink-0 rounded-[5px] px-[4px] py-px font-mono text-[11px] font-bold {item.method === 'GET' ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : 'bg-[var(--accent-tint)] text-[var(--accent)]'}">{item.method}</span>
              <code class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11.5px] text-[var(--ink)]">{item.path}</code>
              <svg class="icon size-3.5! shrink-0 text-[var(--ink-2)] opacity-0 transition-opacity duration-150 group-hover:opacity-100" aria-hidden="true"><use href="#i-copy" /></svg>
            </span>
            <span class="text-[14px] leading-[1.55] text-[var(--ink-2)]">{tr(item.label)}</span>
          </button>
        {/each}
      </div>
      {#if store.selectedProtocolInfo}
        <div class="grid gap-[8px] rounded-[10px] border border-[var(--rule)] bg-surface p-[10px] text-[12px] text-[var(--ink-2)]"><strong class="text-[var(--ink)]">{store.selectedProtocolInfo.method} {store.endpointBase}{store.selectedProtocolInfo.path}</strong><pre class="overflow-auto whitespace-pre-wrap font-mono text-[11.5px]">{store.selectedProtocolInfo.auth}</pre><Button type="button" onclick={() => void store.copyValue(`${store.endpointBase}${store.selectedProtocolInfo!.path}`, tr('Endpoint copied'))}>{tr('Copy')}</Button></div>
      {:else}<p class="text-[12px]! leading-[18px]!">{tr('Select a protocol tile to view its full URL, headers and cURL example.')}</p>{/if}
    </div>
  </section>

  <section class="grid grid-cols-1 gap-[10px] sm:grid-cols-2 lg:grid-cols-3" aria-label={tr('System info')}>
    <article class="flex min-w-0 flex-col gap-1 rounded-[12px] border border-[var(--rule)] bg-surface px-3.5 py-3">
      <span class="text-[11px] font-medium uppercase leading-tight tracking-[0.04em] text-[var(--ink-2)]">{tr('Uptime')}</span>
      <strong class="text-2xl font-semibold leading-tight tabular-nums text-[var(--ink)]">{store.overview ? formatUptime(store.overview.uptime_seconds, tr) : '—'}</strong>
      <small class="text-[12px] leading-[16px] text-[var(--ink-2)]">{tr('Current process')}</small>
    </article>
    <article class="flex min-w-0 flex-col gap-1 rounded-[12px] border border-[var(--rule)] bg-surface px-3.5 py-3">
      <span class="text-[11px] font-medium uppercase leading-tight tracking-[0.04em] text-[var(--ink-2)]">{tr('Requests')}</span>
      <strong class="text-2xl font-semibold leading-tight tabular-nums text-[var(--ink)]">{store.overview ? store.overview.request_count.toLocaleString() : '—'}</strong>
      <small class="text-[12px] leading-[16px] text-[var(--ink-2)]">{tr('Request log retention stored in LMDB.')}</small>
    </article>
    <article class="flex min-w-0 flex-col gap-1 rounded-[12px] border border-[var(--rule)] bg-surface px-3.5 py-3">
      <span class="text-[11px] font-medium uppercase leading-tight tracking-[0.04em] text-[var(--ink-2)]">{tr('Success rate')}</span>
      <strong class="text-2xl font-semibold leading-tight tabular-nums text-[var(--ink)]">{store.successRate}</strong>
      <small class="text-[12px] leading-[16px] text-[var(--ink-2)]">{tr('Last 24 hours')}</small>
    </article>
    <article class="flex min-w-0 flex-col gap-1 rounded-[12px] border border-[var(--rule)] bg-surface px-3.5 py-3">
      <span class="text-[11px] font-medium uppercase leading-tight tracking-[0.04em] text-[var(--ink-2)]">{tr('Average latency')}</span>
      <strong class="text-2xl font-semibold leading-tight tabular-nums text-[var(--ink)]">{store.latency}</strong>
      <small class="text-[12px] leading-[16px] text-[var(--ink-2)]">{tr('Last 24 hours')}</small>
    </article>
    <article class="flex min-w-0 flex-col gap-1 rounded-[12px] border border-[var(--rule)] bg-surface px-3.5 py-3">
      <span class="text-[11px] font-medium uppercase leading-tight tracking-[0.04em] text-[var(--ink-2)]">{tr('Providers')}</span>
      <strong class="text-2xl font-semibold leading-tight tabular-nums text-[var(--ink)]">{store.overview ? store.overview.provider_count : '—'}</strong>
      <small class="text-[12px] leading-[16px] text-[var(--ink-2)]">{store.overview ? tr('{count} combos configured', { count: store.overview.combo_count }) : tr('Configured upstreams')}</small>
    </article>
    <article class="flex min-w-0 flex-col gap-1 rounded-[12px] border border-[var(--rule)] bg-surface px-3.5 py-3">
      <span class="text-[11px] font-medium uppercase leading-tight tracking-[0.04em] text-[var(--ink-2)]">{tr('Storage')}</span>
      <strong class="text-2xl font-semibold leading-tight tabular-nums text-[var(--ink)]">LMDB</strong>
      <small class="text-[12px] leading-[16px] text-[var(--ink-2)]">{tr('Local embedded environment')}</small>
    </article>
  </section>

  <section class="rounded-[10px] border border-[var(--rule)] bg-surface p-3" aria-label={tr('Configuration health')}>
    <div class="text-[15px] font-semibold [&>h2]:text-[22.5px] [&>h2]:font-bold [&>h2]:leading-[1.55]"><h2>{tr('Configuration health')}</h2><span class="rounded-[4px] text-[11px] font-medium {store.health && store.health.keyless === 0 && store.health.apiKeys > 0 ? 'text-[var(--ok)]' : 'text-[var(--ink)]'}">{store.health && store.health.keyless === 0 && store.health.apiKeys > 0 ? tr('Checks passed') : tr('Needs attention')}</span></div>
    <div class="gap-0 [&>*]:border-b [&>*]:border-b-[var(--rule)] [&>*]:px-0 [&>*]:py-2 [&>*:last-child]:[border-bottom:0]">
      <button type="button" onclick={() => onNavigate('providers')}><span>{tr('Providers without API keys')}</span><strong>{store.health?.keyless ?? '—'}</strong><span>{tr('Providers')} →</span></button>
      <button type="button" onclick={() => onNavigate('api-keys')}><span>{tr('Active API keys')}</span><strong>{store.health?.apiKeys ?? '—'}</strong><span>{tr('API keys')} →</span></button>
      <button type="button" onclick={() => onNavigate('requests')}><span>{tr('Error rate')}</span><strong>{store.stats ? (100 - store.stats.success_rate).toFixed(1) + '%' : '—'}</strong><span>{tr('Requests')} →</span></button>
    </div>
  </section>

  <div class="grid grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)] items-start gap-[12px] max-[1100px]:grid-cols-1">
    <section class="flex min-w-0 flex-col rounded-[10px] border border-[var(--rule)] bg-surface" aria-labelledby="help-reference-heading">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div class="min-w-0">
          <h2 id="help-reference-heading" class="m-0 overflow-hidden text-ellipsis whitespace-nowrap text-[21px] font-semibold text-[var(--ink)]">
            {tr('Troubleshooting')}
          </h2>
          <p class="text-[12px] leading-[1.5] text-[var(--ink-2)]">
            {store.query
              ? tr('{count} of {total} topics match your search.', { count: store.matchCount, total: store.topics.length + store.codes.length })
              : tr('Common questions, then the status codes the gateway can return.')}
          </p>
        </div>
        <div class="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-[2px] max-[760px]:w-full max-[760px]:flex-none max-[760px]:justify-start">
          {#if store.visibleTopics.length > 0 && store.visibleCodes.length > 0}
            <div class="flex shrink-0 items-center gap-[2px] rounded-full border border-[var(--rule)] bg-[var(--surface-2)] p-[3px]" role="group" aria-label={tr('Jump to section')}>
              <button type="button" class="rounded-full px-2.5 py-1 text-[14px]! font-medium text-[var(--ink-2)]! transition-colors duration-150 hover:bg-surface hover:text-[var(--ink)]" onclick={() => store.scrollToSection('help-topics')}>{tr('Questions')}</button>
              <button type="button" class="rounded-full px-2.5 py-1 text-[14px]! font-medium text-[var(--ink-2)]! transition-colors duration-150 hover:bg-surface hover:text-[var(--ink)]" onclick={() => store.scrollToSection('help-codes')}>{tr('Status codes')}</button>
            </div>
          {/if}
          <label class="flex min-w-[min(280px,100%)] max-w-[440px] flex-1 items-center gap-[6px] rounded-full border border-[var(--rule)] bg-surface px-[10px] py-[8px] text-[var(--ink-2)] transition-[border-color,box-shadow] duration-150 focus-within:border-accent focus-within:ring-3 focus-within:ring-[var(--accent-tint)] [&_.icon]:size-3.5! [&_.icon]:shrink-0 max-[760px]:w-full max-[760px]:min-w-0 max-[760px]:max-w-none">
            <svg class="icon" aria-hidden="true"><use href="#i-search" /></svg>
            <Input
              type="search"
              bare
              class={searchInput + ' w-full appearance-none border-0 bg-transparent! p-0 outline-none'}
              bind:value={store.query}
              placeholder={tr('Search topics and status codes…')}
              aria-label={tr('Search help topics')}
            />
            {#if store.query}
              <Button class="grid size-[18px]! shrink-0 place-items-center rounded-full! border-0! bg-transparent! p-0! text-[var(--ink-2)]! cursor-pointer hover:bg-[var(--rule)]! hover:text-[var(--ink)]! [&_.icon]:size-[11px]!" type="button" aria-label={tr('Clear search')} onclick={() => (store.query = '')}>
                <svg class="icon" aria-hidden="true"><use href="#i-close" /></svg>
              </Button>
            {/if}
          </label>
        </div>
      </div>

      {#if store.matchCount === 0}
        <div class="flex flex-col items-center gap-[8px] px-4 pt-[24px] pb-[20px] text-center [&>.icon]:size-6! [&>.icon]:text-[var(--ink-2)]">
          <svg class="icon" aria-hidden="true"><use href="#i-search" /></svg>
          <strong class="text-[13px] text-[var(--ink)]">{tr('No topic matches that search.')}</strong>
          <span class="max-w-[340px] text-[12.5px] leading-[1.5] text-[var(--ink-2)]">{tr('Try a status code, a provider name, or a feature such as backup.')}</span>
          <Button type="button" onclick={() => (store.query = '')}>{tr('Clear search')}</Button>
        </div>
      {:else}
        {#if store.visibleTopics.length > 0}
          <h3 id="help-topics" class="mt-3.5 mb-0.5 scroll-mt-4 text-[12px] font-medium uppercase leading-[16px] tracking-wider text-[var(--ink-2)]">{tr('Questions')}</h3>
          <div>
            {#each store.visibleTopics as topic (topic.id)}
              {@const target = topic.target}
              <details class="group/faq border-b border-[var(--rule)] last:border-b-0">
                <summary class="-mx-3 flex cursor-pointer list-none items-center justify-between gap-[12px] rounded-lg px-3 py-3 text-[13px] font-medium text-[var(--ink)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-accent [&::-webkit-details-marker]:hidden">{topic.title}<span class="size-2 shrink-0 rotate-45 border-e-2 border-b-2 border-[var(--ink-2)] transition-transform duration-200 group-open/faq:-rotate-[135deg]"></span></summary>
                <div class="flex flex-col items-start gap-1.5 px-1 pb-3.5 [&>p]:m-0 [&>p]:text-[12.5px] [&>p]:leading-[1.6] [&>p]:text-[var(--ink-2)]">
                  <p>{topic.body}</p>
                  {#if target}
                    <Button type="button" onclick={() => onNavigate(target)}>
                      {tr('Open {page}', { page: tr(store.targetLabel(target)) })} <svg class="icon"><use href="#i-arrow-right" /></svg>
                    </Button>
                  {/if}
                </div>
              </details>
            {/each}
          </div>
        {/if}

        {#if store.visibleCodes.length > 0}
          <h3 id="help-codes" class="mt-3.5 mb-0.5 scroll-mt-4 text-[12px] font-medium uppercase leading-[16px] tracking-wider text-[var(--ink-2)]">{tr('Status codes')}</h3>
          <dl class="mt-1 mb-0 flex flex-col">
            {#each store.visibleCodes as code (code.status)}
              <div class="flex items-baseline gap-3.5 border-b border-[var(--rule)] px-1 py-[8px] last:border-b-0 max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-1">
                <dt class="flex min-w-[132px] shrink-0 items-center gap-[2px] max-[760px]:min-w-0">
                  <span class="inline-grid min-w-[38px] place-items-center rounded-[7px] px-[6px] py-0.5 font-mono text-[11.5px] font-medium {store.statusTone(code.status) === 'critical' ? 'bg-[var(--fail-bg)] text-[var(--fail)]' : store.statusTone(code.status) === 'warn' ? 'bg-[var(--accent-tint)] text-[var(--accent)]' : 'bg-[var(--surface-2)] text-[var(--ink-2)]'}">{code.status}</span>
                  <span class="text-[12.5px] font-medium text-[var(--ink)]">{code.reason}</span>
                </dt>
                <dd class="m-0 text-[12.5px] leading-[1.55] text-[var(--ink-2)]">{code.detail}</dd>
              </div>
            {/each}
          </dl>
        {/if}
      {/if}
    </section>

    <div class="flex flex-col gap-[12px]">
      <section class={cardRoot}>
        <div class={cardHead}><h2 class="text-[21px] font-bold leading-[1.55]">{tr('Common tasks')}</h2></div>
        <div class="mt-1.5 mb-0 flex flex-col gap-[4px]">
          {#each store.guides as guide (guide.title)}
            <Button class={linkRow + ' focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--accent-tint)] [&_.help-arrow]:text-[var(--ink-2)]! hover:[&_.help-arrow]:text-accent! [&>span:nth-child(2)>strong]:text-[13px] [&>span:nth-child(2)>small]:text-[12px]'} type="button" onclick={() => onNavigate(guide.page)}>
              <span class="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent-tint)] text-[var(--accent)] transition-colors duration-200 group-hover/hlink:bg-accent group-hover/hlink:text-accent-contrast [&_.icon]:size-[17px]!"><svg class="icon"><use href={`#${guide.icon}`} /></svg></span>
              <span><strong class="text-[13px] font-medium leading-[1.35]">{guide.title}</strong><small class="text-[12px] leading-[1.35] text-[var(--ink-2)]">{guide.hint}</small></span>
              <svg class="icon help-arrow size-[15px]!"><use href="#i-arrow-right" /></svg>
            </Button>
          {/each}
        </div>
      </section>

      <section class={cardRoot}>
        <div class={cardHead}><h2 class="text-[21px] font-bold leading-[1.55]">{tr('Documentation')}</h2></div>
        <div class="mt-1.5 mb-0 flex flex-col gap-[4px]">
          {#each store.docsLinks as link (link.title)}
            <a class={linkRow} href={link.href}>
              <span class="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent-tint)] text-[var(--accent)] transition-colors duration-200 group-hover/hlink:bg-accent group-hover/hlink:text-accent-contrast [&_.icon]:size-[17px]!"><svg class="icon"><use href={`#${link.icon}`} /></svg></span>
              <span><strong class="text-[13px] font-medium leading-[1.35]">{link.title}</strong><small class="text-[12px] leading-[1.35] text-[var(--ink-2)]">{link.hint}</small></span>
              <svg class="icon help-arrow size-[15px]!"><use href="#i-arrow-right" /></svg>
            </a>
          {/each}
        </div>
      </section>

      <a class="rounded-[10px] border border-[var(--rule)] bg-surface text-[12px]! text-[var(--ink-2)]! [&_span]:text-[var(--ink-2)] [&_strong]:text-[var(--ink-2)] [&_small]:text-[var(--ink-2)]" href="/docs"><svg class="icon"><use href="#i-book" /></svg><span><strong>{tr('Documentation')}</strong><small>{tr('API reference and guides')}</small></span><svg class="icon help-arrow"><use href="#i-arrow-right" /></svg></a>
      <section class={cardRoot + ' [&_.page-action]:self-start'}>
        <div class={cardHead}><h2 class="text-[21px] font-bold leading-[1.55]">{tr('System info')}</h2></div>
        <dl class="mt-1.5 mb-2.5 flex flex-col gap-[6px] [&>div]:flex [&>div]:justify-between [&>div]:gap-[12px] [&>div]:rounded-[10px] [&>div]:bg-[var(--surface-2)] [&>div]:px-[8px] [&>div]:py-2 [&>div]:text-[12.5px] [&_dd]:m-0 [&_dd]:overflow-hidden [&_dd]:text-ellipsis [&_dd]:whitespace-nowrap [&_dd]:font-mono [&_dd]:text-[11.5px] [&_dd]:font-semibold [&_dd]:text-[var(--ink)] [&_dt]:text-[var(--ink-2)]">
          <div><dt>{tr('Version')}</dt><dd>{DASHBOARD_VERSION}</dd></div>
          <div><dt>{tr('Endpoint')}</dt><dd>{store.endpointBase}</dd></div>
          <div><dt>{tr('Protocols')}</dt><dd>OpenAI · Anthropic</dd></div>
          <div><dt>{tr('Database')}</dt><dd>LMDB</dd></div>
          <div><dt>{tr('Dropped request logs')}</dt><dd>{store.overview ? store.overview.dropped_request_logs.toLocaleString() : '—'}</dd></div>
        </dl>
        <Button class="self-start" type="button" onclick={store.copyDiagnostics}>
          <svg class="icon" aria-hidden="true"><use href="#i-clipboard" /></svg>{tr('Copy diagnostics')}
        </Button>
      </section>
    </div>
  </div>
<DiagnosticPreview {tr} report={store.report} open={store.previewOpen} onClose={() => (store.previewOpen = false)} />
</div>
