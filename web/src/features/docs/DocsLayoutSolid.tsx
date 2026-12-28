import { createEffect, createSignal, type JSX } from 'solid-js';
import { Copy as CopyIcon, Menu, Moon, Sun, Terminal } from 'lucide-solid';
import LanguageSelectSolid from '../../components/layout/LanguageSelectSolid';
import { showDashboardToast } from '../../lib/dashboard-ui';
import type { Translate } from '../../lib/format';
import { t, type Locale } from '../../lib/i18n';
import type { DocsPage, Page } from '../../lib/navigation';
import type { ThemeId, ThemePreference } from '../../lib/theme';
import { DASHBOARD_VERSION } from '../../lib/version';
import { copyText } from '../../lib/clipboard';
import { docsCopy } from './docsCopy';
import './docs-v2.css';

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

  function pathFor(page: DocsPage): string {
    return page === 'docs' ? '/docs' : `/${page.replace('docs-', 'docs/')}`;
  }

  function navigate(event: MouseEvent, target: DocsPage): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setMenuOpen(false);
    props.onNavigate(target);
  }

  async function copyBaseUrl(): Promise<void> {
    const baseUrl = `http://${props.gatewayAddress ?? '127.0.0.1:8686'}/v1`;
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
    <div class="docs-workspace">
      <aside class="docs-sidebar" classList={{ open: menuOpen() }} aria-label={copy().shell.menu}>
        <div class="brand">ExoRoute <small>v{DASHBOARD_VERSION}</small></div>
        <div class="side-group"><span class="side-label">{copy().shell.documentation}</span><nav class="nav">
          {visible().length
            ? visible().map((item) => <button type="button" aria-current={props.page === item ? 'page' : undefined} onClick={(event) => navigate(event, item)}>{copy().nav[item].label}</button>)
            : <span class="side-note">{tr('No matching documentation sections')}</span>}
        </nav></div>
        <div class="side-group">
          <label class="search"><input type="search" value={query()} onInput={(event) => setQuery(event.currentTarget.value)} placeholder={tr('Search documentation…')} aria-label={tr('Search documentation…')} /></label>
          <select class="select" aria-label={tr('All themes')} value={props.preferences.themePreference} onChange={(event) => props.preferences.setThemePreference(event.currentTarget.value as ThemePreference)}>
            <option value="system">{tr('System theme')}</option><option value="light">{tr('Classic')}</option>
          </select>
          <button class="btn btn--sm" type="button" onClick={() => { setMenuOpen(false); props.onExitDocs(); }}>← {copy().shell.backToDashboard}</button>
        </div>
        <span class="side-note">{tr('Gateway local-first')} · {props.gatewayAddress ?? '127.0.0.1:8686'}</span>
      </aside>
      <button class="docs-scrim" classList={{ open: menuOpen() }} type="button" aria-label={tr('Close documentation navigation')} hidden={!menuOpen()} onClick={() => setMenuOpen(false)}></button>
      <div class="docs-main">
        <header class="docs-topbar">
          <button class="icon-btn menu-toggle" type="button" aria-label={tr('Open documentation navigation')} onClick={() => setMenuOpen(true)}><Menu size={17} /></button>
          <div class="crumbs"><span>{copy().shell.documentation}</span><span>/</span><strong>{activeNav().label}</strong></div>
          <div class="top-actions">
            <LanguageSelectSolid locale={props.preferences.locale} tr={tr} onLocaleChange={props.preferences.setLocale} />
            <button class="icon-btn" type="button" aria-label={props.preferences.scheme === 'light' ? copy().shell.themeDark : copy().shell.themeLight} onClick={() => props.preferences.setTheme(props.preferences.theme === 'light' ? 'dark' : 'light')}>
              {props.preferences.scheme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
            <button class="btn btn--sm" type="button" onClick={copyBaseUrl}><CopyIcon size={14} />{tr('Copy base URL')}</button>
            <button class="btn btn--sm btn--solid" type="button" onClick={() => props.onNavigate('chat')}><Terminal size={14} />{tr('Try in Chat')}</button>
          </div>
        </header>
        <main class="docs-body">
          {props.children}
          {(previous() || next()) && <nav class="docs-pager" aria-label={tr('On this page')}>
            {previous() && <a class="text-link" href={pathFor(previous()!)} onClick={(event) => navigate(event, previous()!)}>← {copy().nav[previous()!].label}</a>}
            {next() && <a class="text-link" href={pathFor(next()!)} onClick={(event) => navigate(event, next()!)}>{copy().nav[next()!].label} →</a>}
          </nav>}
        </main>
      </div>
    </div>
  );
}
