import { parseUtcTimestamp } from './format';
import { getIntlLocale, type Locale } from './i18n';

export function formatUtcTimestamp(value: string | null | undefined, locale: Locale): string | null {
  if (!value) return null;
  const parsed = parseUtcTimestamp(value);
  if (Number.isNaN(parsed.valueOf())) return null;
  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }).format(parsed);
}
