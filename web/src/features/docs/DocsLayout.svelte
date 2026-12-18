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

