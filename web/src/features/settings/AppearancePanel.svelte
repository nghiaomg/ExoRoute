<script lang="ts">
  import Button from "../../components/ui/Button.svelte";
  import { Check, Palette } from '@lucide/svelte';
  import { THEMES, type ThemeId, type ThemePreference } from '../../lib/theme';
  import { type Translate } from '../../lib/format';
  import { focusElementById } from '../../lib/browser';

  let {
    tr,
    theme,
    themePreference,
    onThemeChange,
    onThemePreferenceChange,
  }: {
    tr: Translate;
    theme: ThemeId;
    themePreference: ThemePreference;
    onThemeChange: (id: ThemeId) => void;
    onThemePreferenceChange: (preference: ThemePreference) => void;
  } = $props();

  let focusedPreference = $state<ThemePreference | undefined>(undefined);
  const effectiveFocus = $derived(focusedPreference ?? themePreference);
  $effect(() => { if (focusedPreference === undefined) { void themePreference; } });

  const entries: Array<{ preference: ThemePreference; theme: (typeof THEMES)[number] | null }> = [
    { preference: 'system', theme: null },
    ...THEMES.map((definition) => ({ preference: definition.id as ThemePreference, theme: definition })),
  ];

  function select(preference: ThemePreference): void {
    focusedPreference = preference;
    if (preference === 'system') onThemePreferenceChange('system');
    else onThemeChange(preference);
  }

  function moveFocus(event: KeyboardEvent, currentIndex: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % entries.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + entries.length) % entries.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = entries.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const preference = entries[nextIndex].preference;
    focusedPreference = preference;
    select(preference);
    focusElementById(`theme-choice-${preference}`);
  }

  function isSelected(preference: ThemePreference): boolean {
    return themePreference === preference;
  }
</script>

<section class="settings-panel">
  <div class="panel-heading">
    <span class="panel-icon"><Palette size={17} /></span>
    <div>
      <h2>{tr('Appearance')}</h2>
      <p>{tr('Pick the dashboard color theme. The choice is saved in this browser only.')}</p>
    </div>
  </div>
  <div class="appearance-theme-grid" role="radiogroup" aria-label={tr('Theme')} tabindex="-1" onkeydown={(event) => {
    const target = event.target as HTMLElement;
    const index = entries.findIndex((entry) => `theme-choice-${entry.preference}` === target.id);
    if (index >= 0) moveFocus(event, index);
  }}>
    {#each entries as entry, index (entry.preference)}
      <Button
        id="theme-choice-{entry.preference}"
        type="button"
        class="appearance-theme-card"
        stateClasses={{ 'system-choice': entry.preference === 'system', selected: isSelected(entry.preference), 'theme-preview-catppuccin': entry.preference === 'catppuccin', 'theme-preview-cyber-neon': entry.preference === 'cyber-neon', 'theme-preview-linear': entry.preference === 'linear', 'theme-preview-tokyo-night': entry.preference === 'tokyo-night', 'theme-preview-minimal-light': entry.preference === 'minimal-light' }}

        role="radio"
        aria-label={entry.preference === 'system' ? tr('System theme') : entry.theme?.name}
        aria-checked={isSelected(entry.preference)}
        tabindex={effectiveFocus === entry.preference ? 0 : -1}
        onclick={() => select(entry.preference)}
      >
        {#if entry.theme}
          <span
            class="appearance-theme-preview"
            style="--preview-canvas: {entry.theme.swatches[0]}; --preview-surface: {entry.theme.swatches[1]}; --preview-accent: {entry.theme.swatches[2]}; --preview-text: {entry.theme.swatches[3]}; --preview-radius: {entry.theme.previewRadius}; --preview-accent-contrast: {entry.theme.previewAccentContrast};"
            aria-hidden="true"
          >
            <span class="appearance-theme-preview-surface"></span>
            <span class="appearance-theme-preview-lines"></span>
            <span class="appearance-theme-preview-accent">Aa</span>
          </span>
          <span class="appearance-theme-name">
            {entry.theme.name}
            <span class="appearance-theme-style-tag">{tr(entry.theme.styleTag)}</span>
            {#if isSelected(entry.preference)}<span class="appearance-theme-check"><Check size={13} strokeWidth={2.5} /></span>{/if}
          </span>
          <span class="appearance-theme-desc">{tr(entry.theme.descriptionKey)}</span>
        {:else}
          <span class="appearance-theme-preview system-theme-preview" aria-hidden="true">
            <span class="system-theme-light"></span><span class="system-theme-dark"></span>
            <span class="appearance-theme-preview-lines"></span>
            <span class="appearance-theme-preview-accent">Aa</span>
          </span>
          <span class="appearance-theme-name">
            {tr('System theme')}
            <span class="appearance-theme-style-tag">{tr(theme === 'dark' ? 'Currently dark' : 'Currently light')}</span>
            {#if isSelected('system')}<span class="appearance-theme-check"><Check size={13} strokeWidth={2.5} /></span>{/if}
          </span>
          <span class="appearance-theme-desc">{tr('Follow your operating system appearance setting.')}</span>
        {/if}
      </Button>
    {/each}
  </div>
</section>

