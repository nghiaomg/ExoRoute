<script lang="ts">
  import DocsLayout from './DocsLayout.svelte';
  import DocsHomePage from './DocsHomePage.svelte';
  import DocsQuickstartPage from './DocsQuickstartPage.svelte';
  import DocsIntegrationsPage from './DocsIntegrationsPage.svelte';
  import DocsReferencePage from './DocsReferencePage.svelte';
  import type { DocsPage, Page } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import type { ThemeId, ThemePreference } from '../../lib/theme';

  interface Preferences {
    locale: Locale;
    theme: ThemeId;
    themePreference: ThemePreference;
    scheme: 'light' | 'dark';
    setLocale: (locale: Locale) => void;
    setTheme: (theme: ThemeId) => void;
    setThemePreference: (preference: ThemePreference) => void;
  }
  interface Props {
    page: DocsPage;
    locale: Locale;
    preferences: Preferences;
    providerCount: number;
    gatewayAddress: string;
    onNavigate: (page: Page) => void;
    onExitDocs: () => void;
  }
  let { page, locale, preferences, providerCount, gatewayAddress, onNavigate, onExitDocs }: Props = $props();
</script>

<DocsLayout {page} {locale} {preferences} {providerCount} {gatewayAddress} {onNavigate} {onExitDocs}>
  {#if page === 'docs' || page === 'docs-overview'}
    <DocsHomePage {locale} onNavigate={(target) => onNavigate(target)} />
  {:else if page === 'docs-quickstart'}
    <DocsQuickstartPage {locale} />
  {:else if page === 'docs-integrations'}
    <DocsIntegrationsPage {locale} />
  {:else}
    <DocsReferencePage {locale} />
  {/if}
</DocsLayout>
