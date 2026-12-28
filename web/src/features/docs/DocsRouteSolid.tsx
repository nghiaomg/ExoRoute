import { Match, Switch } from 'solid-js';
import type { Locale } from '../../lib/i18n';
import type { DocsPage, Page } from '../../lib/navigation';
import type { ThemeId, ThemePreference } from '../../lib/theme';
import DocsHomePageSolid from './DocsHomePageSolid';
import DocsIntegrationsPageSolid from './DocsIntegrationsPageSolid';
import DocsLayoutSolid from './DocsLayoutSolid';
import DocsQuickstartPageSolid from './DocsQuickstartPageSolid';
import DocsReferencePageSolid from './DocsReferencePageSolid';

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

export default function DocsRouteSolid(props: Props) {
  return (
    <DocsLayoutSolid {...props}>
      <Switch fallback={<DocsReferencePageSolid locale={props.locale} />}>
        <Match when={props.page === 'docs' || props.page === 'docs-overview'}>
          <DocsHomePageSolid locale={props.locale} onNavigate={(page) => props.onNavigate(page)} />
        </Match>
        <Match when={props.page === 'docs-quickstart'}><DocsQuickstartPageSolid locale={props.locale} /></Match>
        <Match when={props.page === 'docs-integrations'}><DocsIntegrationsPageSolid locale={props.locale} /></Match>
      </Switch>
    </DocsLayoutSolid>
  );
}
