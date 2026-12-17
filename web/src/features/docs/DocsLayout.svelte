<script lang="ts">
  import { copyText } from '../../lib/clipboard';
  import Button from '../../components/ui/Button.svelte';
  import Input from '../../components/ui/Input.svelte';
  import SelectOptions from '../../components/ui/SelectOptions.svelte';
  import LanguageSelect from '../../components/layout/LanguageSelect.svelte';
  import { Copy, Menu, Moon, Sun, Terminal, X } from '@lucide/svelte';
  import { t, type Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import type { DocsPage, Page } from '../../lib/navigation';
  import { THEMES, type ThemeId, type ThemePreference } from '../../lib/theme';
  import { docsCopy } from './docsCopy';
  import { DASHBOARD_VERSION } from '../../lib/version';
  interface Preferences { locale: Locale; theme: ThemeId; themePreference: ThemePreference; scheme: 'light' | 'dark'; setLocale: (locale: Locale) => void; setTheme: (theme: ThemeId) => void; setThemePreference: (p: ThemePreference) => void }
  interface Props { page: DocsPage; locale: Locale; preferences: Preferences; providerCount?: number; gatewayAddress?: string; onNavigate: (page: Page) => void; onExitDocs: () => void; children?: import('svelte').Snippet }
  let { page, locale, preferences, providerCount = 0, gatewayAddress = '127.0.0.1:8686', onNavigate, onExitDocs, children }: Props = $props();
  let tr: Translate = $derived((key, vars) => t(locale, key, vars));
  const themeItems = $derived([
    { label: tr('System theme'), value: 'system' },
    ...THEMES.map((theme) => ({ label: theme.name, value: theme.id })),
  ]);
  let copy = $derived(docsCopy(locale));
  let menuOpen = $state(false);
  let query = $state('');
  const navigation: ReadonlyArray<DocsPage> = ['docs', 'docs-quickstart', 'docs-integrations', 'docs-reference'];
  const ordered: ReadonlyArray<DocsPage> = ['docs-quickstart', 'docs-integrations', 'docs-reference'];
  const visible = $derived(navigation.filter((item) => {
    const q = query.trim().toLowerCase();
    return !q || `${copy.nav[item].label} ${copy.nav[item].description}`.toLowerCase().includes(q);
  }));
  const activeNav = $derived(copy.nav[page]);
  const currentIndex = $derived(Math.max(0, ordered.indexOf(page)));
  const previous = $derived(currentIndex > 0 ? ordered[currentIndex - 1] : null);
  const next = $derived(currentIndex < ordered.length - 1 ? ordered[currentIndex + 1] : null);
  function pathFor(nextPage: DocsPage): string { return nextPage === 'docs' ? '/docs' : `/${nextPage.replace('docs-', 'docs/')}`; }
  function navigate(event: MouseEvent, target: DocsPage): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); menuOpen = false; onNavigate(target);
  }
  async function copyBaseUrl(): Promise<void> {
    const baseUrl = `http://${gatewayAddress}/v1`;
    try { if (!(await copyText(baseUrl))) throw new Error('clipboard unavailable'); showDashboardToast(`${copy.shell.copied}: ${baseUrl}`); }
    catch { showDashboardToast(copy.shell.copyFailed); }
  }
</script>

<svelte:head>
  <title>{activeNav.label} · ExoRoute</title>
  <meta name="description" content={activeNav.description} />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="docs-layout-workspace">
  {#if menuOpen}<button type="button" class="docs-layout-scrim" aria-label={tr('Close documentation navigation')} onclick={() => (menuOpen = false)}></button>{/if}
  <aside class="docs-layout-sidebar" class:open={menuOpen} aria-label={copy.shell.menu}>
    <div class="docs-layout-sidebar-head">
      <a class="docs-layout-brand" href="/docs" onclick={(e) => navigate(e, 'docs')}><span class="docs-layout-brand-mark">ER</span><strong>ExoRoute</strong><span class="docs-layout-version">{DASHBOARD_VERSION}</span></a>
      <Button class="icon-button docs-layout-close" type="button" aria-label={tr('Close documentation navigation')} onclick={() => (menuOpen = false)}><X size={16} /></Button>
      <Button class="action-button docs-layout-back" type="button" onclick={() => { menuOpen = false; onExitDocs(); }}><span class="button-label">← {copy.shell.backToDashboard}</span></Button>
    </div>
    <label class="docs-layout-search">
      <span class="sr-only">{tr('Search documentation…')}</span>
      <Input type="search" bind:value={query} placeholder={tr('Search documentation…')} ariaLabel={tr('Search documentation…')} />
    </label>
    <nav class="docs-layout-nav" aria-label={copy.shell.menu}>
      {#each visible as item (item)}
        <a href={pathFor(item)} class:active={page === item} aria-current={page === item ? 'page' : undefined} onclick={(event) => navigate(event, item)}>{copy.nav[item].label}</a>
      {:else}<p class="docs-layout-nav-empty">{tr('No matching documentation sections')}</p>{/each}
    </nav>
    <div class="docs-layout-sidebar-foot">
      <span class="docs-layout-gateway-pill"><i></i>{tr('Gateway local-first')} · {gatewayAddress}</span>
      <label class="docs-layout-theme-select"><span class="sr-only">{tr('All themes')}</span><SelectOptions value={preferences.themePreference} items={themeItems} onValueChange={(value) => preferences.setThemePreference(value as ThemePreference)} display={{ ariaLabel: tr('All themes') }} /></label>
    </div>
  </aside>

  <div class="docs-layout-main">
    <header class="docs-layout-topbar">
      <Button class="icon-button docs-layout-menu" type="button" aria-label={tr('Open documentation navigation')} onclick={() => (menuOpen = true)}><Menu size={17} /></Button>
      <div class="docs-layout-breadcrumb"><span>{copy.shell.documentation}</span><span class="crumb-sep">/</span><strong>{activeNav.label}</strong></div>
      <div class="docs-layout-topbar-actions">
        <LanguageSelect locale={preferences.locale} {tr} onLocaleChange={preferences.setLocale} />
        <Button class="icon-button" type="button" aria-label={preferences.scheme === 'light' ? copy.shell.themeDark : copy.shell.themeLight} title={preferences.scheme === 'light' ? copy.shell.themeDark : copy.shell.themeLight} onclick={() => preferences.setTheme(preferences.theme === 'claude-light' ? 'claude-dark' : preferences.theme === 'claude-dark' ? 'claude-light' : preferences.scheme === 'light' ? 'dark' : 'light')}>
          {#if preferences.scheme === 'light'}<Moon size={15} />{:else}<Sun size={15} />{/if}
        </Button>
        <Button class="action-button" type="button" onclick={copyBaseUrl}><Copy size={14} /><span class="button-label">{tr('Copy base URL')}</span></Button>
        <Button class="action-button primary" type="button" onclick={() => onNavigate('chat')}><Terminal size={14} /><span class="button-label">{tr('Try in Chat')}</span></Button>
      </div>
    </header>
    <div class="docs-layout-body">
      <main class="docs-layout-article">
        {@render children?.()}
        {#if previous || next}
          <nav class="docs-layout-pager" aria-label={tr('On this page')}>
            {#if previous}<a class="docs-layout-pager-link prev" href={pathFor(previous)} onclick={(e) => navigate(e, previous)}><span>← {tr('Previous')}</span><strong>{copy.nav[previous].label}</strong></a>{:else}<span></span>{/if}
            {#if next}<a class="docs-layout-pager-link next" href={pathFor(next)} onclick={(e) => navigate(e, next)}><span>{tr('Next')} →</span><strong>{copy.nav[next].label}</strong></a>{/if}
          </nav>
        {/if}
      </main>
      <aside class="docs-layout-outline" aria-label={tr('On this page')}><h2>{tr('On this page')}</h2><a href={pathFor(page)} class:active={true}>{activeNav.label}</a></aside>
    </div>
  </div>
</div>

<style>
  .docs-layout-workspace { display:flex; min-height:100dvh; color:var(--ink); background:var(--canvas); }
  .docs-layout-sidebar { position:sticky; top:0; display:flex; flex-direction:column; width:220px; height:100dvh; flex:0 0 220px; gap: 20px; padding: 22px 16px; border-inline-end:1px solid var(--rule, var(--line)); background:var(--canvas); z-index:30; }
  .docs-layout-sidebar-head { display:grid; gap: 8px; }
  .docs-layout-brand { display:flex; align-items:center; gap: 6px; text-decoration:none; color:var(--ink); }
  .docs-layout-brand-mark { display:grid; place-items:center; width:28px; height:28px; border-radius:8px; background:var(--brand-gradient); color:var(--brand-on-gradient,#fff); font:700 11px var(--font-mono); }
  .docs-layout-version { padding: 2px 4px; border:1px solid var(--rule, var(--line)); border-radius:6px; color:var(--muted); font-size: 11px; }
  :global(.docs-layout-close) { display:none; }
  :global(.docs-layout-back) { width:100%; }
  .docs-layout-search :global(input) { width:100%; padding: 6px 10px; border:1px solid var(--rule, var(--line)); border-radius:8px; background:var(--surface); color:var(--ink); font-size: 13px; }
  .docs-layout-nav { display:grid; gap: 3px; }
  .docs-layout-nav a { display:block; padding: 6px 10px; border-radius:6px; color:var(--ink-2, var(--muted)); font-size: 13px; font-weight:400; text-decoration:none; }
  .docs-layout-nav a:hover { background:var(--surface-sunken); color:var(--ink); }
  .docs-layout-nav a.active { background:transparent; color:var(--ink); font-weight:600; box-shadow:inset 2px 0 0 var(--ink); }
  .docs-layout-nav-empty { color:var(--muted); font-size: 11px; margin: 0; }
  .docs-layout-sidebar-foot { margin-top: auto; display:grid; gap: 6px; padding-top: 8px; border-top:1px solid var(--line); }
  .docs-layout-gateway-pill { display:inline-flex; align-items:center; gap: 4px; color:var(--muted); font-size: 11px; }
  .docs-layout-gateway-pill i { width:6px; height:6px; border-radius:50%; background:var(--chart-good); }
  .docs-layout-theme-select :global(select) { width:100%; padding: 4px 6px; border:1px solid var(--line); border-radius:8px; background:var(--surface-sunken); color:var(--ink); font-size: 11px; }
  .docs-layout-main { flex:1; min-width:0; }
  .docs-layout-topbar { position:sticky; top:0; z-index:20; display:flex; align-items:center; gap: 8px; min-height:62px; padding: 14px 32px; border-bottom:1px solid var(--rule, var(--line)); background:var(--canvas); }
  :global(.docs-layout-menu) { display:none; }
  .docs-layout-breadcrumb { display:flex; align-items:center; gap: 6px; min-width:0; font-size: 12px; color:var(--muted); }
  .docs-layout-breadcrumb strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ink); }
  .crumb-sep { color:var(--muted); }
  .docs-layout-topbar-actions { margin-inline-start:auto; display:flex; align-items:center; gap: 6px; flex-wrap:wrap; justify-content:flex-end; }
  .docs-layout-body { display:grid; grid-template-columns:minmax(0,1fr) 220px; gap: 40px; max-width:1400px; margin: 0 auto; padding: 32px; }
  .docs-layout-article { min-width:0; }
  .docs-layout-outline { display:grid; align-content:start; gap: 4px; padding-inline-start:14px; border-inline-start:1px solid var(--line); }
  .docs-layout-outline h2 { margin: 0 0 4px; color:var(--muted); font-size: 11px; text-transform:uppercase; letter-spacing:.08em; }
  .docs-layout-outline a { color:var(--muted); font-size: 12px; text-decoration:none; }
  .docs-layout-outline a.active { color:var(--accent); font-weight:600; }
  .docs-layout-pager { display:flex; justify-content:space-between; gap: 8px; margin-top: 24px; padding-top: 12px; border-top:1px solid var(--line); }
  .docs-layout-pager-link { display:grid; gap: 3px; min-width:140px; padding: 10px 12px; border:1px solid var(--rule, var(--line)); border-radius:10px; background:var(--surface); color:var(--ink); text-decoration:none; }
  .docs-layout-pager-link.next { text-align:end; }
  .docs-layout-pager-link span { color:var(--muted); font-size: 11px; }
  .docs-layout-scrim { display:none; }
  @media (max-width:1279px){ .docs-layout-outline { display:none; } .docs-layout-body { grid-template-columns:minmax(0,1fr); } }
  @media (max-width:1023px){
    .docs-layout-sidebar { position:fixed; inset-block:0; inset-inline-start:0; transform:translateX(-100%); transition:transform .2s ease; box-shadow:none; }
    .docs-layout-sidebar.open { transform:translateX(0); }
    :global(.docs-layout-close), :global(.docs-layout-menu) { display:grid; }
    .docs-layout-scrim { display:block; position:fixed; inset:0; z-index:25; border:0; background:color-mix(in srgb, var(--ink) 35%, transparent); }
    .docs-layout-body { padding: 14px 12px 32px; }
    .docs-layout-topbar { padding: 6px 8px; }
  }
  @media (max-width:640px){ .docs-layout-topbar-actions :global(.button-label) { display:none; } .docs-layout-topbar-actions { gap: 4px; } }

  :global(:dir(rtl)) .docs-layout-sidebar { transform: translateX(100%); }
  :global(:dir(rtl)) .docs-layout-sidebar.open { transform: translateX(0); }
</style>
