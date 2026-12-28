import { For, Show, createSignal } from 'solid-js';
import { Search } from 'lucide-solid';
import { currentPathname } from '../../lib/browser';
import { copyText } from '../../lib/clipboard';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import type { DashboardPage } from '../../lib/navigation';
import { DASHBOARD_VERSION } from '../../lib/version';

interface Props {
  tr: Translate;
  onNavigate: (page: DashboardPage) => void;
  onDocs?: () => void;
}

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

export default function NotFoundPageSolid(props: Props) {
  const path = currentPathname();
  const [query, setQuery] = createSignal('');
  const onDocs = () => props.onDocs?.();
  const visible = () => suggestions.filter((item) => !query().trim() || `${props.tr(item.label)} ${item.hint}`.toLowerCase().includes(query().trim().toLowerCase()));

  async function copyPath(): Promise<void> {
    try {
      if (!(await copyText(path))) throw new Error('clipboard unavailable');
      showDashboardToast(props.tr('Copied to clipboard'));
    } catch {
      showDashboardToast(props.tr('Copy failed'));
    }
  }

  function open(item: { page: DashboardPage | null }): void {
    if (item.page) props.onNavigate(item.page);
    else onDocs();
  }

  return (
    <main class="grid min-h-screen place-items-center bg-[radial-gradient(900px_420px_at_50%_-10%,var(--accent-tint),transparent_65%),var(--paper)] px-4 py-7">
      <section class="box-border grid w-full max-w-[720px] gap-[18px] rounded-2xl border border-[var(--rule)] bg-[var(--surface)] px-7 pb-6 pt-[26px] shadow-[var(--shadow)] max-[560px]:px-4 max-[560px]:py-5" aria-labelledby="nf-title">
        <div class="flex items-center justify-between gap-2.5">
          <span class="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]"><span class="grid size-[26px] place-items-center rounded-[7px] bg-[var(--solid)] font-mono text-[10px] font-bold text-[var(--solid-ink)]">EX</span>ExoRoute <small class="font-normal text-[var(--ink-2)]">v{DASHBOARD_VERSION}</small></span>
          <button class="btn btn--sm btn--ghost" type="button" onClick={onDocs}>{props.tr('Documentation')}</button>
        </div>

        <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-[22px] max-[560px]:grid-cols-1 max-[560px]:gap-3"><div class="font-mono text-[clamp(64px,14vw,104px)] font-semibold leading-[0.9] tracking-[-0.06em] text-[var(--ink)]">4<span class="text-[var(--accent)]">0</span>4</div><div><h1 id="nf-title" class="text-[22px] font-semibold leading-[1.25]">{props.tr('Page not found')}</h1><p class="mt-1.5 text-[13px] leading-[1.6] text-[var(--ink-2)]">{props.tr('The address {path} does not exist.', { path })}</p></div></div>

        <div class="flex min-w-0 items-center gap-2 rounded-[9px] border border-dashed border-[var(--rule)] bg-[var(--surface-2)] p-2.5 font-mono text-xs"><span class="muted">{props.tr('Request')}</span><code class="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{path}</code><button class="btn btn--sm" type="button" onClick={() => void copyPath()}>{props.tr('Copy')}</button></div>

        <div>
          <label class="small muted" for="nf-search">{props.tr('Search requests')}</label>
          <div class="flex items-center gap-2 rounded-[10px] border border-[var(--rule)] bg-[var(--surface)] p-[6px_6px_6px_12px] focus-within:border-[var(--accent)] focus-within:shadow-[0_0_0_3px_var(--accent-tint)]"><Search class="size-4 flex-none text-[var(--ink-2)]" aria-hidden="true" /><input id="nf-search" class="h-8 min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none" type="search" value={query()} onInput={(event) => setQuery(event.currentTarget.value)} placeholder={props.tr('Search requests')} autocomplete="off" /></div>
          <div class="mt-2 grid gap-0.5" role="listbox" aria-label={props.tr('Page not found')}>
            <For each={visible()}>{(item) => <button type="button" class="flex w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--hover)]" onClick={() => open(item)}><span class="grid min-w-0 flex-1 gap-px"><strong>{props.tr(item.label)}</strong><small class="text-[11.5px] text-[var(--ink-2)]">{item.hint}</small></span><code>→</code></button>}</For>
            <Show when={!visible().length}><p class="p-2.5 text-center text-xs text-[var(--ink-2)]">{props.tr('No matching requests')}</p></Show>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 border-t border-[var(--rule)] pt-3.5"><button class="btn btn--solid btn--sm" type="button" onClick={() => props.onNavigate('overview')}>{props.tr('Back to overview')}</button><button class="btn btn--sm" type="button" onClick={onDocs}>{props.tr('Documentation')}</button><button class="btn btn--sm" type="button" onClick={() => props.onNavigate('help')}>{props.tr('Help Center')}</button><button class="btn btn--sm" type="button" onClick={() => props.onNavigate('requests')}>{props.tr('Requests')}</button></div>
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11.5px] text-[var(--ink-2)]"><span>HTTP 404</span><span>·</span><span>ExoRoute</span></div>
      </section>
    </main>
  );
}
