<script lang="ts">
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { ThemeId, ThemePreference } from '../../lib/theme';

  interface Props {
    tr: Translate;
    theme: ThemeId;
    themePreference: ThemePreference;
    locale: Locale;
    onThemePreferenceChange: (preference: ThemePreference) => void;
    onLocaleChange: (locale: Locale) => void;
    density: 'comfortable' | 'compact';
    onDensityChange: (density: 'comfortable' | 'compact') => void;
  }
  let { tr, theme, themePreference, locale, density, onThemePreferenceChange, onLocaleChange, onDensityChange }: Props = $props();
  const locales: Array<{ id: Locale; label: string }> = [
    { id: 'vi', label: 'Tiếng Việt' },
    { id: 'en', label: 'English' },
  ];
  const densities = ['comfortable', 'compact'] as const;
</script>

<div class="grid gap-[18px]">
  <section class="rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]">
    <div class="sec-head"><div><h2>{tr('Theme')}</h2><p>{tr('Applied immediately across the dashboard and remembered in this browser.')}</p></div></div>
    <div class="grid grid-cols-2 gap-2.5 max-[700px]:grid-cols-1" role="radiogroup" aria-label={tr('Theme')}>
      <label class="option-card p-3.5 has-[:checked]:ring-2 has-[:checked]:ring-[var(--accent-tint)]"><input type="radio" name="themePref" value="system" checked={themePreference === 'system'} onchange={() => onThemePreferenceChange('system')} /><span><strong>{tr('System theme')}</strong><br /><small class="muted">{tr('Follow your operating system appearance setting.')}</small></span></label>
      <label class="option-card p-3.5 has-[:checked]:ring-2 has-[:checked]:ring-[var(--accent-tint)]"><input type="radio" name="themePref" value="light" checked={themePreference === 'light'} onchange={() => onThemePreferenceChange('light')} /><span><strong>{tr('Classic')}</strong><br /><small class="muted">{tr('The classic light dashboard.')}</small></span></label>
    </div>
  </section>

  <section class="rounded-[10px] border border-[var(--rule)] bg-surface p-5 [[data-density=compact]_&]:p-[15px]">
    <div class="sec-head"><div><h2>{tr('Language & density')}</h2><p>{tr('Interface language and display spacing.')}</p></div></div>
    <div class="grid grid-cols-2 gap-3.5 max-[760px]:grid-cols-1 [[data-density=compact]_&]:gap-2.5">
      <div class="field"><span class="field-label">{tr('Interface language')}</span><div class="seg flex-wrap gap-1 rounded-[9px] bg-surface-sunken p-[3px]" role="group" aria-label={tr('Interface language')}>{#each locales as item (item.id)}<button type="button" data-locale={item.id} aria-pressed={locale === item.id} onclick={() => onLocaleChange(item.id)}>{item.label}</button>{/each}</div></div>
      <div class="field"><span class="field-label">{tr('Display density')}</span><div class="seg flex-wrap gap-1 rounded-[9px] bg-surface-sunken p-[3px]" role="group" aria-label={tr('Display density')}>{#each densities as item (item)}<button type="button" data-density={item} aria-pressed={density === item} onclick={() => onDensityChange(item)}>{tr(item === 'compact' ? 'Compact' : 'Comfortable')}</button>{/each}</div></div>
    </div>
    <div class="row mt-4"><button class="btn btn--sm" type="button" onclick={() => { onThemePreferenceChange('system'); onLocaleChange('vi'); onDensityChange('comfortable'); }}>{tr('Reset appearance')}</button></div>
    <p class="small muted">{tr('Classic theme follows this browser appearance.')} ({theme})</p>
  </section>
</div>
