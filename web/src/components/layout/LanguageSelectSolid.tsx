import { localeOptions, type Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';

export interface LanguageSelectSolidProps {
  locale: Locale;
  tr: Translate;
  onLocaleChange: (locale: Locale) => void;
}

export default function LanguageSelectSolid(props: LanguageSelectSolidProps) {
  function handleChange(event: Event & { currentTarget: HTMLSelectElement }): void {
    const candidate = event.currentTarget.value;
    const next = localeOptions.find((option) => option.value === candidate)?.value;
    if (next && next !== props.locale) props.onLocaleChange(next);
  }

  return (
    <select class="lang" aria-label={props.tr('Language')} title={props.tr('Language')} value={props.locale} onChange={handleChange}>
      {localeOptions.map((option) => <option value={option.value}>{option.label}</option>)}
    </select>
  );
}
