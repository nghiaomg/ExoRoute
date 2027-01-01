import SelectOptions from '../ui/SelectOptions';
import { localeOptions, type Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';

export interface LanguageSelectSolidProps {
  locale: Locale;
  tr: Translate;
  onLocaleChange: (locale: Locale) => void;
}

export default function LanguageSelectSolid(props: LanguageSelectSolidProps) {
  function handleChange(next: string): void {
    const locale = localeOptions.find((option) => option.value === next)?.value;
    if (locale && locale !== props.locale) props.onLocaleChange(locale);
  }

  return (
    <SelectOptions
      class="w-40"
      display={{ ariaLabel: props.tr('Language') }}
      value={props.locale}
      items={localeOptions}
      onValueChange={handleChange}
    />
  );
}
