<script lang="ts">
  import { localeOptions, type Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';

  interface Props { locale: Locale; tr: Translate; onLocaleChange: (locale: Locale) => void }
  let { locale, tr, onLocaleChange }: Props = $props();

  function handleChange(event: Event & { currentTarget: EventTarget & HTMLSelectElement }): void {
    const candidate = event.currentTarget.value;
    const next = localeOptions.some((option) => option.value === candidate)
      ? (candidate as Locale)
      : undefined;
    if (next && next !== locale) {
      onLocaleChange(next);
    }
  }
</script>

<!-- Native select: the .dashboard-app select skin draws the shared chevron. -->
<select
  class="h-[var(--control-height-compact)]! w-auto! max-w-[160px]! rounded-[var(--radius-control)]! border! border-line! bg-surface! px-2.5! pr-7! text-[13px]! font-medium! text-ink! cursor-pointer! focus:border-accent-text! focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2! [background-size:11px_11px]!"
  aria-label={tr('Language')}
  title={tr('Language')}
  value={locale}
  onchange={handleChange}
>
  {#each localeOptions as option (option.value)}
    <option value={option.value}>{option.label}</option>
  {/each}
</select>
