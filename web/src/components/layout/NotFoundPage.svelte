<script lang="ts">
  import { currentPathname } from '../../lib/browser';
  import { copyText } from '../../lib/clipboard';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import type { Translate } from '../../lib/format';
  import type { DashboardPage } from '../../lib/navigation';
  import { DASHBOARD_VERSION } from '../../lib/version';

  interface Props { tr: Translate; onNavigate: (page: DashboardPage) => void; onDocs?: () => void }
  let { tr, onNavigate, onDocs = () => {} }: Props = $props();
  const path = $state(currentPathname());
  let query = $state('');

  const suggestions: Array<{ label: string; page: DashboardPage | null; hint: string }> = [
    { label: 'Overview', page: 'overview', hint: '/overview' },
    { label: 'Providers', page: 'providers', hint: '/providers' },
    { label: 'Combos', page: 'combos', hint: '/combos' },
    { label: 'Proxies', page: 'proxies', hint: '/proxies' },
    { label: 'Quota', page: 'quota', hint: '/quota' },
    { label: 'Requests', page: 'requests', hint: '/requests' },
    { label: 'Chat', page: 'chat', hint: '/chat' },
    { label: 'API keys', page: 'api-keys', hint: '/api-keys' },
    { label: 'Settings', page: 'settings', hint: '/settings' },
    { label: 'Help Center', page: 'help', hint: '/help' },
    { label: 'Documentation', page: null, hint: '/docs' },
  ];
  const visible = $derived(suggestions.filter((item) => !query.trim() || `${tr(item.label)} ${item.hint}`.toLowerCase().includes(query.trim().toLowerCase())));

  async function copyPath(): Promise<void> {
    try {
      if (!(await copyText(path))) throw new Error('clipboard unavailable');
      showDashboardToast(tr('Copied to clipboard'));
    } catch {
      showDashboardToast(tr('Copy failed'));
    }
  }
  function open(item: { page: DashboardPage | null }): void {
    if (item.page) onNavigate(item.page);
    else onDocs();
  }
</script>

<main class="nf-screen">
  <section class="nf-card" aria-labelledby="nf-title">
    <div class="nf-top">
      <span class="nf-brand"><span class="nf-brand-mark">EX</span>ExoRoute <small>v{DASHBOARD_VERSION}</small></span>
      <button class="btn btn--sm btn--ghost" type="button" onclick={onDocs}>{tr('Documentation')}</button>
    </div>

    <div class="nf-main"><div class="nf-code" aria-hidden="true">4<span>0</span>4</div><div class="nf-copy"><h1 id="nf-title">{tr('Page not found')}</h1><p>{tr('The address {path} does not exist.', { path })}</p></div></div>

    <div class="nf-path"><span class="muted">{tr('Request')}</span><code>{path}</code><button class="btn btn--sm" type="button" onclick={() => void copyPath()}>{tr('Copy')}</button></div>

    <div>
      <label class="small muted" for="nf-search">{tr('Search requests')}</label>
      <div class="nf-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></svg><input id="nf-search" type="search" bind:value={query} placeholder={tr('Search requests')} autocomplete="off" /></div>
      <div class="nf-results" role="listbox" aria-label={tr('Page not found')}>
        {#each visible as item (item.hint)}<button type="button" class="nf-result" onclick={() => open(item)}><span><strong>{tr(item.label)}</strong><small>{item.hint}</small></span><code>→</code></button>{/each}
        {#if !visible.length}<p class="nf-empty">{tr('No matching requests')}</p>{/if}
      </div>
    </div>

    <div class="nf-quick"><button class="btn btn--solid btn--sm" type="button" onclick={() => onNavigate('overview')}>{tr('Back to overview')}</button><button class="btn btn--sm" type="button" onclick={onDocs}>{tr('Documentation')}</button><button class="btn btn--sm" type="button" onclick={() => onNavigate('help')}>{tr('Help Center')}</button><button class="btn btn--sm" type="button" onclick={() => onNavigate('requests')}>{tr('Requests')}</button></div>
    <div class="nf-foot"><span>HTTP 404</span><span>·</span><span>ExoRoute</span></div>
  </section>
</main>

<style>
  .nf-screen { min-height: 100vh; display: grid; place-items: center; padding: 28px 16px; background: radial-gradient(900px 420px at 50% -10%, var(--accent-tint), transparent 65%), var(--paper); }
  .nf-card { width: min(720px, 100%); padding: 26px 28px 24px; border: 1px solid var(--rule); border-radius: 16px; background: var(--surface); box-shadow: var(--shadow); display: grid; gap: 18px; }
  .nf-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .nf-brand { display: inline-flex; align-items: center; gap: 8px; color: var(--ink); font-size: 14px; font-weight: 600; }
  .nf-brand-mark { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; background: var(--solid); color: var(--solid-ink); font: 700 10px var(--mono); }
  .nf-main { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 22px; align-items: center; }
  .nf-code { font: 600 clamp(64px, 14vw, 104px)/0.9 var(--mono); letter-spacing: -0.06em; color: var(--ink); }
  .nf-code span { color: var(--accent); }
  .nf-copy h1 { font-size: 22px; font-weight: 600; line-height: 1.25; }
  .nf-copy p { margin-top: 6px; color: var(--ink-2); font-size: 13px; line-height: 1.6; }
  .nf-path { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px dashed var(--rule); border-radius: 9px; background: var(--surface-2); font: 12px var(--mono); }
  .nf-path code { flex: 1; min-width: 0; overflow-x: auto; white-space: nowrap; }
  .nf-search { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border: 1px solid var(--rule); border-radius: 10px; background: var(--surface); }
  .nf-search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-tint); }
  .nf-search svg { width: 16px; height: 16px; flex: none; color: var(--ink-2); }
  .nf-search input { flex: 1; min-width: 0; height: 32px; border: 0; background: none; outline: none; font: inherit; font-size: 13px; }
  .nf-results { display: grid; gap: 2px; margin-top: 8px; }
  .nf-result { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 0; border-radius: 8px; background: none; text-align: left; cursor: pointer; color: var(--ink); }
  .nf-result:hover { background: var(--hover); }
  .nf-result span { flex: 1; min-width: 0; display: grid; gap: 1px; }
  .nf-result small { color: var(--ink-2); font-size: 11.5px; }
  .nf-empty { padding: 10px; color: var(--ink-2); font-size: 12.5px; text-align: center; }
  .nf-quick { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 14px; border-top: 1px solid var(--rule); }
  .nf-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; color: var(--ink-2); font-size: 11.5px; }
  @media (max-width: 560px) { .nf-main { grid-template-columns: 1fr; gap: 12px; } .nf-card { padding: 20px 16px; } }
</style>
