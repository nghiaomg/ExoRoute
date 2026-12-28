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
  const panel = 'rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]';
  const segment = 'inline-flex max-w-full flex-wrap overflow-hidden rounded-lg border border-[var(--rule)] bg-surface [&>button+button]:border-s [&>button+button]:border-[var(--rule)]';
  const segmentButton = 'h-[30px] border-0 bg-transparent px-3 text-[13px] text-muted hover:text-ink aria-pressed:bg-ink! aria-pressed:text-surface!';

  return <div class="grid gap-[18px]">
    <section class={panel}>
      <header class="mb-4"><h2 class="m-0 text-base font-semibold text-ink">{props.tr('Theme')}</h2><p class="mt-1 text-[13px] text-muted">{props.tr('Applied immediately across the dashboard and remembered in this browser.')}</p></header>
      <div class="grid grid-cols-2 gap-2.5 max-[700px]:grid-cols-1" role="radiogroup" aria-label={props.tr('Theme')}>
        <label class="flex items-start gap-2.5 rounded-[10px] border border-[var(--rule)] bg-surface p-3 has-[:checked]:border-accent has-[:checked]:bg-[var(--accent-tint)] has-[:checked]:ring-1 has-[:checked]:ring-[var(--accent-tint)]">
          <input class="mt-0.5 accent-ink" type="radio" name="themePref" value="system" checked={props.themePreference === 'system'} onChange={() => props.onThemePreferenceChange('system')} />
          <span><strong class="block text-[13px] font-semibold text-ink">{props.tr('System theme')}</strong><br /><small class="mt-0.5 block text-[11.5px] leading-[1.45] text-muted">{props.tr('Follow your operating system appearance setting.')}</small></span>
        </label>
        <label class="flex items-start gap-2.5 rounded-[10px] border border-[var(--rule)] bg-surface p-3 has-[:checked]:border-accent has-[:checked]:bg-[var(--accent-tint)] has-[:checked]:ring-1 has-[:checked]:ring-[var(--accent-tint)]">
          <input class="mt-0.5 accent-ink" type="radio" name="themePref" value="light" checked={props.themePreference === 'light'} onChange={() => props.onThemePreferenceChange('light')} />
          <span><strong class="block text-[13px] font-semibold text-ink">{props.tr('Classic')}</strong><br /><small class="mt-0.5 block text-[11.5px] leading-[1.45] text-muted">{props.tr('The classic light dashboard.')}</small></span>
        </label>
      </div>
    </section>

    <section class={panel}>
      <header class="mb-4"><h2 class="m-0 text-base font-semibold text-ink">{props.tr('Language & density')}</h2><p class="mt-1 text-[13px] text-muted">{props.tr('Interface language and display spacing.')}</p></header>
      <div class="grid grid-cols-2 gap-3.5 max-[760px]:grid-cols-1 [[data-density=compact]_&]:gap-2.5">
        <div class="grid min-w-0 content-start gap-1.5"><span class="text-xs font-medium text-muted">{props.tr('Interface language')}</span><div class={segment} role="group" aria-label={props.tr('Interface language')}><For each={locales}>{(item) => <button class={segmentButton} type="button" data-locale={item.id} aria-pressed={props.locale === item.id} onClick={() => props.onLocaleChange(item.id)}>{item.label}</button>}</For></div></div>
        <div class="grid min-w-0 content-start gap-1.5"><span class="text-xs font-medium text-muted">{props.tr('Display density')}</span><div class={segment} role="group" aria-label={props.tr('Display density')}><For each={densities}>{(item) => <button class={segmentButton} type="button" data-density={item} aria-pressed={props.density === item} onClick={() => props.onDensityChange(item)}>{props.tr(item === 'compact' ? 'Compact' : 'Comfortable')}</button>}</For></div></div>
      </div>
      <div class="mt-4"><button class="min-h-7 rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs text-ink hover:bg-surface-sunken" type="button" onClick={() => { props.onThemePreferenceChange('system'); props.onLocaleChange('vi'); props.onDensityChange('comfortable'); }}>{props.tr('Reset appearance')}</button></div>
      <p class="mb-0 mt-2 text-xs text-muted">{props.tr('Classic theme follows this browser appearance.')} ({props.theme})</p>
    </section>
  </div>;
}
