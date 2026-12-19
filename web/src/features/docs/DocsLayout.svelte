<script lang="ts">
  import { copyText } from '../../lib/clipboard';
  import { Copy, Menu, Moon, Sun, Terminal, X } from '@lucide/svelte';
  import LanguageSelect from '../../components/layout/LanguageSelect.svelte';
  import { t, type Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { showDashboardToast } from '../../lib/dashboard-ui';
  import type { DocsPage, Page } from '../../lib/navigation';
  import { THEMES, type ThemeId, type ThemePreference } from '../../lib/theme';
  import { docsCopy } from './docsCopy';
  import { DASHBOARD_VERSION } from '../../lib/version';
  import './docs-v2.css';

  interface Preferences { locale: Locale; theme: ThemeId; themePreference: ThemePreference; scheme: 'light' | 'dark'; setLocale: (locale: Locale) => void; setTheme: (theme: ThemeId) => void; setThemePreference: (p: ThemePreference) => void }
  interface Props { page: DocsPage; locale: Locale; preferences: Preferences; providerCount?: number; gatewayAddress?: string; onNavigate: (page: Page) => void; onExitDocs: () => void; children?: import('svelte').Snippet }
  let { page, locale, preferences, providerCount = 0, gatewayAddress = '127.0.0.1:8686', onNavigate, onExitDocs, children }: Props = $props();
  let tr: Translate = $derived((key, vars) => t(locale, key, vars));
  const themeItems = $derived([{ label: tr('System theme'), value: 'system' }, ...THEMES.map((theme) => ({ label: theme.name, value: theme.id }))]);
  let copy = $derived(docsCopy(locale));
  let menuOpen = $state(false);
  let query = $state('');
  const navigation: ReadonlyArray<DocsPage> = ['docs', 'docs-quickstart', 'docs-integrations', 'docs-reference'];
  const ordered: ReadonlyArray<DocsPage> = ['docs-quickstart', 'docs-integrations', 'docs-reference'];
  const visible = $derived(navigation.filter((item) => { const q = query.trim().toLowerCase(); return !q || `${copy.nav[item].label} ${copy.nav[item].description}`.toLowerCase().includes(q); }));
  const activeNav = $derived(copy.nav[page]);
  const currentIndex = $derived(Math.max(0, ordered.indexOf(page)));
  const previous = $derived(currentIndex > 0 ? ordered[currentIndex - 1] : null);
  const next = $derived(currentIndex < ordered.length - 1 ? ordered[currentIndex + 1] : null);
  function pathFor(nextPage: DocsPage): string { return nextPage === 'docs' ? '/docs' : `/${nextPage.replace('docs-', 'docs/')}`; }
  function navigate(event: MouseEvent, target: DocsPage): void { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); menuOpen = false; onNavigate(target); }
  async function copyBaseUrl(): Promise<void> { const baseUrl = `http://${gatewayAddress}/v1`; try { if (!(await copyText(baseUrl))) throw new Error('clipboard unavailable'); showDashboardToast(`${copy.shell.copied}: ${baseUrl}`); } catch { showDashboardToast(copy.shell.copyFailed); } }
</script>

<svelte:head><title>{activeNav.label} · ExoRoute</title><meta name="description" content={activeNav.description} /><meta name="referrer" content="no-referrer" /></svelte:head>

<div class="docs-workspace">
  <aside class="docs-sidebar" class:open={menuOpen} aria-label={copy.shell.menu}>
    <div class="brand">ExoRoute <small>v{DASHBOARD_VERSION}</small></div>
    <div class="side-group"><span class="side-label">{copy.shell.documentation}</span><nav class="nav">{#each visible as item (item)}<button type="button" aria-current={page === item ? 'page' : undefined} onclick={(e) => navigate(e, item)}>{copy.nav[item].label}</button>{:else}<span class="side-note">{tr('No matching documentation sections')}</span>{/each}</nav></div>
    <div class="side-group"><label class="search"><input type="search" bind:value={query} placeholder={tr('Search documentation…')} aria-label={tr('Search documentation…')} /></label><select class="select" aria-label={tr('All themes')} value={preferences.themePreference} onchange={(event) => preferences.setThemePreference(event.currentTarget.value as ThemePreference)}><option value="system">{tr('System theme')}</option>{#each THEMES as theme}<option value={theme.id}>{theme.name}</option>{/each}</select><button class="btn btn--sm" type="button" onclick={() => { menuOpen = false; onExitDocs(); }}>← {copy.shell.backToDashboard}</button></div>
    <span class="side-note">{tr('Gateway local-first')} · {gatewayAddress}</span>
  </aside>
  <button class="docs-scrim" class:open={menuOpen} type="button" aria-label={tr('Close documentation navigation')} hidden={!menuOpen} onclick={() => (menuOpen = false)}></button>
  <div class="docs-main">
    <header class="docs-topbar"><button class="icon-btn menu-toggle" type="button" aria-label={tr('Open documentation navigation')} onclick={() => (menuOpen = true)}><Menu size={17} /></button><div class="crumbs"><span>{copy.shell.documentation}</span><span>/</span><strong>{activeNav.label}</strong></div><div class="top-actions"><LanguageSelect locale={preferences.locale} {tr} onLocaleChange={preferences.setLocale} /><button class="icon-btn" type="button" aria-label={preferences.scheme === 'light' ? copy.shell.themeDark : copy.shell.themeLight} onclick={() => preferences.setTheme(preferences.theme === 'light' ? 'dark' : 'light')}>{#if preferences.scheme === 'light'}<Moon size={15} />{:else}<Sun size={15} />{/if}</button><button class="btn btn--sm" type="button" onclick={copyBaseUrl}><Copy size={14} />{tr('Copy base URL')}</button><button class="btn btn--sm btn--solid" type="button" onclick={() => onNavigate('chat')}><Terminal size={14} />{tr('Try in Chat')}</button></div></header>
    <main class="docs-body">
      {@render children?.()}
      {#if previous || next}<nav class="docs-pager" aria-label={tr('On this page')}>{#if previous}<a class="text-link" href={pathFor(previous)} onclick={(e) => navigate(e, previous)}>← {copy.nav[previous].label}</a>{/if}{#if next}<a class="text-link" href={pathFor(next)} onclick={(e) => navigate(e, next)}>{copy.nav[next].label} →</a>{/if}</nav>{/if}
    </main>
  </div>
</div>
