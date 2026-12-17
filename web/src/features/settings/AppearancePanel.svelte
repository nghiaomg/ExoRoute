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

<style>
  .appearance-theme-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(215px, 1fr));
    gap: 12px;
  }

  :global(.appearance-theme-card) {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 7px;
    padding: 12px;
    border: 2px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--paper);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.14s ease, transform 0.14s ease;
  }

  :global(.appearance-theme-card:hover) {
    border-color: var(--accent);
    transform: translateY(-1px);
  }

  :global(.appearance-theme-card.selected) {
    border-color: var(--accent);
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  :global(.appearance-theme-card:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  :global(.appearance-theme-card.system-choice) {
    border-style: solid;
  }

  .system-theme-preview {
    position: relative;
    display: block;
    height: 56px;
    border: 1px solid var(--border-subtle, var(--line));
    border-radius: var(--radius-md);
    overflow: hidden;
    background: linear-gradient(90deg, #f6f7fb 0 50%, #050505 50% 100%);
  }

  .system-theme-light, .system-theme-dark {
    position: absolute;
    top: 8px;
    width: 38%;
    height: 18px;
    border: 1px solid var(--border-subtle, var(--line));
    border-radius: 6px;
  }
  .system-theme-light { left: 7%; background: #ffffff; }
  .system-theme-dark { right: 7%; background: #050505; }
  .system-theme-preview .appearance-theme-preview-accent {
    left: 7%;
    bottom: 7px;
    width: 86%;
    height: 12px;
    background: var(--brand-gradient);
    color: #ffffff;
  }

  /* Miniature flat UI: canvas → bordered surface → text lines → accent control.
     Geometry and accent contrast come from the theme catalog, not hardcodes. */
  .appearance-theme-preview {
    position: relative;
    display: block;
    height: 56px;
    border: 1px solid var(--border-subtle, var(--line));
    border-radius: var(--preview-radius, var(--radius-md, 8px));
    background: var(--preview-canvas, var(--canvas));
    overflow: hidden;
  }

  .appearance-theme-preview-surface {
    position: absolute;
    inset: 7px 9px auto;
    height: 25px;
    display: block;
    border: 1px solid var(--border-subtle, var(--line));
    border-radius: var(--preview-radius, var(--radius-md, 8px));
    background: var(--preview-surface, var(--surface));
  }

  .appearance-theme-preview-lines,
  .system-theme-preview .appearance-theme-preview-lines {
    position: absolute;
    left: 14px;
    top: 14px;
    width: 44px;
    height: 3px;
    display: block;
    border-radius: var(--radius-full);
    background: var(--preview-text, var(--muted));
    opacity: 0.85;
  }

  .appearance-theme-preview-lines::after {
    content: '';
    position: absolute;
    left: 0;
    top: 6px;
    width: 70%;
    height: 3px;
    border-radius: var(--radius-full);
    background: var(--preview-text, var(--muted));
  }

  .appearance-theme-preview-accent {
    position: absolute;
    left: 12px;
    bottom: 7px;
    min-width: 28px;
    height: 13px;
    padding: 0 5px;
    display: grid;
    place-items: center;
    border: none;
    border-radius: max(2px, calc(var(--preview-radius, 8px) / 2));
    background: var(--brand-gradient);
    color: var(--brand-on-gradient);
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
  }

  .appearance-theme-name {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-sm);
    font-weight: var(--font-semibold);
  }

  .appearance-theme-style-tag {
    margin-inline-start: auto;
    padding: 2px 6px;
    border-radius: var(--radius-xs);
    font-size: 11px;
    font-weight: var(--font-semibold);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent);
    letter-spacing: 0.2px;
    text-transform: uppercase;
  }

  :global(.appearance-theme-card.theme-preview-catppuccin) {
    border-radius: 18px;
  }

  :global(.appearance-theme-card.theme-preview-cyber-neon) {
    border-radius: 3px;
  }

  :global(.appearance-theme-card.theme-preview-linear),
  :global(.appearance-theme-card.theme-preview-tokyo-night) {
    border-radius: 6px;
  }

  :global(.appearance-theme-card.theme-preview-minimal-light) {
    border-radius: 8px;
  }

  .appearance-theme-check {
    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: var(--radius-full);
    color: #fff;
    background: var(--brand-gradient);
  }

  @media (max-width: 480px) {
    .appearance-theme-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 190px), 1fr)); gap: 10px; }
    :global(.appearance-theme-card) { min-height: 150px; padding: 12px; }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.appearance-theme-card) { transition: none; }
    :global(.appearance-theme-card:hover) { transform: none; }
  }

  .appearance-theme-desc {
    color: var(--muted);
    font-size: var(--text-2xs);
    line-height: var(--leading-snug);
  }
</style>
