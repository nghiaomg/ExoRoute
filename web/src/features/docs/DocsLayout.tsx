import { createEffect, createSignal, type JSX } from 'solid-js';
import { Copy as CopyIcon, Menu, Moon, Sun, Terminal } from 'lucide-solid';
import LanguageSelectSolid from '../../components/layout/LanguageSelect';
import { buttonClass } from '../../components/ui/button-classes';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import { t, type Locale } from '../../lib/i18n';
import { pagePaths, type DocsPage, type Page } from '../../lib/navigation';
import type { ThemeId, ThemePreference } from '../../lib/theme';
import { DASHBOARD_VERSION } from '../../lib/version';
import { gatewayBaseUrl } from '../../lib/format';
import { copyText } from '../../lib/clipboard';
import { docsCopy } from './docsCopy';

interface Preferences {
  locale: Locale;
  theme: ThemeId;
  themePreference: ThemePreference;
  scheme: 'light' | 'dark';
  setLocale: (locale: Locale) => void;
  setTheme: (theme: ThemeId) => void;
  setThemePreference: (preference: ThemePreference) => void;
}

export interface DocsLayoutSolidProps {
  page: DocsPage;
  locale: Locale;
  preferences: Preferences;
  providerCount?: number;
  gatewayAddress?: string;
  onNavigate: (page: Page) => void;
  onExitDocs: () => void;
  children: JSX.Element;
}

const navigation: ReadonlyArray<DocsPage> = ['docs', 'docs-quickstart', 'docs-integrations', 'docs-reference'];
const ordered: ReadonlyArray<DocsPage> = ['docs-quickstart', 'docs-integrations', 'docs-reference'];

const sidebarMobileClosed = '[@media(max-width:1023px)]:[transform:translateX(-100%)]';
const sidebarMobileOpen = '[@media(max-width:1023px)]:[transform:translateX(0)]';
const scrimOpen = '[@media(max-width:1023px)]:block [@media(max-width:1023px)]:fixed [@media(max-width:1023px)]:inset-0 [@media(max-width:1023px)]:z-[25] [@media(max-width:1023px)]:border-0 [@media(max-width:1023px)]:bg-[rgba(10,12,16,.4)]';

export default function DocsLayoutSolid(props: DocsLayoutSolidProps) {
  const [menuOpen, setMenuOpen] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const tr: Translate = (key, vars) => t(props.locale, key, vars);
  const copy = () => docsCopy(props.locale);
  const activeNav = () => copy().nav[props.page];
  const visible = () => navigation.filter((item) => {
    const search = query().trim().toLowerCase();
    return !search || `${copy().nav[item].label} ${copy().nav[item].description}`.toLowerCase().includes(search);
  });
  const currentIndex = () => Math.max(0, ordered.indexOf(props.page));
  const previous = () => currentIndex() > 0 ? ordered[currentIndex() - 1] : null;
  const next = () => currentIndex() < ordered.length - 1 ? ordered[currentIndex() + 1] : null;

  function navigate(event: MouseEvent, target: DocsPage): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setMenuOpen(false);
    props.onNavigate(target);
  }

  async function copyBaseUrl(): Promise<void> {
    const baseUrl = gatewayBaseUrl();
    try {
      if (!(await copyText(baseUrl))) throw new Error('clipboard unavailable');
      showDashboardToast(`${copy().shell.copied}: ${baseUrl}`);
    } catch {
      showDashboardToast(copy().shell.copyFailed);
    }
  }

  createEffect(() => {
    const active = activeNav();
    document.title = `${active.label} · ExoRoute`;
    let description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!description) {
      description = document.createElement('meta');
      description.name = 'description';
      document.head.appendChild(description);
    }
    description.content = active.description;
    let referrer = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    if (!referrer) {
      referrer = document.createElement('meta');
      referrer.name = 'referrer';
      document.head.appendChild(referrer);
    }
    referrer.content = 'no-referrer';
  });

  return (
    <div class="flex min-h-[100dvh] min-w-0 max-w-full bg-paper text-ink">
      <aside
        class={`sticky top-0 z-30 flex h-dvh w-[260px] flex-[0_0_260px] flex-col gap-3.5 border-r border-r-rule bg-surface px-3.5 py-[18px] [@media(max-width:1023px)]:fixed [@media(max-width:1023px)]:[inset:0_auto_0_0] [@media(max-width:1023px)]:[transition:transform_.2s_ease] [@media(max-width:1023px)]:[box-shadow:var(--shadow)] ${menuOpen() ? sidebarMobileOpen : sidebarMobileClosed}`}
        aria-label={copy().shell.menu}
      >
        <div class="text-[14px] font-semibold tracking-[-0.02em] text-ink">ExoRoute <small class="ml-1 text-micro font-medium text-ink-2">v{DASHBOARD_VERSION}</small></div>
        <div class="grid gap-1.5 [@media(max-width:900px)]:flex [@media(max-width:900px)]:flex-wrap [@media(max-width:900px)]:items-center [@media(max-width:900px)]:gap-2.5"><span class="px-2.5 text-[12px] text-ink-2 [@media(max-width:900px)]:hidden">{copy().shell.documentation}</span><nav class="grid gap-0.5 [@media(max-width:900px)]:flex [@media(max-width:900px)]:min-w-0 [@media(max-width:900px)]:flex-wrap [@media(max-width:900px)]:gap-1">
          {visible().length
            ? visible().map((item) => <button type="button" class="block w-full py-1.5 px-2.5 [border:0] rounded-[6px] [background:transparent_0_0] text-left text-ink-2 [font:inherit] no-underline hover:bg-hover hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink aria-[current=page]:[box-shadow:inset_2px_0_0_var(--ink)] [@media(max-width:900px)]:w-auto" aria-current={props.page === item ? 'page' : undefined} onClick={(event) => navigate(event, item)}>{copy().nav[item].label}</button>)
            : <span class="px-2.5 text-[12px] text-ink-2">{tr('No matching documentation sections')}</span>}
        </nav></div>
        <div class="grid gap-1.5 [@media(max-width:900px)]:flex [@media(max-width:900px)]:flex-wrap [@media(max-width:900px)]:items-center [@media(max-width:900px)]:gap-2.5">
          <label class="relative flex h-[34px] flex-[0_1_340px] min-w-[180px] items-center gap-2 rounded-[8px] border border-rule bg-surface px-3 text-ink-2 focus-within:border-ink [@media(max-width:900px)]:order-3 [@media(max-width:900px)]:basis-full"><input type="search" class="min-w-0 flex-1 [border:0] [background:transparent_0_0] [outline:0] placeholder:text-ink-2" value={query()} onInput={(event) => setQuery(event.currentTarget.value)} placeholder={tr('Search documentation…')} aria-label={tr('Search documentation…')} /></label>
          <select class="h-[34px] w-full min-w-0 rounded-[8px] border border-rule bg-surface px-2.5 py-0 text-ink [outline:0] [transition:border-color_120ms_ease] focus:border-ink" aria-label={tr('All themes')} value={props.preferences.themePreference} onChange={(event) => props.preferences.setThemePreference(event.currentTarget.value as ThemePreference)}>
            <option value="system">{tr('System theme')}</option><option value="light">{tr('Classic')}</option><option value="dark">{tr('Dark')}</option>
          </select>
          <button class={`${buttonClass('default', 'sm')}`} type="button" onClick={() => { setMenuOpen(false); props.onExitDocs(); }}>← {copy().shell.backToDashboard}</button>
        </div>
        <span>{tr('Gateway local-first')} · {props.gatewayAddress}</span>
      </aside>
      <button class={`hidden ${menuOpen() ? scrimOpen : ''}`} type="button" aria-label={tr('Close documentation navigation')} hidden={!menuOpen()} onClick={() => setMenuOpen(false)}></button>
      <div class="min-w-0 max-w-full flex-1">
        <header class="docs-topbar">
          <button class="hidden h-[34px] w-[34px] place-items-center rounded-[8px] border border-rule bg-surface hover:bg-hover [&_svg]:block [&_svg]:size-4 [@media(max-width:900px)]:grid" type="button" aria-label={tr('Open documentation navigation')} onClick={() => setMenuOpen(true)}><Menu size={17} /></button>
          <div class="flex items-center gap-[7px] text-[12px] text-ink-2"><span>{copy().shell.documentation}</span><span>/</span><strong class="font-medium text-ink">{activeNav().label}</strong></div>
          <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2.5">
            <LanguageSelectSolid locale={props.preferences.locale} tr={tr} onLocaleChange={props.preferences.setLocale} />
            <button class="grid h-[34px] w-[34px] place-items-center rounded-[8px] border border-rule bg-surface hover:bg-hover [&_svg]:block [&_svg]:size-4" type="button" aria-label={props.preferences.scheme === 'light' ? copy().shell.themeDark : copy().shell.themeLight} onClick={() => props.preferences.setTheme(props.preferences.theme === 'light' ? 'dark' : 'light')}>
              {props.preferences.scheme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
            <button class={buttonClass()} type="button" onClick={copyBaseUrl}><CopyIcon size={14} /><span class="max-[560px]:sr-only">{tr('Copy base URL')}</span></button>
            <button class={buttonClass('solid')} type="button" onClick={() => props.onNavigate('chat')}><Terminal size={14} />{tr('Try in Chat')}</button>
          </div>
        </header>
        <main class="mx-auto grid max-w-[1040px] grid-cols-[minmax(0,1fr)] gap-7 pt-[30px] pb-9 px-8 [@media(max-width:1023px)]:px-4 [@media(max-width:1023px)]:pt-5">
          {props.children}
          {(previous() || next()) && <nav class="mt-8 flex flex-wrap justify-between gap-3 border-t border-t-rule pt-[18px] [&>a:only-child]:ml-auto" aria-label={tr('On this page')}>
            {previous() && <a class="grid min-w-0 flex-[0_1_240px] gap-[3px] rounded-[10px] border border-rule bg-surface px-3.5 py-[11px] text-[13px] text-ink no-underline [text-underline-offset:3px] hover:underline" href={pagePaths[previous()!]} onClick={(event) => navigate(event, previous()!)}>← {copy().nav[previous()!].label}</a>}
            {next() && <a class="grid min-w-0 flex-[0_1_240px] gap-[3px] rounded-[10px] border border-rule bg-surface px-3.5 py-[11px] text-[13px] text-ink no-underline [text-underline-offset:3px] hover:underline" href={pagePaths[next()!]} onClick={(event) => navigate(event, next()!)}>{copy().nav[next()!].label} →</a>}
          </nav>}
        </main>
      </div>
    </div>
  );
}
