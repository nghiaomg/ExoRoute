import { For } from 'solid-js';
import type { Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { ThemeId, ThemePreference } from '../../lib/theme';

export interface AppearancePanelProps {
  tr: Translate;
  theme: ThemeId;
  themePreference: ThemePreference;
  locale: Locale;
  onThemePreferenceChange: (preference: ThemePreference) => void;
  onLocaleChange: (locale: Locale) => void;
  density: 'comfortable' | 'compact';
  onDensityChange: (density: 'comfortable' | 'compact') => void;
}

export default function AppearancePanel(props: AppearancePanelProps) {
  const locales: Array<{ id: Locale; label: string }> = [{ id: 'vi', label: 'Tiếng Việt' }, { id: 'en', label: 'English' }];
  const densities = ['comfortable', 'compact'] as const;
  const panel = 'rounded-[var(--radius)] border border-rule bg-surface p-5 [[data-density=compact]_&]:p-4';
  const fieldRow = 'grid grid-cols-2 gap-3.5 max-[760px]:grid-cols-1 [[data-density=compact]_&]:gap-2.5';
  const fieldGroup = 'grid min-w-0 content-start gap-1.5';
  const fieldLabel = 'text-xs font-medium text-muted';
  const segment = 'inline-flex max-w-full flex-wrap overflow-hidden rounded-lg border border-rule bg-surface [&>button+button]:border-s [&>button+button]:border-rule';
  const segmentButton = 'h-[30px] border-0 bg-transparent px-3 text-body text-muted hover:text-ink aria-pressed:bg-hover aria-pressed:font-semibold aria-pressed:text-ink';
  const themeOption = 'flex items-start gap-2.5 rounded-[var(--radius)] border border-rule bg-surface p-3 has-[:checked]:border-accent has-[:checked]:bg-accent-tint has-[:checked]:ring-1 has-[:checked]:ring-accent-tint';
  const sectionHeader = (title: string, description: string) => <header class="mb-4"><h2 class="m-0 text-base font-semibold text-ink">{title}</h2><p class="mt-1 text-body text-muted">{description}</p></header>;

  return <div class="grid gap-4.5">
    <section class={panel}>
      {sectionHeader(props.tr('Theme'), props.tr('Applied immediately across the dashboard and remembered in this browser.'))}
      <div class="grid grid-cols-3 gap-2.5 max-[760px]:grid-cols-1" role="radiogroup" aria-label={props.tr('Theme')}>
        <label class={themeOption}>
          <input class="mt-0.5 accent-ink" type="radio" name="themePref" value="system" checked={props.themePreference === 'system'} onChange={() => props.onThemePreferenceChange('system')} />
          <span><strong class="block text-body font-semibold text-ink">{props.tr('System theme')}</strong><small class="mt-0.5 block text-caption leading-[1.45] text-muted">{props.tr('Follow your operating system appearance setting.')}</small></span>
        </label>
        <label class={themeOption}>
          <input class="mt-0.5 accent-ink" type="radio" name="themePref" value="light" checked={props.themePreference === 'light'} onChange={() => props.onThemePreferenceChange('light')} />
          <span><strong class="block text-body font-semibold text-ink">{props.tr('Classic')}</strong><small class="mt-0.5 block text-caption leading-[1.45] text-muted">{props.tr('The classic light dashboard.')}</small></span>
        </label>
        <label class={themeOption}>
          <input class="mt-0.5 accent-ink" type="radio" name="themePref" value="dark" checked={props.themePreference === 'dark'} onChange={() => props.onThemePreferenceChange('dark')} />
          <span><strong class="block text-body font-semibold text-ink">{props.tr('Dark')}</strong><small class="mt-0.5 block text-caption leading-[1.45] text-muted">{props.tr('The dark dashboard.')}</small></span>
        </label>
      </div>
    </section>

    <section class={panel}>
      {sectionHeader(props.tr('Language & density'), props.tr('Interface language and display spacing.'))}
      <div class={fieldRow}>
        <div class={fieldGroup}><span class={fieldLabel}>{props.tr('Interface language')}</span><div class={segment} role="group" aria-label={props.tr('Interface language')}><For each={locales}>{(item) => <button class={segmentButton} type="button" data-locale={item.id} aria-pressed={props.locale === item.id} onClick={() => props.onLocaleChange(item.id)}>{item.label}</button>}</For></div></div>
        <div class={fieldGroup}><span class={fieldLabel}>{props.tr('Display density')}</span><div class={segment} role="group" aria-label={props.tr('Display density')}><For each={densities}>{(item) => <button class={segmentButton} type="button" data-density={item} aria-pressed={props.density === item} onClick={() => props.onDensityChange(item)}>{props.tr(item === 'compact' ? 'Compact' : 'Comfortable')}</button>}</For></div></div>
      </div>
      <div class="mt-4"><button class="min-h-7 rounded-lg border border-rule bg-surface px-3 text-xs text-ink hover:bg-surface-sunken" type="button" onClick={() => { props.onThemePreferenceChange('system'); props.onLocaleChange('vi'); props.onDensityChange('comfortable'); }}>{props.tr('Reset appearance')}</button></div>
    </section>
  </div>;
}
