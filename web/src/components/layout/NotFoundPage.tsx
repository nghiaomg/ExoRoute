import { For, Show, createSignal } from 'solid-js';
import { Search } from 'lucide-solid';
import { currentPathname } from '../../lib/browser/browser';
import { copyText } from '../../lib/browser/clipboard';
import { showDashboardToast } from '../../lib/ui/dashboard-ui';
import type { Translate } from '../../lib/format';
import { pagePaths, type DashboardPage } from '../../lib/navigation/navigation';
import { DASHBOARD_VERSION } from '../../lib/release/version';
import { buttonClass } from '../ui/button-classes';

interface Props {
  tr: Translate;
  onNavigate: (page: DashboardPage) => void;
  onDocs?: () => void;
}

const suggestions: Array<{ label: string; page: DashboardPage | null }> = [
  { label: 'Overview', page: 'overview' },
  { label: 'Providers', page: 'providers' },
  { label: 'Combos', page: 'combos' },
  { label: 'Proxies', page: 'proxies' },
  { label: 'Quota', page: 'quota' },
  { label: 'Requests', page: 'requests' },
  { label: 'Chat', page: 'chat' },
  { label: 'API keys', page: 'api-keys' },
  { label: 'Settings', page: 'settings' },
  { label: 'Help Center', page: 'help' },
  { label: 'Documentation', page: null },
];

const hintFor = (item: { page: DashboardPage | null }): string => pagePaths[item.page ?? 'docs'];

export default function NotFoundPageSolid(props: Props) {
  const path = currentPathname();
  const [query, setQuery] = createSignal('');
  const onDocs = () => props.onDocs?.();
  const visible = () => suggestions.filter((item) => !query().trim() || `${props.tr(item.label)} ${hintFor(item)}`.toLowerCase().includes(query().trim().toLowerCase()));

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
      <section class="box-border grid w-full max-w-180 gap-4.5 rounded-2xl border border-rule bg-surface px-7 pb-6 pt-6.5 shadow-[var(--shadow)] max-[560px]:px-4 max-[560px]:py-5" aria-labelledby="nf-title">
        <div class="flex items-center justify-between gap-2.5">
          <span class="inline-flex items-center gap-2 text-sm font-semibold text-ink"><span class="grid size-6.5 place-items-center rounded-control bg-[var(--solid)] font-mono text-micro font-bold text-[var(--solid-ink)]">EX</span>ExoRoute <small class="font-normal text-muted">v{DASHBOARD_VERSION}</small></span>
          <button class={buttonClass('ghost', 'sm')} type="button" onClick={onDocs}>{props.tr('Documentation')}</button>
        </div>

        <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-5.5 max-[560px]:grid-cols-1 max-[560px]:gap-3"><div class="font-mono text-[clamp(64px,14vw,104px)] font-semibold leading-[0.9] tracking-[-0.06em] text-ink">4<span class="text-accent">0</span>4</div><div><h1 id="nf-title" class="text-[22px] font-semibold leading-[1.25]">{props.tr('Page not found')}</h1><p class="mt-1.5 text-body leading-[1.6] text-muted">{props.tr('The address {path} does not exist.', { path })}</p></div></div>

        <div class="flex min-w-0 items-center gap-2 rounded-[9px] border border-dashed border-rule bg-surface-sunken p-2.5 font-mono text-xs"><span class="text-muted">{props.tr('Request')}</span><code class="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{path}</code><button class={buttonClass('default', 'sm')} type="button" onClick={() => void copyPath()}>{props.tr('Copy')}</button></div>

        <div>
          <label class="text-[12px] text-muted" for="nf-search">{props.tr('Search requests')}</label>
          <div class="flex items-center gap-2 rounded-[10px] border border-rule bg-surface py-1.5 pe-1.5 ps-3 focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-tint)]"><Search class="size-4 flex-none text-muted" aria-hidden="true" /><input id="nf-search" class="h-8 min-w-0 flex-1 border-0 bg-transparent text-body outline-none" type="search" value={query()} onInput={(event) => setQuery(event.currentTarget.value)} placeholder={props.tr('Search requests')} autocomplete="off" /></div>
          <div class="mt-2 grid gap-0.5" role="listbox" aria-label={props.tr('Page not found')}>
            <For each={visible()}>{(item) => <button type="button" class="flex w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-ink transition-colors hover:bg-hover" onClick={() => open(item)}><span class="grid min-w-0 flex-1 gap-px"><strong>{props.tr(item.label)}</strong><small class="text-caption text-muted">{hintFor(item)}</small></span><code>→</code></button>}</For>
            <Show when={!visible().length}><p class="p-2.5 text-center text-xs text-muted">{props.tr('No matching requests')}</p></Show>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 border-t border-rule pt-3.5"><button class={buttonClass('solid', 'sm')} type="button" onClick={() => props.onNavigate('overview')}>{props.tr('Back to overview')}</button><button class={buttonClass('default', 'sm')} type="button" onClick={onDocs}>{props.tr('Documentation')}</button><button class={buttonClass('default', 'sm')} type="button" onClick={() => props.onNavigate('help')}>{props.tr('Help Center')}</button><button class={buttonClass('default', 'sm')} type="button" onClick={() => props.onNavigate('requests')}>{props.tr('Requests')}</button></div>
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-caption text-muted"><span>HTTP 404</span><span>·</span><span>ExoRoute</span></div>
      </section>
    </main>
  );
}
